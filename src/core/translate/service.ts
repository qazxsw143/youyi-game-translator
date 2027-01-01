import type {
  GlossaryTerm,
  Project,
  Settings,
  StringEntry,
  TranslateUsage,
} from '../../shared/types';
import { validateTranslation } from '../../shared/validate';
import {
  applyGlossaryToText,
} from './glossary';
import {
  translateDeepLBatch,
  translateDemoBatch,
  translateGoogleItem,
  translateLibreItem,
  translateOpenAIBatch,
  sleep,
} from './engines';
import { translateBaiduBatch } from './baidu';
import { translateOfflineBatch } from './offline';
import {
  TranslationError,
  type BatchOptions,
  type TextItem,
} from './types';

export interface TranslateRunInput {
  project: Project;
  entries: StringEntry[];
  settings: Settings;
  glossary: GlossaryTerm[];
  /** 离线翻译模型目录（resources/models） */
  offlineModelDir?: string;
  signal?: AbortSignal;
  onLog: (level: 'info' | 'success' | 'warn' | 'error', message: string) => void;
  onUpdates: (updates: StringEntry[]) => void | Promise<void>;
  onProgress?: (processed: number, total: number) => void;
  /** 是否包含实时挂钩捕获的条目（origin = 'live'）；实时翻译链路需要设为 true */
  includeLive?: boolean;
}

export interface TranslateRunResult {
  done: number;
  failed: number;
  total: number;
  usage: TranslateUsage;
  cancelled: boolean;
  error?: string;
}

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function snippet(text: string, max = 26): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

function isFatal(err: unknown): boolean {
  return err instanceof TranslationError && ['auth', 'config', 'aborted', 'rate_limit'].includes(err.kind);
}

function fatalMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export async function runTranslation(input: TranslateRunInput): Promise<TranslateRunResult> {
  const { project, settings, glossary, signal } = input;
  const engine = settings.engine;
  const targets = input.entries.filter(
    (e) => e.status !== 'ignored' && !e.applied && (input.includeLive || e.origin !== 'live') && e.source.trim(),
  );
  const total = targets.length;
  const usage: TranslateUsage = { promptTokens: 0, completionTokens: 0, requests: 0 };
  let done = 0;
  let failed = 0;
  let cancelled = false;
  let fatalError: string | undefined;

  if (total === 0) {
    input.onLog('warn', '没有可翻译的条目：未翻译/已翻译条目均可翻译，已写入游戏或已忽略的条目会跳过。');
    return { done: 0, failed: 0, total: 0, usage, cancelled: false };
  }

  const engineLabel: Record<string, string> = {
    openai: '大模型',
    deepl: 'DeepL',
    google: 'Google',
    libretranslate: 'LibreTranslate',
    baidu: '百度翻译',
    offline: '离线翻译',
    demo: '演示引擎',
  };
  const opts: BatchOptions = {
    projectEngine: project.engine,
    sourceLang: project.languageFrom,
    targetLang: project.languageTo,
    glossary,
    settings,
    offlineModelDir: input.offlineModelDir,
    signal,
    onLog: (level, message) => input.onLog(level, `[${engineLabel[engine]}] ${message}`),
  };

  if (engine === 'demo') {
    input.onLog('warn', '当前使用离线演示引擎：译文来自内置示例词库，未命中时输出占位文本，请勿用于正式发布。');
  }

  const pending: StringEntry[] = [];
  const flush = async (force = false) => {
    if (pending.length === 0) return;
    if (!force && pending.length < 6) return;
    const batch = pending.splice(0, pending.length);
    await input.onUpdates(batch);
    input.onProgress?.(done + failed, total);
  };

  const acceptTranslation = async (entry: StringEntry, rawText: string): Promise<void> => {
    const translation = applyGlossaryToText(rawText, entry.source, glossary).trim();
    if (!translation) {
      failed += 1;
      input.onLog('warn', `空译文已跳过：${snippet(entry.source)}`);
      return;
    }
    const issues = validateTranslation(entry.source, translation, project.engine);
    if (issues.some((i) => i.level === 'error')) {
      input.onLog('warn', `校验提醒：${issues.map((i) => i.message).join('；')}（${snippet(entry.source, 18)}）`);
    }
    const updated: StringEntry = {
      ...entry,
      translation,
      status: 'translated',
      updatedAt: Date.now(),
    };
    pending.push(updated);
    done += 1;
    await flush(false);
  };

  const handleFatal = (err: unknown) => {
    cancelled = true;
    fatalError = fatalMessage(err);
    input.onLog('error', fatalError);
  };

  try {
    if (engine === 'openai') {
      const batchSize = clamp(settings.engines.openai.batchSize || 10, 1, 30);
      const chunks: StringEntry[][] = [];
      for (let i = 0; i < targets.length; i += batchSize) chunks.push(targets.slice(i, i + batchSize));
      input.onLog(
        'info',
        `使用模型 ${settings.engines.openai.model || '（未填写）'} 翻译 ${targets.length} 条，共 ${chunks.length} 批（每批 ≤ ${batchSize} 条）。`,
      );
      for (let c = 0; c < chunks.length; c += 1) {
        if (signal?.aborted) {
          cancelled = true;
          break;
        }
        const chunk = chunks[c];
        const items: TextItem[] = chunk.map((e) => ({
          id: e.id,
          text: e.source,
          speaker: e.speaker,
          context: e.context,
        }));
        try {
          const result = await translateOpenAIBatch(items, opts);
          if (result.usage) {
            usage.promptTokens += result.usage.promptTokens;
            usage.completionTokens += result.usage.completionTokens;
            usage.requests += result.usage.requests;
          }
          let batchOk = 0;
          for (const entry of chunk) {
            const tr = result.translations.get(entry.id);
            if (typeof tr === 'string') {
              const before = done;
              await acceptTranslation(entry, tr);
              if (done > before) batchOk += 1;
            } else {
              failed += 1;
            }
          }
          input.onLog(
            batchOk === chunk.length ? 'success' : 'warn',
            `第 ${c + 1}/${chunks.length} 批完成：成功 ${batchOk}/${chunk.length} 条。`,
          );
        } catch (err: any) {
          if (err instanceof TranslationError && err.kind === 'aborted') {
            cancelled = true;
            break;
          }
          if (err instanceof TranslationError && err.kind === 'parse' && chunk.length > 1) {
            // 理论上引擎内部已做逐条补译；走到这里说明补译也失败
            failed += chunk.length;
            input.onLog('error', `第 ${c + 1} 批解析失败：${err.message}`);
            if (c >= chunks.length - 1) fatalError = err.message;
            continue;
          }
          handleFatal(err);
          break;
        }
      }
      await flush(true);
    } else if (engine === 'deepl') {
      const chunks: StringEntry[][] = [];
      for (let i = 0; i < targets.length; i += 25) chunks.push(targets.slice(i, i + 25));
      input.onLog('info', `使用 DeepL 翻译 ${targets.length} 条，共 ${chunks.length} 批。`);
      for (let c = 0; c < chunks.length; c += 1) {
        if (signal?.aborted) {
          cancelled = true;
          break;
        }
        const chunk = chunks[c];
        const items: TextItem[] = chunk.map((e) => ({ id: e.id, text: e.source }));
        try {
          const result = await translateDeepLBatch(items, opts);
          let ok = 0;
          for (const entry of chunk) {
            const tr = result.translations.get(entry.id);
            if (typeof tr === 'string') {
              const before = done;
              await acceptTranslation(entry, tr);
              if (done > before) ok += 1;
            } else {
              failed += 1;
            }
          }
          input.onLog(ok === chunk.length ? 'success' : 'warn', `第 ${c + 1}/${chunks.length} 批完成：成功 ${ok}/${chunk.length} 条。`);
        } catch (err: any) {
          if (err instanceof TranslationError && err.kind === 'aborted') {
            cancelled = true;
            break;
          }
          handleFatal(err);
          break;
        }
      }
      await flush(true);
    } else if (engine === 'google' || engine === 'libretranslate') {
      const concurrency = engine === 'google' ? 4 : 3;
      input.onLog('info', `使用 ${engineLabel[engine]} 翻译 ${targets.length} 条（并发 ${concurrency}）。`);
      let cursor = 0;
      let stopped = false;
      const worker = async () => {
        while (!stopped) {
          if (signal?.aborted) {
            stopped = true;
            cancelled = true;
            return;
          }
          const idx = cursor;
          cursor += 1;
          if (idx >= targets.length) return;
          const entry = targets[idx];
          const item: TextItem = { id: entry.id, text: entry.source, context: entry.context };
          try {
            const tr =
              engine === 'google' ? await translateGoogleItem(item, opts) : await translateLibreItem(item, opts);
            if (tr === null) {
              failed += 1;
            } else {
              await acceptTranslation(entry, tr);
            }
          } catch (err: any) {
            if (err instanceof TranslationError && err.kind === 'aborted') {
              stopped = true;
              cancelled = true;
              return;
            }
            if (isFatal(err)) {
              stopped = true;
              handleFatal(err);
              return;
            }
            failed += 1;
            input.onLog('warn', `翻译失败：${snippet(entry.source, 20)} — ${fatalMessage(err)}`);
          }
        }
      };
      await Promise.all(Array.from({ length: concurrency }, () => worker()));
      await flush(true);
    } else if (engine === 'baidu') {
      const chunks: StringEntry[][] = [];
      for (let i = 0; i < targets.length; i += 20) chunks.push(targets.slice(i, i + 20));
      input.onLog('info', `使用百度翻译翻译 ${targets.length} 条，共 ${chunks.length} 批（标准版 QPS=1 已做透明节流）。`);
      for (let c = 0; c < chunks.length; c += 1) {
        if (signal?.aborted) {
          cancelled = true;
          break;
        }
        const chunk = chunks[c];
        const items: TextItem[] = chunk.map((e) => ({ id: e.id, text: e.source }));
        try {
          const result = await translateBaiduBatch(items, opts);
          if (result.usage) usage.requests += result.usage.requests;
          let ok = 0;
          for (const entry of chunk) {
            const tr = result.translations.get(entry.id);
            if (typeof tr === 'string') {
              const before = done;
              await acceptTranslation(entry, tr);
              if (done > before) ok += 1;
            } else {
              failed += 1;
            }
          }
          input.onLog(ok === chunk.length ? 'success' : 'warn', `第 ${c + 1}/${chunks.length} 批完成：成功 ${ok}/${chunk.length} 条。`);
        } catch (err: any) {
          if (err instanceof TranslationError && err.kind === 'aborted') {
            cancelled = true;
            break;
          }
          handleFatal(err);
          break;
        }
      }
      await flush(true);
    } else if (engine === 'offline') {
      const chunks: StringEntry[][] = [];
      for (let i = 0; i < targets.length; i += 8) chunks.push(targets.slice(i, i + 8));
      input.onLog('info', `使用离线神经模型翻译 ${targets.length} 条，共 ${chunks.length} 批（本地推理，不联网）。`);
      for (let c = 0; c < chunks.length; c += 1) {
        if (signal?.aborted) {
          cancelled = true;
          break;
        }
        const chunk = chunks[c];
        const items: TextItem[] = chunk.map((e) => ({ id: e.id, text: e.source }));
        try {
          const result = await translateOfflineBatch(items, opts);
          let ok = 0;
          for (const entry of chunk) {
            const tr = result.translations.get(entry.id);
            if (typeof tr === 'string') {
              const before = done;
              await acceptTranslation(entry, tr);
              if (done > before) ok += 1;
            } else {
              failed += 1;
            }
          }
          input.onLog(ok === chunk.length ? 'success' : 'warn', `第 ${c + 1}/${chunks.length} 批完成：成功 ${ok}/${chunk.length} 条。`);
        } catch (err: any) {
          if (err instanceof TranslationError && err.kind === 'aborted') {
            cancelled = true;
            break;
          }
          handleFatal(err);
          break;
        }
      }
      await flush(true);
    } else if (engine === 'demo') {
      input.onLog('info', `使用离线演示引擎翻译 ${targets.length} 条。`);
      for (let i = 0; i < targets.length; i += 25) {
        if (signal?.aborted) {
          cancelled = true;
          break;
        }
        const chunk = targets.slice(i, i + 25);
        try {
          const result = await translateDemoBatch(
            chunk.map((e) => ({ id: e.id, text: e.source })),
            opts,
          );
          for (const entry of chunk) {
            const tr = result.translations.get(entry.id);
            if (typeof tr === 'string') await acceptTranslation(entry, tr);
            else failed += 1;
          }
        } catch (err: any) {
          if (err instanceof TranslationError && err.kind === 'aborted') {
            cancelled = true;
            break;
          }
          handleFatal(err);
          break;
        }
        await sleep(10, signal);
      }
      await flush(true);
    } else {
      throw new TranslationError('config', `未知的翻译引擎：${String(engine)}`);
    }
  } catch (err: any) {
    if (err instanceof TranslationError && err.kind === 'aborted') {
      cancelled = true;
    } else {
      fatalError = fatalError ?? fatalMessage(err);
      input.onLog('error', fatalError);
    }
    await flush(true);
  }

  if (signal?.aborted) cancelled = true;
  const unprocessed = Math.max(0, total - done - failed);
  if (!cancelled) failed += unprocessed;
  const result: TranslateRunResult = {
    done,
    failed,
    total,
    usage,
    cancelled,
    ...(fatalError ? { error: fatalError } : {}),
  };
  input.onProgress?.(done + failed, total);
  return result;
}
