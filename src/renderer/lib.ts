import type {
  EngineId,
  EntryStatus,
  GlossaryTerm,
  Project,
  ProjectStats,
  Settings,
  StringEntry,
  TranslationEngineId,
} from '../shared/types';

export type PageId = 'dashboard' | 'projects' | 'library' | 'translate' | 'patches' | 'live' | 'glossary' | 'settings';

export interface EngineMeta {
  label: string;
  short: string;
  color: string;
  soft: string;
  glyph: string;
  blurb: string;
}

export const ENGINE_META: Record<EngineId, EngineMeta> = {
  renpy: {
    label: "Ren'Py",
    short: 'REN',
    color: '#ffcf8a',
    soft: 'rgba(255, 190, 100, 0.14)',
    glyph: 'R',
    blurb: '视觉小说脚本 · .rpy 对话 / 选项 / 角色名',
  },
  'rpgmaker-mv': {
    label: 'RPG Maker MV',
    short: 'MV',
    color: '#6fe3d0',
    soft: 'rgba(86, 220, 200, 0.14)',
    glyph: 'MV',
    blurb: 'data/*.json 事件、数据库与系统文本',
  },
  'rpgmaker-mz': {
    label: 'RPG Maker MZ',
    short: 'MZ',
    color: '#72d8ff',
    soft: 'rgba(80, 190, 255, 0.14)',
    glyph: 'MZ',
    blurb: 'data/*.json + 说话人名称，支持实时挂钩',
  },
  unity: {
    label: 'Unity',
    short: 'U',
    color: '#ff9aa5',
    soft: 'rgba(255, 130, 150, 0.14)',
    glyph: 'U',
    blurb: 'StreamingAssets 文本 + XUnity 实时桥',
  },
  'rpgmaker-legacy': {
    label: 'RPG Maker 旧版',
    short: 'RM',
    color: '#b6a8ff',
    soft: 'rgba(160, 140, 255, 0.14)',
    glyph: 'RM',
    blurb: 'XP / VX / VX Ace（.rvdata 暂不支持离线解析）',
  },
  generic: {
    label: '未识别引擎',
    short: '?',
    color: '#9fb0c2',
    soft: 'rgba(160, 175, 190, 0.12)',
    glyph: '?',
    blurb: '未识别到受支持的目录结构',
  },
};

export const ENGINE_ACCENT: Record<EngineId, string> = {
  renpy: '#f6b45c',
  'rpgmaker-mv': '#5ad8c4',
  'rpgmaker-mz': '#62c8f5',
  unity: '#ff8492',
  'rpgmaker-legacy': '#a99bf5',
  generic: '#8798aa',
};

export const TRANSLATION_ENGINES: TranslationEngineId[] = [
  'openai',
  'deepl',
  'google',
  'libretranslate',
  'baidu',
  'offline',
  'demo',
];

export interface TransEngineMeta {
  id: TranslationEngineId;
  name: string;
  sub: string;
  color: string;
  soft: string;
  glyph: string;
}

export const TRANS_ENGINE_META: Record<TranslationEngineId, TransEngineMeta> = {
  openai: {
    id: 'openai',
    name: '大模型 API',
    sub: 'OpenAI 兼容 · 质量最佳',
    color: '#ffbd6b',
    soft: 'rgba(255, 180, 95, 0.14)',
    glyph: 'AI',
  },
  deepl: {
    id: 'deepl',
    name: 'DeepL',
    sub: '稳定快速 · 需 API Key',
    color: '#6da8ff',
    soft: 'rgba(95, 150, 255, 0.14)',
    glyph: 'DL',
  },
  google: {
    id: 'google',
    name: 'Google 免费翻译',
    sub: '免 Key · 受网络影响',
    color: '#67d8b5',
    soft: 'rgba(85, 210, 175, 0.14)',
    glyph: 'G',
  },
  libretranslate: {
    id: 'libretranslate',
    name: 'LibreTranslate',
    sub: '可自托管 · 注重隐私',
    color: '#c59cff',
    soft: 'rgba(180, 140, 255, 0.14)',
    glyph: 'LT',
  },
  baidu: {
    id: 'baidu',
    name: '百度翻译',
    sub: '官方 API · 需 APP ID',
    color: '#ff9a62',
    soft: 'rgba(255, 150, 95, 0.14)',
    glyph: 'BD',
  },
  offline: {
    id: 'offline',
    name: '离线翻译',
    sub: '本地神经模型 · 无需网络',
    color: '#8fdc7c',
    soft: 'rgba(130, 220, 115, 0.14)',
    glyph: '离',
  },
  demo: {
    id: 'demo',
    name: '演示引擎',
    sub: '内置示例词库 · 体验流程',
    color: '#9fb0c2',
    soft: 'rgba(150, 170, 190, 0.13)',
    glyph: 'D',
  },
};

export interface OpenAICompatPreset {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  placeholderKey: string;
}

export const OPENAI_PRESETS: OpenAICompatPreset[] = [
  { id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', placeholderKey: 'sk-...' },
  { id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', placeholderKey: 'sk-...' },
  { id: 'siliconflow', name: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen2.5-7B-Instruct', placeholderKey: 'sk-...' },
  { id: 'dashscope', name: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus', placeholderKey: 'sk-...' },
  { id: 'ollama', name: 'Ollama 本地', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b', placeholderKey: '本地模型可留空' },
  { id: 'lmstudio', name: 'LM Studio 本地', baseUrl: 'http://127.0.0.1:1234/v1', model: 'qwen2.5-7b-instruct', placeholderKey: '本地模型可留空' },
  { id: 'custom', name: '自定义', baseUrl: '', model: '', placeholderKey: 'API Key' },
];

export function computeStats(entries: StringEntry[]): ProjectStats {
  const stats: ProjectStats = {
    files: 0,
    entries: 0,
    translated: 0,
    reviewed: 0,
    untranslated: 0,
    ignored: 0,
    applied: 0,
  };
  const files = new Set<string>();
  for (const e of entries) {
    if (e.origin === 'live') continue; // 实时捕获条目单独展示，不计入项目文本统计
    if (e.file) files.add(e.file);
    stats.entries += 1;
    if (e.applied) stats.applied += 1;
    if (e.status === 'ignored') stats.ignored += 1;
    else if (e.status === 'untranslated') stats.untranslated += 1;
    else if (e.status === 'reviewed') stats.reviewed += 1;
    else if (e.status === 'translated') stats.translated += 1;
  }
  stats.files = files.size;
  return stats;
}

export function coverageOf(stats: ProjectStats): number {
  const denom = stats.entries - stats.ignored;
  if (denom <= 0) return 0;
  return Math.min(1, (stats.translated + stats.reviewed) / denom);
}

export function activeEntries(entries: StringEntry[]): StringEntry[] {
  return entries.filter((e) => e.origin !== 'live' && !e.applied && e.status !== 'ignored');
}

export function engineReadiness(
  id: TranslationEngineId,
  settings: Settings,
): { ready: boolean; label: string; hint: string; tone: 'ok' | 'warn' | 'off' } {
  switch (id) {
    case 'openai': {
      const c = settings.engines.openai;
      const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/i.test(c.baseUrl || '');
      const hasUrl = /^https?:\/\//i.test((c.baseUrl || '').trim());
      const hasModel = !!(c.model || '').trim();
      const hasKey = !!(c.apiKey || '').trim() || local;
      if (hasUrl && hasModel && hasKey) {
        return { ready: true, label: '已配置', hint: `${c.model}`, tone: 'ok' };
      }
      return {
        ready: false,
        label: '未配置',
        hint: !hasUrl ? '填写 Base URL' : !hasModel ? '填写模型名称' : '填写 API Key',
        tone: 'warn',
      };
    }
    case 'deepl': {
      const key = (settings.engines.deepl.apiKey || '').trim();
      return key
        ? { ready: true, label: '已配置', hint: key.endsWith(':fx') ? 'DeepL API Free' : 'DeepL API Pro', tone: 'ok' }
        : { ready: false, label: '未配置', hint: '填写 API Key', tone: 'warn' };
    }
    case 'google':
      return { ready: settings.engines.google.enabled !== false, label: '免 Key', hint: '国内网络可能无法直连', tone: 'ok' };
    case 'libretranslate': {
      const c = settings.engines.libretranslate;
      const ok = /^https?:\/\//i.test((c.url || '').trim());
      return ok
        ? { ready: true, label: '可用', hint: c.apiKey ? '已填 API Key' : '未填 Key（公共实例可能需要）', tone: 'ok' }
        : { ready: false, label: '未配置', hint: '填写服务地址', tone: 'warn' };
    }
    case 'baidu': {
      const c = settings.engines.baidu;
      const hasId = !!(c.appId || '').trim();
      const hasKey = !!(c.secretKey || '').trim();
      if (hasId && hasKey) return { ready: true, label: '已配置', hint: 'APP ID 与密钥已填', tone: 'ok' };
      return { ready: false, label: '未配置', hint: !hasId ? '填写 APP ID' : '填写密钥', tone: 'warn' };
    }
    case 'offline':
      return { ready: true, label: '离线可用', hint: '英 / 日 → 中 · 本地模型', tone: 'ok' };
    case 'demo':
    default:
      return { ready: true, label: '离线可用', hint: '仅用于体验流程', tone: 'ok' };
  }
}

export function errorText(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '未知错误');
  return raw
    .replace(/^Error invoking remote method '[^']+':\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .replace(/^InvokeError:\s*/i, '');
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatClock(ts: number): string {
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

export function formatDateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function relativeTime(ts?: number): string {
  if (!ts) return '尚未';
  const diff = Date.now() - ts;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`;
  return formatDateTime(ts);
}

export function snippet(text: string, max = 32): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

export function truncateMiddle(text: string, max = 48): string {
  if (text.length <= max) return text;
  const head = Math.ceil((max - 1) * 0.58);
  const tail = max - 1 - head;
  return `${text.slice(0, head)}…${text.slice(-tail)}`;
}

export function countByKind(entries: StringEntry[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of entries) out[e.kind] = (out[e.kind] || 0) + 1;
  return out;
}

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function projectWithLiveStats(project: Project, entries: StringEntry[]): Project {
  return { ...project, stats: computeStats(entries) };
}

export function isEmptyTerm(term: GlossaryTerm): boolean {
  return !term.source.trim() || !term.target.trim();
}

export function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return '夜深了';
  if (h < 11) return '早上好';
  if (h < 14) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
}

export function todayLabel(): string {
  const d = new Date();
  const week = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日 · 星期${week}`;
}

export function countStatus(entries: StringEntry[], status: EntryStatus): number {
  return entries.filter((e) => e.status === status).length;
}
