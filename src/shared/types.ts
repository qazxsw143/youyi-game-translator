export type EngineId =
  | 'renpy'
  | 'rpgmaker-mv'
  | 'rpgmaker-mz'
  | 'unity'
  | 'rpgmaker-legacy'
  | 'generic';

export type TranslationEngineId =
  | 'openai'
  | 'deepl'
  | 'google'
  | 'libretranslate'
  | 'baidu'
  | 'offline'
  | 'demo';

export type EntryKind =
  | 'dialogue'
  | 'choice'
  | 'menu'
  | 'item'
  | 'description'
  | 'name'
  | 'system'
  | 'ui'
  | 'map'
  | 'live'
  | 'other';

export type EntryStatus = 'untranslated' | 'translated' | 'reviewed' | 'ignored';
export type EntryOrigin = 'file' | 'live';

export type SourceLang = 'auto' | 'ja' | 'en' | 'ko' | 'ru' | 'zh-CN' | 'zh-TW';
export type TargetLang = 'zh-CN' | 'zh-TW' | 'en' | 'ja';

export type EntryLocator =
  | { type: 'renpy-line'; line: number; prefix: string; suffix: string }
  | { type: 'json-pointer'; pointer: string }
  | { type: 'csv-cell'; row: number; col: number; writeCol?: number; header: string; targetHeader?: string; key?: string }
  | { type: 'text-line'; line: number }
  | { type: 'live' };

export interface StringEntry {
  id: string;
  projectId: string;
  file: string;
  locator: EntryLocator;
  kind: EntryKind;
  speaker?: string;
  source: string;
  context?: string;
  translation: string;
  status: EntryStatus;
  applied?: boolean;
  origin?: EntryOrigin;
  updatedAt: number;
}

export interface ProjectStats {
  files: number;
  entries: number;
  translated: number;
  reviewed: number;
  untranslated: number;
  ignored: number;
  applied: number;
}

export interface DetectionInfo {
  dataRoot?: string;
  rpyCount?: number;
  rpycCount?: number;
  jsonCount?: number;
  textDir?: string;
  warnings?: string[];
}

export interface Project {
  id: string;
  name: string;
  path: string;
  exePath?: string;
  engine: EngineId;
  engineDetail: string;
  createdAt: number;
  updatedAt: number;
  lastScanAt?: number;
  languageFrom: SourceLang;
  languageTo: TargetLang;
  isDemo?: boolean;
  accent?: string;
  liveDir?: string;
  detection?: DetectionInfo;
  stats?: ProjectStats;
}

export interface GlossaryTerm {
  id: string;
  source: string;
  target: string;
  note?: string;
  caseSensitive?: boolean;
  createdAt: number;
}

export interface OpenAIConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  batchSize: number;
}

export interface DeepLConfig {
  apiKey: string;
}

export interface LibreTranslateConfig {
  url: string;
  apiKey: string;
}

export interface BaiduConfig {
  appId: string;
  secretKey: string;
}

export interface EngineSettings {
  openai: OpenAIConfig;
  deepl: DeepLConfig;
  google: { enabled: boolean };
  libretranslate: LibreTranslateConfig;
  baidu: BaiduConfig;
  /** 离线翻译引擎使用随应用附带的本地神经模型，无需额外配置 */
  offline: Record<string, never>;
  demo: Record<string, never>;
}

export interface Settings {
  engine: TranslationEngineId;
  engines: EngineSettings;
  defaultSource: SourceLang;
  defaultTarget: TargetLang;
  renpySdkPath?: string;
  requestTimeoutMs: number;
  liveAutoTranslate: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  engine: 'demo',
  engines: {
    openai: {
      baseUrl: 'https://api.openai.com/v1',
      apiKey: '',
      model: 'gpt-4o-mini',
      batchSize: 10,
    },
    deepl: { apiKey: '' },
    google: { enabled: true },
    libretranslate: { url: 'https://libretranslate.com', apiKey: '' },
    baidu: { appId: '', secretKey: '' },
    offline: {},
    demo: {},
  },
  defaultSource: 'auto',
  defaultTarget: 'zh-CN',
  renpySdkPath: '',
  requestTimeoutMs: 45000,
  liveAutoTranslate: true,
};

export interface ValidationIssue {
  entryId: string;
  file: string;
  level: 'error' | 'warning';
  code: string;
  message: string;
}

export interface BackupFileRecord {
  file: string;
  backupRel: string;
  beforeHash: string;
  afterHash: string;
}

export interface BackupRecord {
  id: string;
  createdAt: number;
  files: BackupFileRecord[];
  entryIds: string[];
  note?: string;
  compileMessage?: string;
}

export interface PatchFileGroup {
  file: string;
  entries: StringEntry[];
}

export interface PatchPlanData {
  projectId: string;
  engine: EngineId;
  readyGroups: PatchFileGroup[];
  readyCount: number;
  appliedCount: number;
  ignoredCount: number;
  untranslatedCount: number;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  backups: BackupRecord[];
  compileHint?: string;
}

export interface ApplyResult {
  ok: boolean;
  appliedEntries: number;
  files: number;
  backup?: BackupRecord;
  compileMessage?: string;
  error?: string;
}

export interface TranslateUsage {
  promptTokens: number;
  completionTokens: number;
  requests: number;
}

export interface TranslateResult {
  ok: boolean;
  jobId: string;
  done: number;
  total: number;
  failed: number;
  cancelled?: boolean;
  error?: string;
  usage: TranslateUsage;
}

export interface TranslateEvent {
  jobId: string;
  type: 'log' | 'updates' | 'done';
  level?: 'info' | 'success' | 'warn' | 'error';
  message?: string;
  updates?: StringEntry[];
  done?: number;
  total?: number;
  usage?: TranslateUsage;
  error?: string;
  cancelled?: boolean;
  failed?: number;
}

export type LiveMode = 'rpgmaker' | 'renpy' | 'unity';

export interface LiveEvent {
  id: string;
  ts: number;
  type: 'system' | 'captured' | 'translated' | 'error' | 'ready';
  source?: string;
  translation?: string;
  speaker?: string;
  choices?: string[];
  message?: string;
  engine?: string;
}

export interface LiveStatus {
  projectId: string;
  mode?: LiveMode;
  state: 'idle' | 'starting' | 'running' | 'stopped' | 'error';
  detail?: string;
  port?: number;
  endpoint?: string;
  events: LiveEvent[];
  captured: number;
  translated: number;
  failed: number;
  renpyInstalled?: boolean;
  unityDir?: string;
  unityDetected?: boolean;
  unityFile?: string;
}

export interface RenpyInstallStatus {
  installed: boolean;
  gamedir: string;
}

export type UnityScriptBackend = 'IL2CPP' | 'Mono' | 'unknown';
export type PeArch = 'x64' | 'x86' | 'unknown';
export type UnityRuntimeProvider = 'melonloader' | 'bepinex';

export interface UnityRuntimeStatus {
  /** 使用的加载器方案：IL2CPP 游戏为 MelonLoader，Mono 游戏为 BepInEx */
  provider: UnityRuntimeProvider;
  backend: UnityScriptBackend;
  arch: PeArch;
  /** 加载器（MelonLoader 或 BepInEx）是否已安装 */
  loaderInstalled: boolean;
  xunityInstalled: boolean;
  configInstalled: boolean;
  /** 由游译写入并管理的配置（卸载时会恢复或清理） */
  configManaged: boolean;
  installedByYuyi: boolean;
  ready: boolean;
  loaderVersion?: string;
  xunityVersion?: string;
  /** MelonLoader 方案：已安装的 XUnity 是否为支持 Il2CppTMPro 的兼容版（否则 TMP 文本不会被捕获） */
  xunityTmpCompat?: boolean;
  requiredLoader: string;
  requiredXunity: string;
  manifestPath?: string;
  configPath?: string;
  translationDir?: string;
  /** 游戏使用的 Unity 版本（MelonLoader 方案用来匹配依赖程序集） */
  unityVersion?: string;
  /** 非致命提示，例如依赖未能预置时首次启动需联网补齐 */
  warning?: string;
}

export interface UnityBridgeInfo {
  running: boolean;
  baseUrl: string;
}

export interface BootstrapData {
  projects: Project[];
  activeProjectId: string | null;
  activeEntries: StringEntry[];
  glossary: GlossaryTerm[];
  settings: Settings;
  dataDir: string;
  version: string;
}

export interface PreviewResult {
  path: string;
  suggestedName: string;
  engine: EngineId;
  engineDetail: string;
  exePath?: string;
  hint: string;
}

export interface AppInfo {
  dataDir: string;
  version: string;
  examplesDir: string;
  platform: string;
}

export const ENGINE_LABELS: Record<EngineId, string> = {
  renpy: "Ren'Py",
  'rpgmaker-mv': 'RPG Maker MV',
  'rpgmaker-mz': 'RPG Maker MZ',
  unity: 'Unity',
  'rpgmaker-legacy': 'RPG Maker XP / VX / VX Ace',
  generic: '通用文本',
};

export const TRANSLATION_ENGINE_LABELS: Record<TranslationEngineId, string> = {
  openai: '大模型 API',
  deepl: 'DeepL',
  google: 'Google 免费翻译',
  libretranslate: 'LibreTranslate',
  baidu: '百度翻译',
  offline: '离线翻译（本地模型）',
  demo: '演示引擎',
};

export const KIND_LABELS: Record<EntryKind, string> = {
  dialogue: '对话',
  choice: '选项',
  menu: '菜单',
  item: '道具',
  description: '描述',
  name: '名称',
  system: '系统',
  ui: '界面',
  map: '地图',
  live: '实时',
  other: '其他',
};

export const STATUS_LABELS: Record<EntryStatus, string> = {
  untranslated: '未翻译',
  translated: '已翻译',
  reviewed: '已审校',
  ignored: '已忽略',
};

export const SOURCE_LANG_LABELS: Record<SourceLang, string> = {
  auto: '自动识别',
  ja: '日语',
  en: '英语',
  ko: '韩语',
  ru: '俄语',
  'zh-CN': '简体中文',
  'zh-TW': '繁体中文',
};

export const TARGET_LANG_LABELS: Record<TargetLang, string> = {
  'zh-CN': '简体中文',
  'zh-TW': '繁体中文',
  en: '英语',
  ja: '日语',
};
