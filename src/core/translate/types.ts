import type {
  EngineId,
  GlossaryTerm,
  Settings,
  SourceLang,
  TargetLang,
  TranslateUsage,
} from '../../shared/types';

export interface TextItem {
  id: string;
  text: string;
  speaker?: string;
  context?: string;
}

export interface BatchOptions {
  projectEngine: EngineId;
  sourceLang: SourceLang;
  targetLang: TargetLang;
  glossary: GlossaryTerm[];
  settings: Settings;
  /** 离线翻译模型所在目录（通常为应用附带的 resources/models）；由主进程传入 */
  offlineModelDir?: string;
  signal?: AbortSignal;
  onLog?: (level: 'info' | 'success' | 'warn' | 'error', message: string) => void;
}

export interface BatchResult {
  translations: Map<string, string>;
  usage?: TranslateUsage;
}

export type TranslationErrorKind = 'config' | 'auth' | 'network' | 'rate_limit' | 'parse' | 'aborted' | 'unknown';

export class TranslationError extends Error {
  kind: TranslationErrorKind;
  status?: number;
  constructor(kind: TranslationErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'TranslationError';
    this.kind = kind;
    this.status = status;
  }
}

export const SOURCE_LANG_NAMES: Record<SourceLang, string> = {
  auto: '自动识别（可能是日语或英语）',
  ja: '日语',
  en: '英语',
  ko: '韩语',
  ru: '俄语',
  'zh-CN': '简体中文',
  'zh-TW': '繁体中文',
};

export const TARGET_LANG_NAMES: Record<TargetLang, string> = {
  'zh-CN': '简体中文',
  'zh-TW': '繁体中文',
  en: '英语',
  ja: '日语',
};
