import { createHash } from 'node:crypto';
import type { SourceLang, TargetLang, TranslateUsage } from '../../shared/types';
import { protectTokens, restoreTokens } from '../tokens';
import { requestWithRetry, sleep } from './engines';
import {
  TranslationError,
  type BatchOptions,
  type BatchResult,
  type TextItem,
  type TranslationErrorKind,
} from './types';

export const BAIDU_TRANSLATE_URL = 'https://fanyi-api.baidu.com/api/trans/vip/translate';

const BAIDU_SOURCE: Record<SourceLang, string> = {
  auto: 'auto',
  ja: 'jp',
  en: 'en',
  ko: 'kor',
  ru: 'ru',
  'zh-CN': 'zh',
  'zh-TW': 'cht',
};

const BAIDU_TARGET: Record<TargetLang, string> = {
  'zh-CN': 'zh',
  'zh-TW': 'cht',
  en: 'en',
  ja: 'jp',
};

const BAIDU_ERRORS: Record<string, { kind: TranslationErrorKind; message: string }> = {
  '52001': { kind: 'network', message: '请求超时，请检查网络后重试' },
  '52002': { kind: 'network', message: '百度翻译系统错误，请稍后重试' },
  '52003': { kind: 'auth', message: '未授权用户：请检查 APP ID 是否正确、服务是否已在百度翻译开放平台开通' },
  '54000': { kind: 'config', message: '必填参数为空：请检查 APP ID、密钥与待翻译文本' },
  '54001': { kind: 'auth', message: '签名错误：请检查密钥（Secret Key）是否填写正确' },
  '54003': { kind: 'rate_limit', message: '访问频率受限：百度标准版 QPS 为 1，请稍后再试或申请高级版' },
  '54004': { kind: 'config', message: '账户余额不足：请前往百度翻译开放平台充值或检查套餐额度' },
  '54005': { kind: 'rate_limit', message: '长 query 请求频繁：请降低单条文本长度或请求频率后重试' },
  '58000': { kind: 'auth', message: '客户端 IP 非法：请检查百度翻译开放平台的 IP 白名单设置' },
  '58001': { kind: 'config', message: '译文语言方向不支持' },
  '58002': { kind: 'config', message: '服务当前已关闭' },
  '90107': { kind: 'auth', message: '认证未通过或未生效，请检查应用状态' },
};

/** 可稍后重试的百度错误码：超时、系统繁忙、频率受限 */
const RETRYABLE_BAIDU_CODES = new Set(['52001', '52002', '54003', '54005']);

/** 单条文本片段最大字节数：远低于百度 6000 字节限制，避免长文本触发 54005 */
const MAX_LINE_BYTES = 1500;
/** 单次请求合并的最大字节数与行数 */
const MAX_CHUNK_BYTES = 2400;
const MAX_CHUNK_LINES = 20;

export function baiduSign(appId: string, q: string, salt: string, secretKey: string): string {
  return createHash('md5').update(appId + q + salt + secretKey, 'utf8').digest('hex');
}

/** 把超长文本按句末标点 / 空白切成不超过 maxBytes 的片段，保留原分隔符 */
export function splitLongSegment(text: string, maxBytes = MAX_LINE_BYTES): string[] {
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return [text];
  const pieces = text.match(/[^。！？!?.;；\n]+[。！？!?.;；]*\s*/g) ?? [text];
  const out: string[] = [];
  let cur = '';
  const flush = () => {
    if (cur) {
      out.push(cur);
      cur = '';
    }
  };
  for (const piece of pieces) {
    const parts: string[] = [];
    let rest = piece;
    while (rest.length > 0) {
      if (Buffer.byteLength(rest, 'utf8') <= maxBytes) {
        parts.push(rest);
        break;
      }
      let cut = 0;
      let bytes = 0;
      for (const ch of rest) {
        const b = Buffer.byteLength(ch, 'utf8');
        if (bytes + b > maxBytes) break;
        bytes += b;
        cut += ch.length;
      }
      const take = Math.max(1, cut);
      parts.push(rest.slice(0, take));
      rest = rest.slice(take);
    }
    for (const part of parts) {
      if (cur && Buffer.byteLength(cur + part, 'utf8') > maxBytes) flush();
      cur += part;
    }
  }
  flush();
  return out.filter((s) => s.length > 0);
}

export interface SendLine {
  index: number;
  text: string;
}

/** 把待翻译行打包为若干请求，控制单次请求的字节数与行数 */
export function packBaiduLines(
  lines: SendLine[],
  maxBytes = MAX_CHUNK_BYTES,
  maxLines = MAX_CHUNK_LINES,
): SendLine[][] {
  const chunks: SendLine[][] = [];
  let cur: SendLine[] = [];
  let bytes = 0;
  for (const line of lines) {
    const lineBytes = Buffer.byteLength(line.text, 'utf8');
    if (cur.length > 0 && (bytes + 1 + lineBytes > maxBytes || cur.length >= maxLines)) {
      chunks.push(cur);
      cur = [];
      bytes = 0;
    }
    bytes += (cur.length > 0 ? 1 : 0) + lineBytes;
    cur.push(line);
  }
  if (cur.length > 0) chunks.push(cur);
  return chunks;
}

interface ItemPlan {
  id: string;
  tokens: string[];
  parts: Array<{ fixed: string } | { refs: number[] }>;
}

interface ChunkContext {
  appId: string;
  secretKey: string;
  from: string;
  to: string;
  opts: BatchOptions;
}

async function requestBaiduChunk(lines: SendLine[], ctx: ChunkContext): Promise<string[]> {
  const q = lines.map((l) => l.text).join('\n');
  const maxAttempts = 3;
  let lastError: TranslationError | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (ctx.opts.signal?.aborted) throw new TranslationError('aborted', '翻译已取消');
    const salt = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
    const sign = baiduSign(ctx.appId, q, salt, ctx.secretKey);
    const body = new URLSearchParams({
      q,
      from: ctx.from,
      to: ctx.to,
      appid: ctx.appId,
      salt,
      sign,
    });
    let payload: any;
    try {
      const res = await requestWithRetry(
        BAIDU_TRANSLATE_URL,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
          body: body.toString(),
        },
        {
          provider: '百度翻译',
          timeoutMs: ctx.opts.settings.requestTimeoutMs || 30000,
          retries: 1,
          signal: ctx.opts.signal,
          onRetry: (a, reason) => ctx.opts.onLog?.('warn', `百度翻译请求重试（第 ${a} 次）：${reason}`),
        },
      );
      payload = await res.json().catch(() => null);
    } catch (err: any) {
      if (err instanceof TranslationError && (err.kind === 'aborted' || err.kind === 'auth' || err.kind === 'config')) {
        throw err;
      }
      lastError = err instanceof TranslationError ? err : new TranslationError('network', `百度翻译请求失败：${err?.message ?? err}`);
      if (attempt < maxAttempts) {
        ctx.opts.onLog?.('warn', `百度翻译请求失败，${attempt} 秒后重试（第 ${attempt}/${maxAttempts - 1} 次）`);
        await sleep(1000 * attempt, ctx.opts.signal);
        continue;
      }
      throw lastError;
    }
    if (payload && payload.error_code) {
      const code = String(payload.error_code);
      const meta = BAIDU_ERRORS[code] ?? {
        kind: 'unknown' as TranslationErrorKind,
        message: `未知错误${payload.error_msg ? `：${payload.error_msg}` : ''}`,
      };
      const err = new TranslationError(meta.kind, `百度翻译错误 ${code}：${meta.message}`);
      if (RETRYABLE_BAIDU_CODES.has(code) && attempt < maxAttempts) {
        lastError = err;
        ctx.opts.onLog?.('warn', `百度翻译暂时受限（${code}），等待后重试（第 ${attempt}/${maxAttempts - 1} 次）`);
        await sleep(1000 * attempt + 200, ctx.opts.signal);
        continue;
      }
      throw err;
    }
    const result = payload?.trans_result;
    if (!Array.isArray(result)) {
      throw new TranslationError('parse', '百度翻译返回格式异常（缺少 trans_result）');
    }
    if (result.length !== lines.length) {
      throw new TranslationError(
        'parse',
        `百度翻译返回行数不匹配（期望 ${lines.length} 行，实际 ${result.length} 行）`,
      );
    }
    return result.map((row: any) => (typeof row?.dst === 'string' ? row.dst : ''));
  }
  throw lastError ?? new TranslationError('unknown', '百度翻译请求失败');
}

export async function translateBaiduBatch(items: TextItem[], opts: BatchOptions): Promise<BatchResult> {
  if (opts.signal?.aborted) throw new TranslationError('aborted', '翻译已取消');
  const cfg = opts.settings.engines.baidu;
  const appId = (cfg.appId || '').trim();
  const secretKey = (cfg.secretKey || '').trim();
  if (!appId || !secretKey) {
    throw new TranslationError('config', '请先在设置中填写百度翻译的 APP ID 与密钥（Secret Key）');
  }
  const from = BAIDU_SOURCE[opts.sourceLang];
  const to = BAIDU_TARGET[opts.targetLang];
  if (!from || !to) {
    throw new TranslationError('config', `百度翻译不支持当前语言方向：${opts.sourceLang} → ${opts.targetLang}`);
  }

  // 1) 保护控制符，按换行拆行；超长行再切成不超过限制的片段（片段之间不加分隔符）
  const plans: ItemPlan[] = [];
  const sendLines: SendLine[] = [];
  for (const item of items) {
    const protectedText = protectTokens(item.text, opts.projectEngine);
    const parts: ItemPlan['parts'] = [];
    for (const rawLine of protectedText.text.split('\n')) {
      if (!rawLine.trim()) {
        parts.push({ fixed: rawLine });
        continue;
      }
      const refs: number[] = [];
      for (const seg of splitLongSegment(rawLine)) {
        refs.push(sendLines.length);
        sendLines.push({ index: sendLines.length, text: seg });
      }
      parts.push({ refs });
    }
    plans.push({ id: item.id, tokens: protectedText.tokens, parts });
  }
  if (sendLines.length === 0) {
    return { translations: new Map(), usage: { promptTokens: 0, completionTokens: 0, requests: 0 } };
  }

  // 2) 合并为多次请求；标准版 QPS=1，请求间做 1.1 秒节流
  const chunks = packBaiduLines(sendLines);
  const resolved: string[] = new Array(sendLines.length).fill('');
  let requests = 0;
  const ctx: ChunkContext = { appId, secretKey, from, to, opts };
  for (let c = 0; c < chunks.length; c += 1) {
    if (opts.signal?.aborted) throw new TranslationError('aborted', '翻译已取消');
    const chunk = chunks[c];
    const dstLines = await requestBaiduChunk(chunk, ctx);
    requests += 1;
    chunk.forEach((line, idx) => {
      resolved[line.index] = dstLines[idx] ?? '';
    });
    if (c < chunks.length - 1) {
      await sleep(1100, opts.signal);
    }
  }

  // 3) 拼回每条文本并还原占位符
  const translations = new Map<string, string>();
  for (const plan of plans) {
    const rebuilt = plan.parts
      .map((part) => ('fixed' in part ? part.fixed : part.refs.map((i) => resolved[i] ?? '').join('')))
      .join('\n');
    const restored = restoreTokens(rebuilt, plan.tokens).trim();
    if (restored) translations.set(plan.id, restored);
  }
  const usage: TranslateUsage = { promptTokens: 0, completionTokens: 0, requests };
  return { translations, usage };
}
