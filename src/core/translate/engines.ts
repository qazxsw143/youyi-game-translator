import type { GlossaryTerm, SourceLang, TargetLang, TranslateUsage } from '../../shared/types';
import { protectTokens, restoreTokens } from '../tokens';
import { demoTranslateText } from '../demo';
import { applyGlossaryToText } from './glossary';
import { extractChatContent, parseOpenAITranslations } from './parsers';
import {
  buildOpenAISystemPrompt,
  buildOpenAIUserPrompt,
  selectGlossaryForItems,
} from './prompt';
import {
  TranslationError,
  type BatchOptions,
  type BatchResult,
  type TextItem,
} from './types';

const DEFAULT_TIMEOUT = 45000;

function abortError(): TranslationError {
  return new TranslationError('aborted', '翻译已取消');
}

function isAbortLike(err: any): boolean {
  return err?.name === 'AbortError' || err?.code === 'ABORT_ERR' || err?.code === 'ABORTED';
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

interface RequestOptions {
  provider: string;
  timeoutMs?: number;
  retries?: number;
  signal?: AbortSignal;
  onRetry?: (attempt: number, reason: string) => void;
}

async function readErrorBody(res: Response): Promise<string> {
  try {
    const text = await res.text();
    return text.replace(/\s+/g, ' ').trim().slice(0, 240);
  } catch {
    return '';
  }
}

/**
 * 带超时、取消与指数退避的请求封装。仅对网络错误、429 与 5xx 重试。
 */
export async function requestWithRetry(
  url: string,
  init: RequestInit,
  opts: RequestOptions,
): Promise<Response> {
  const retries = opts.retries ?? 3;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT;
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (opts.signal?.aborted) throw abortError();
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const onParentAbort = () => controller.abort();
    opts.signal?.addEventListener('abort', onParentAbort, { once: true });
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      if (res.ok) return res;
      const body = await readErrorBody(res);
      const status = res.status;
      if (status === 401 || status === 403) {
        throw new TranslationError(
          'auth',
          `${opts.provider} 鉴权失败（HTTP ${status}）。请检查 API Key 是否有权限或是否填错。${body ? ` 接口返回：${body}` : ''}`,
          status,
        );
      }
      if (status === 429) {
        lastError = new TranslationError(
          'rate_limit',
          `${opts.provider} 请求过于频繁或额度不足（HTTP 429）。${body ? `接口返回：${body}` : ''}`,
          status,
        );
        if (attempt < retries) {
          opts.onRetry?.(attempt + 1, 'HTTP 429');
          await sleep(700 * 2 ** attempt + Math.floor(Math.random() * 150), opts.signal);
          continue;
        }
        throw lastError;
      }
      if (status >= 500) {
        lastError = new TranslationError(
          'network',
          `${opts.provider} 服务暂时不可用（HTTP ${status}），已重试 ${retries} 次。${body ? ` 接口返回：${body}` : ''}`,
          status,
        );
        if (attempt < retries) {
          opts.onRetry?.(attempt + 1, `HTTP ${status}`);
          await sleep(500 * 2 ** attempt + Math.floor(Math.random() * 150), opts.signal);
          continue;
        }
        throw lastError;
      }
      throw new TranslationError(
        'config',
        `${opts.provider} 请求被拒绝（HTTP ${status}）。${body ? `接口返回：${body}` : '请检查接口地址、模型名与参数。'}`,
        status,
      );
    } catch (err: any) {
      if (err instanceof TranslationError) throw err;
      if (opts.signal?.aborted) throw abortError();
      if (isAbortLike(err)) {
        // 区分外层取消与超时
        if (opts.signal?.aborted) throw abortError();
        lastError = new TranslationError('network', `${opts.provider} 请求超时（${Math.round(timeoutMs / 1000)} 秒）`);
      } else {
        const cause = err?.cause?.code || err?.code || err?.message || String(err);
        lastError = new TranslationError('network', `${opts.provider} 网络请求失败：${cause}`);
      }
      if (attempt < retries) {
        opts.onRetry?.(attempt + 1, timedOut ? '请求超时' : '网络错误');
        await sleep(500 * 2 ** attempt + Math.floor(Math.random() * 150), opts.signal);
        continue;
      }
      throw lastError;
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onParentAbort);
    }
  }
  throw lastError instanceof Error ? lastError : new TranslationError('unknown', `${opts.provider} 请求失败`);
}

export function normalizeOpenAIUrl(baseUrl: string): string {
  let url = (baseUrl || '').trim().replace(/\/+$/, '');
  if (!url) throw new TranslationError('config', '请先在设置中填写大模型 API 的 Base URL');
  if (!/^https?:\/\//i.test(url)) throw new TranslationError('config', 'Base URL 需要以 http:// 或 https:// 开头');
  if (!/\/chat\/completions$/i.test(url)) url += '/chat/completions';
  return url;
}

export function normalizeLibreUrl(baseUrl: string): string {
  let url = (baseUrl || '').trim().replace(/\/+$/, '');
  if (!url) throw new TranslationError('config', '请先在设置中填写 LibreTranslate 地址');
  if (!/^https?:\/\//i.test(url)) throw new TranslationError('config', 'LibreTranslate 地址需要以 http:// 或 https:// 开头');
  url = url.replace(/\/translate$/i, '');
  return `${url}/translate`;
}

function assertNotAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw abortError();
}

function messageForItem(item: TextItem, opts: BatchOptions, terms: GlossaryTerm[]) {
  return [
    {
      role: 'system' as const,
      content: buildOpenAISystemPrompt(opts, terms),
    },
    {
      role: 'user' as const,
      content: buildOpenAIUserPrompt([item]),
    },
  ];
}

async function openAIRequest(
  items: TextItem[],
  opts: BatchOptions,
): Promise<{ map: Map<string, string>; usage: TranslateUsage }> {
  const cfg = opts.settings.engines.openai;
  const url = normalizeOpenAIUrl(cfg.baseUrl);
  if (!cfg.model.trim()) throw new TranslationError('config', '请先在设置中填写大模型名称（Model）');
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/i.test(cfg.baseUrl);
  if (!cfg.apiKey.trim() && !isLocal) {
    throw new TranslationError('config', '请先在设置中填写大模型 API Key（本地 Ollama 等可留空）');
  }
  const terms = selectGlossaryForItems(items, opts.glossary);
  const messages = [
    { role: 'system', content: buildOpenAISystemPrompt(opts, terms) },
    { role: 'user', content: buildOpenAIUserPrompt(items) },
  ];
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cfg.apiKey.trim()) headers.Authorization = `Bearer ${cfg.apiKey.trim()}`;
  const res = await requestWithRetry(
    url,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: cfg.model.trim(),
        messages,
        temperature: 0.2,
        stream: false,
      }),
    },
    {
      provider: '大模型 API',
      timeoutMs: opts.settings.requestTimeoutMs || DEFAULT_TIMEOUT,
      signal: opts.signal,
      onRetry: (attempt, reason) => opts.onLog?.('warn', `大模型请求重试（第 ${attempt} 次）：${reason}`),
    },
  );
  let payload: any;
  try {
    payload = await res.json();
  } catch {
    throw new TranslationError('parse', '大模型接口返回的不是合法 JSON');
  }
  const content = extractChatContent(payload);
  const map = parseOpenAITranslations(
    content,
    items.map((i) => i.id),
  );
  const usage: TranslateUsage = {
    promptTokens: Number(payload?.usage?.prompt_tokens) || 0,
    completionTokens: Number(payload?.usage?.completion_tokens) || 0,
    requests: 1,
  };
  return { map, usage };
}

export async function translateOpenAIBatch(items: TextItem[], opts: BatchOptions): Promise<BatchResult> {
  assertNotAborted(opts.signal);
  const map = new Map<string, string>();
  const usage: TranslateUsage = { promptTokens: 0, completionTokens: 0, requests: 0 };
  let firstError: TranslationError | null = null;

  try {
    const first = await openAIRequest(items, opts);
    first.map.forEach((v, k) => map.set(k, v));
    usage.promptTokens += first.usage.promptTokens;
    usage.completionTokens += first.usage.completionTokens;
    usage.requests += first.usage.requests;
  } catch (err: any) {
    if (err instanceof TranslationError && (err.kind === 'auth' || err.kind === 'aborted' || err.kind === 'config' || err.kind === 'rate_limit')) {
      throw err;
    }
    if (items.length === 1) throw err;
    firstError = err instanceof TranslationError ? err : new TranslationError('parse', String(err?.message ?? err));
    opts.onLog?.('warn', `批量翻译失败，改为逐条重试：${firstError.message}`);
  }

  const missing = items.filter((i) => !map.has(i.id));
  // 只在批量结果有缺失且数量不多时逐条补译，避免异常时请求爆炸
  if (missing.length > 0 && missing.length <= 8) {
    for (const item of missing) {
      assertNotAborted(opts.signal);
      try {
        const terms = selectGlossaryForItems([item], opts.glossary);
        const res = await requestWithRetry(
          normalizeOpenAIUrl(opts.settings.engines.openai.baseUrl),
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(opts.settings.engines.openai.apiKey.trim()
                ? { Authorization: `Bearer ${opts.settings.engines.openai.apiKey.trim()}` }
                : {}),
            },
            body: JSON.stringify({
              model: opts.settings.engines.openai.model.trim(),
              messages: messageForItem(item, opts, terms),
              temperature: 0.2,
              stream: false,
            }),
          },
          {
            provider: '大模型 API',
            timeoutMs: opts.settings.requestTimeoutMs || DEFAULT_TIMEOUT,
            retries: 1,
            signal: opts.signal,
          },
        );
        const payload: any = await res.json();
        const content = extractChatContent(payload);
        const single = parseOpenAITranslations(content, [item.id]);
        single.forEach((v, k) => map.set(k, v));
        usage.promptTokens += Number(payload?.usage?.prompt_tokens) || 0;
        usage.completionTokens += Number(payload?.usage?.completion_tokens) || 0;
        usage.requests += 1;
        opts.onLog?.('info', `逐条补译成功：${item.text.slice(0, 22).replace(/\s+/g, ' ')}…`);
      } catch (err: any) {
        if (err instanceof TranslationError && (err.kind === 'auth' || err.kind === 'aborted' || err.kind === 'config')) throw err;
        opts.onLog?.('warn', `逐条补译失败：${err?.message ?? err}`);
      }
    }
  } else if (missing.length > 0) {
    opts.onLog?.('warn', `批量结果缺少 ${missing.length} 条译文，且未逐条补译`);
  }

  if (map.size === 0) {
    throw firstError ?? new TranslationError('parse', '大模型未返回任何有效译文');
  }
  return { translations: map, usage };
}

const DEEPL_TARGET: Record<TargetLang, string> = {
  'zh-CN': 'ZH-HANS',
  'zh-TW': 'ZH-HANT',
  en: 'EN-US',
  ja: 'JA',
};

const DEEPL_SOURCE: Record<SourceLang, string | undefined> = {
  auto: undefined,
  ja: 'JA',
  en: 'EN',
  ko: 'KO',
  ru: 'RU',
  'zh-CN': 'ZH',
  'zh-TW': 'ZH',
};

export async function translateDeepLBatch(items: TextItem[], opts: BatchOptions): Promise<BatchResult> {
  assertNotAborted(opts.signal);
  const cfg = opts.settings.engines.deepl;
  const key = cfg.apiKey.trim();
  if (!key) throw new TranslationError('config', '请先在设置中填写 DeepL API Key');
  const url = key.endsWith(':fx')
    ? 'https://api-free.deepl.com/v2/translate'
    : 'https://api.deepl.com/v2/translate';
  const protectedItems = items.map((item) => ({ item, ...protectTokens(item.text, opts.projectEngine) }));
  const body: Record<string, unknown> = {
    text: protectedItems.map((p) => p.text),
    target_lang: DEEPL_TARGET[opts.targetLang],
  };
  const src = DEEPL_SOURCE[opts.sourceLang];
  if (src) body.source_lang = src;
  const res = await requestWithRetry(
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `DeepL-Auth-Key ${key}`,
      },
      body: JSON.stringify(body),
    },
    {
      provider: 'DeepL',
      timeoutMs: opts.settings.requestTimeoutMs || DEFAULT_TIMEOUT,
      signal: opts.signal,
      onRetry: (attempt, reason) => opts.onLog?.('warn', `DeepL 请求重试（第 ${attempt} 次）：${reason}`),
    },
  );
  const payload: any = await res.json().catch(() => null);
  const translations = payload?.translations;
  if (!Array.isArray(translations)) throw new TranslationError('parse', 'DeepL 返回格式异常');
  const map = new Map<string, string>();
  protectedItems.forEach((p, idx) => {
    const raw = translations[idx]?.text;
    if (typeof raw === 'string' && raw.trim()) {
      const restored = restoreTokens(raw, p.tokens);
      map.set(p.item.id, restored);
    }
  });
  return { translations: map };
}

const GOOGLE_SOURCE: Record<SourceLang, string> = {
  auto: 'auto',
  ja: 'ja',
  en: 'en',
  ko: 'ko',
  ru: 'ru',
  'zh-CN': 'zh-CN',
  'zh-TW': 'zh-TW',
};

export function parseGoogleResponse(payload: any): string {
  if (!Array.isArray(payload) || !Array.isArray(payload[0])) {
    throw new TranslationError('parse', 'Google 翻译返回格式异常');
  }
  return payload[0]
    .map((seg: any) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
    .join('');
}

export async function translateGoogleItem(item: TextItem, opts: BatchOptions): Promise<string | null> {
  assertNotAborted(opts.signal);
  const protectedItem = protectTokens(item.text, opts.projectEngine);
  const params = new URLSearchParams({
    client: 'gtx',
    sl: GOOGLE_SOURCE[opts.sourceLang],
    tl: opts.targetLang,
    dt: 't',
  });
  const url = `https://translate.googleapis.com/translate_a/single?${params.toString()}`;
  const protectedItem2 = protectedItem;
  const res = await requestWithRetry(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: new URLSearchParams({ q: protectedItem2.text }).toString(),
    },
    {
      provider: 'Google 免费翻译',
      timeoutMs: opts.settings.requestTimeoutMs || DEFAULT_TIMEOUT,
      signal: opts.signal,
      onRetry: (attempt, reason) => opts.onLog?.('warn', `Google 翻译请求重试（第 ${attempt} 次）：${reason}`),
    },
  );
  const payload: any = await res.json().catch(() => null);
  const raw = parseGoogleResponse(payload);
  if (!raw.trim()) return null;
  return restoreTokens(raw, protectedItem2.tokens);
}

const LIBRE_TARGET: Record<TargetLang, string> = {
  'zh-CN': 'zh',
  'zh-TW': 'zh',
  en: 'en',
  ja: 'ja',
};

const LIBRE_SOURCE: Record<SourceLang, string> = {
  auto: 'auto',
  ja: 'ja',
  en: 'en',
  ko: 'ko',
  ru: 'ru',
  'zh-CN': 'zh',
  'zh-TW': 'zh',
};

export async function translateLibreItem(item: TextItem, opts: BatchOptions): Promise<string | null> {
  assertNotAborted(opts.signal);
  const cfg = opts.settings.engines.libretranslate;
  const url = normalizeLibreUrl(cfg.url);
  const protectedItem = protectTokens(item.text, opts.projectEngine);
  const body: Record<string, unknown> = {
    q: protectedItem.text,
    source: LIBRE_SOURCE[opts.sourceLang],
    target: LIBRE_TARGET[opts.targetLang],
    format: 'text',
  };
  if (cfg.apiKey.trim()) body.api_key = cfg.apiKey.trim();
  const res = await requestWithRetry(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    {
      provider: 'LibreTranslate',
      timeoutMs: opts.settings.requestTimeoutMs || DEFAULT_TIMEOUT,
      signal: opts.signal,
      onRetry: (attempt, reason) => opts.onLog?.('warn', `LibreTranslate 请求重试（第 ${attempt} 次）：${reason}`),
    },
  );
  const payload: any = await res.json().catch(() => null);
  let raw = payload?.translatedText;
  if (typeof raw !== 'string') throw new TranslationError('parse', 'LibreTranslate 返回格式异常');
  if (!raw.trim()) return null;
  return restoreTokens(raw, protectedItem.tokens);
}

export async function translateDemoBatch(items: TextItem[], opts: BatchOptions): Promise<BatchResult> {
  const map = new Map<string, string>();
  for (const item of items) {
    assertNotAborted(opts.signal);
    const hit = demoTranslateText(item.text);
    map.set(item.id, hit ?? `【演示译文】${item.text}`);
    await sleep(20, opts.signal);
  }
  return { translations: map };
}
