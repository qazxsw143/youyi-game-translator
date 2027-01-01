import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { SourceLang, TargetLang } from '../../shared/types';
import { protectTokens, restoreTokens } from '../tokens';
import { TranslationError, type BatchOptions, type BatchResult, type TextItem } from './types';

/**
 * 离线翻译引擎：随应用附带 Helsinki-NLP OPUS-MT 的量化 ONNX 模型
 * （opus-mt-en-zh 英语→中文、opus-mt-ja-en 日语→英语），
 * 由 @huggingface/transformers 在本地 CPU 推理，全程不访问网络。
 * 当前版本支持 英语 / 日语 → 简体中文；其他语言方向会给出明确提示。
 */

type OfflineLang = 'en' | 'ja';

/** 常见游戏界面/菜单短语词典：精确命中时直接返回，避免小模型对单词产生重复或错译 */
const EN_UI: Record<string, string> = {
  settings: '设置',
  options: '选项',
  'new game': '新游戏',
  'load game': '读取游戏',
  load: '读取',
  save: '保存',
  'save & return': '保存并返回',
  'save and return': '保存并返回',
  continue: '继续',
  start: '开始',
  'start game': '开始游戏',
  back: '返回',
  return: '返回',
  cancel: '取消',
  confirm: '确认',
  ok: '确定',
  yes: '是',
  no: '否',
  quit: '退出',
  exit: '退出',
  'exit game': '退出游戏',
  'main menu': '主菜单',
  'title screen': '标题画面',
  resume: '继续游戏',
  restart: '重新开始',
  pause: '暂停',
  inventory: '物品栏',
  items: '道具',
  item: '道具',
  skills: '技能',
  skill: '技能',
  status: '状态',
  equipment: '装备',
  equip: '装备',
  quest: '任务',
  quests: '任务列表',
  map: '地图',
  'world map': '世界地图',
  menu: '菜单',
  help: '帮助',
  credits: '制作人员名单',
  gallery: '画廊',
  extras: '附加内容',
  language: '语言',
  volume: '音量',
  'master volume': '主音量',
  'bgm volume': '背景音乐音量',
  'sfx volume': '音效音量',
  bgm: '背景音乐',
  sfx: '音效',
  graphics: '图像',
  'graphics quality': '画质',
  'display mode': '显示模式',
  fullscreen: '全屏',
  windowed: '窗口模式',
  resolution: '分辨率',
  controls: '操作',
  'customize controls': '自定义操作',
  'default keys': '默认按键',
  'key bindings': '按键设置',
  delete: '删除',
  'delete hero': '删除英雄',
  'delete enemy': '删除敌人',
  create: '创建',
  'create new enemy': '创建新敌人',
  edit: '编辑',
  'edit enemy': '编辑敌人',
  select: '选择',
  'select hero': '选择英雄',
  'back to title': '返回标题',
  'commence adventure': '开始冒险',
  adventure: '冒险',
  'player 1': '玩家 1',
  'player 2': '玩家 2',
  level: '等级',
  exp: '经验',
  hp: '生命值',
  mp: '魔法值',
  gold: '金币',
  attack: '攻击',
  defense: '防御',
  speed: '速度',
  agility: '敏捷',
  luck: '幸运',
  strength: '力量',
  magic: '魔法',
  next: '下一步',
  previous: '上一步',
  close: '关闭',
  open: '打开',
  buy: '购买',
  sell: '出售',
  use: '使用',
  auto: '自动',
  skip: '跳过',
  log: '记录',
  history: '历史记录',
  'auto save': '自动保存',
  'quick save': '快速保存',
  'game over': '游戏结束',
  victory: '胜利',
  defeat: '失败',
  'press any key to continue': '按任意键继续',
  'now loading': '加载中',
  loading: '加载中',
};

const JA_UI: Record<string, string> = {
  設定: '设置',
  オプション: '选项',
  新しいゲーム: '新游戏',
  はじめから: '从头开始',
  最初から: '从头开始',
  つづきから: '继续游戏',
  続きから: '继续游戏',
  ゲームを続ける: '继续游戏',
  続ける: '继续',
  再開: '继续',
  ロード: '读取',
  セーブ: '保存',
  保存する: '保存',
  'セーブして戻る': '保存并返回',
  戻る: '返回',
  キャンセル: '取消',
  確認: '确认',
  はい: '是',
  いいえ: '否',
  終了: '退出',
  ゲーム終了: '退出游戏',
  タイトルへ: '返回标题',
  タイトルに戻る: '返回标题',
  メインメニュー: '主菜单',
  インベントリ: '物品栏',
  アイテム: '道具',
  スキル: '技能',
  ステータス: '状态',
  装備: '装备',
  クエスト: '任务',
  マップ: '地图',
  ヘルプ: '帮助',
  クレジット: '制作人员名单',
  言語: '语言',
  音量: '音量',
  操作: '操作',
  一時停止: '暂停',
  自動: '自动',
  スキップ: '跳过',
  次のページ: '下一页',
  前のページ: '上一页',
  閉じる: '关闭',
  開く: '打开',
  使う: '使用',
  買う: '购买',
  売る: '出售',
  削除: '删除',
  新規作成: '新建',
  キャラクター作成: '创建角色',
  冒険を始める: '开始冒险',
  ゲームを始める: '开始游戏',
};

export function offlineRouteFor(sourceLang: SourceLang, targetLang: TargetLang, text: string): OfflineLang | null {
  if (targetLang !== 'zh-CN') return null;
  if (sourceLang === 'en') return 'en';
  if (sourceLang === 'ja') return 'ja';
  if (sourceLang === 'auto') {
    if (/[\u3040-\u30ff]/.test(text)) return 'ja';
    if (/[A-Za-z]/.test(text)) return 'en';
  }
  return null;
}

export function lookupUiDictionary(lang: OfflineLang, text: string): string | null {
  const raw = text.trim();
  if (!raw) return null;
  if (lang === 'en') {
    const key = raw
      .replace(/^[\s"'“”‘’]+|[\s"'“”‘’]+$/g, '')
      .replace(/[.!?…]+$/g, '')
      .replace(/\s+/g, ' ')
      .toLowerCase();
    return EN_UI[key] ?? null;
  }
  const key = raw.replace(/[。！？!?.\s]+$/g, '').trim();
  return JA_UI[key] ?? null;
}

/** 小模型对缺少句末标点的短句容易停不下来（重复输出），给输入补一个句末标点 */
export function ensureTerminator(text: string, lang: OfflineLang): { text: string; added: boolean } {
  const t = text.replace(/\s+$/g, '');
  if (!t) return { text: t, added: false };
  if (/[.!?…。！？：:;；)）\]】"'”’]$/.test(t)) return { text: t, added: false };
  return { text: t + (lang === 'ja' ? '。' : '.'), added: true };
}

function collapseRepeated(input: string): string {
  let s = input.trim();
  // 折叠连续重复的标点与空白（如 "是的。 。 。 是的。"）
  s = s.replace(/([。！？!?，,、；;：:])(?:\s*[。！？!?，,、；;：:])+/g, '$1');
  s = s.replace(/\s{2,}/g, ' ');
  // 整串（忽略末尾标点）由同一片段重复构成（如 "设置设置设置。"、"新游戏新游戏"）
  const trailMatch = /([。！？!?，,、；;：:.]+)$/.exec(s);
  const trail = trailMatch ? trailMatch[1] : '';
  const core = trail ? s.slice(0, s.length - trail.length) : s;
  for (let unit = 2; unit <= Math.min(20, Math.floor(core.length / 2)); unit += 1) {
    const piece = core.slice(0, unit);
    if (!piece.trim()) continue;
    let i = unit;
    let ok = true;
    while (i < core.length) {
      if (core.slice(i, i + unit) !== piece) {
        ok = false;
        break;
      }
      i += unit;
    }
    if (ok && i === core.length) return (piece + trail).trim();
  }
  // 以空格分隔的重复单词（如 "是 是 是"）
  const words = s.split(/\s+/).filter(Boolean);
  if (words.length >= 2 && words.length <= 8 && words.every((w) => w === words[0])) return words[0];
  // 以句末标点分隔的重复句（如 "是的。 是的。"）
  const sentences = s
    .split(/(?<=[。！？!?])\s*/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (sentences.length >= 2 && sentences.every((x) => x === sentences[0])) return sentences[0];
  return s;
}

/** 清理中文模型输出：折叠重复、修正中英文混排空格与半角标点；原文无句末标点时去掉补加的句号 */
export function cleanZhOutput(raw: string, sourceHadTerminator: boolean): string {
  let s = collapseRepeated(raw);
  s = s.replace(/\s+/g, ' ');
  s = s.replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g, '$1');
  s = s.replace(/([\u3400-\u9fff])\s*,/g, '$1，').replace(/,\s*(?=[\u3400-\u9fff])/g, '，');
  s = s.replace(/([\u3400-\u9fff])\s*\.\.\./g, '$1……');
  s = s.replace(/([\u3400-\u9fff])\s*\?/g, '$1？').replace(/\?\s*(?=[\u3400-\u9fff])/g, '？');
  s = s.replace(/([\u3400-\u9fff])\s*!/g, '$1！').replace(/!\s*(?=[\u3400-\u9fff])/g, '！');
  s = s.replace(/([\u3400-\u9fff])\s*:/g, '$1：').replace(/:\s*(?=[\u3400-\u9fff])/g, '：');
  s = s.replace(/([\u3400-\u9fff])\s*;/g, '$1；');
  s = s.replace(/\s+([，。！？；：、])/g, '$1').replace(/([，。！？；：、])\s+/g, '$1');
  s = s.trim();
  if (!sourceHadTerminator) s = s.replace(/[。.!！?？]+$/g, '').trim();
  return s;
}

type TranslationPipeline = (text: string, options?: Record<string, unknown>) => Promise<any>;

const pipelineCache = new Map<string, Promise<TranslationPipeline>>();
let transformersModule: Promise<any> | null = null;

function importTransformers(): Promise<any> {
  if (!transformersModule) {
    // 主进程编译为 CommonJS 时，TS 会把普通 import() 改写为 require()；该库只提供 ESM，需保留原生动态 import
    const dynamicImport = new Function('specifier', 'return import(specifier)') as (specifier: string) => Promise<any>;
    transformersModule = dynamicImport('@huggingface/transformers');
  }
  return transformersModule;
}

async function fileExists(file: string): Promise<boolean> {
  try {
    const st = await fs.stat(file);
    return st.isFile() && st.size > 0;
  } catch {
    return false;
  }
}

const REQUIRED_MODEL_FILES = [
  'config.json',
  'generation_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'onnx/encoder_model_quantized.onnx',
  'onnx/decoder_model_merged_quantized.onnx',
];

async function loadOfflinePipeline(
  modelDir: string,
  modelName: string,
  opts: BatchOptions,
): Promise<TranslationPipeline> {
  for (const rel of REQUIRED_MODEL_FILES) {
    if (!(await fileExists(path.join(modelDir, modelName, rel)))) {
      throw new TranslationError(
        'config',
        `离线翻译模型文件缺失：${modelName}/${rel}。请重新安装应用，或执行 npm run fetch:models 补齐 resources/models。`,
      );
    }
  }
  const key = `${modelDir}::${modelName}`;
  const cached = pipelineCache.get(key);
  if (cached) return cached;
  const task = (async () => {
    try {
      const mod = await importTransformers();
      const env = mod.env;
      env.allowRemoteModels = false;
      env.allowLocalModels = true;
      env.localModelPath = modelDir;
      env.cacheDir = path.join(os.tmpdir(), 'yuyi-offline-models');
      opts.onLog?.('info', `正在加载离线模型 ${modelName}（首次约需 1–3 秒）…`);
      const pipe = await mod.pipeline('translation', modelName, { dtype: 'q8', local_files_only: true });
      return pipe as TranslationPipeline;
    } catch (err: any) {
      throw new TranslationError('config', `离线翻译模型加载失败（${modelName}）：${err?.message ?? err}`);
    }
  })();
  pipelineCache.set(key, task);
  task.catch(() => pipelineCache.delete(key));
  return task;
}

async function runPipelineText(pipe: TranslationPipeline, text: string): Promise<string> {
  const input = text.replace(/\s+/g, ' ').trim();
  if (!input) return '';
  const words = input.split(' ').length;
  const maxNewTokens = Math.min(256, Math.max(32, words * 4 + 24));
  const out = await pipe(input, { max_new_tokens: maxNewTokens, num_beams: 1 });
  const first = Array.isArray(out) ? out[0] : out;
  return typeof first?.translation_text === 'string' ? first.translation_text.trim() : '';
}

export async function translateOfflineBatch(items: TextItem[], opts: BatchOptions): Promise<BatchResult> {
  if (opts.signal?.aborted) throw new TranslationError('aborted', '翻译已取消');
  if (opts.targetLang !== 'zh-CN') {
    throw new TranslationError('config', '离线翻译当前仅支持目标语言为简体中文（本地模型输出为简体中文）。');
  }
  if (opts.sourceLang === 'ko' || opts.sourceLang === 'ru' || opts.sourceLang === 'zh-CN' || opts.sourceLang === 'zh-TW') {
    throw new TranslationError(
      'config',
      `离线翻译当前仅支持英语、日语原文翻译为中文，不支持当前源语言：${opts.sourceLang}。`,
    );
  }
  if (!opts.offlineModelDir) {
    throw new TranslationError('config', '未找到离线翻译模型目录（resources/models），请重新安装应用。');
  }

  let warnedUnsupported = false;
  const translations = new Map<string, string>();
  for (const item of items) {
    if (opts.signal?.aborted) throw new TranslationError('aborted', '翻译已取消');
    const route = offlineRouteFor(opts.sourceLang, opts.targetLang, item.text);
    if (!route) {
      if (!warnedUnsupported) {
        warnedUnsupported = true;
        opts.onLog?.('warn', '部分文本不是英语或日语，离线模型无法识别，已跳过这些条目。');
      }
      continue;
    }
    const protectedItem = protectTokens(item.text, opts.projectEngine);
    const dictHit = protectedItem.tokens.length === 0 ? lookupUiDictionary(route, protectedItem.text) : null;
    let translated: string | null = dictHit;

    if (!translated) {
      try {
        const sourceHadTerminator = /[.!?…。！？]$/.test(protectedItem.text.trim());
        if (route === 'en') {
          const enzh = await loadOfflinePipeline(opts.offlineModelDir, 'opus-mt-en-zh', opts);
          const { text: withTerm } = ensureTerminator(protectedItem.text, 'en');
          const raw = await runPipelineText(enzh, withTerm);
          if (!raw) continue;
          translated = cleanZhOutput(raw, sourceHadTerminator);
        } else {
          const jaen = await loadOfflinePipeline(opts.offlineModelDir, 'opus-mt-ja-en', opts);
          const enzh = await loadOfflinePipeline(opts.offlineModelDir, 'opus-mt-en-zh', opts);
          const { text: withTermJa } = ensureTerminator(protectedItem.text, 'ja');
          const enRaw = await runPipelineText(jaen, withTermJa);
          if (!enRaw) continue;
          const { text: withTermEn } = ensureTerminator(enRaw, 'en');
          const raw = await runPipelineText(enzh, withTermEn);
          if (!raw) continue;
          translated = cleanZhOutput(raw, sourceHadTerminator);
        }
        if (translated) translated = restoreTokens(translated, protectedItem.tokens).trim();
      } catch (err: any) {
        if (err instanceof TranslationError) throw err;
        opts.onLog?.('warn', `离线翻译失败：${err?.message ?? err}`);
        continue;
      }
    }
    if (translated) translations.set(item.id, translated);
  }
  return { translations };
}
