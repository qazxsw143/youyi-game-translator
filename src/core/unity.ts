import fsp from 'node:fs/promises';
import path from 'node:path';
import type { StringEntry } from '../shared/types';
import { parseCsv, stringifyCsv } from './csv';
import {
  fileExists,
  getByPointer,
  hashFile,
  listFiles,
  pointerJoin,
  readFileSmart,
  serializeJsonLike,
  setByPointer,
  toPosix,
  type EngineContext,
  type ScanDraft,
  type ScanResult,
} from './fsutil';

type LangCode = 'en' | 'ja' | 'zh-CN' | 'zh-TW' | 'ko' | 'ru';

const LOC_SEGMENTS = new Set([
  'localization',
  'localisation',
  'locales',
  'locale',
  'lang',
  'languages',
  'i18n',
  'l10n',
  'translations',
  'translation',
]);

const AUTO_PRIORITY: LangCode[] = ['ja', 'en', 'ko', 'ru', 'zh-TW', 'zh-CN'];

const NON_TRANSLATABLE_KEYS = new Set([
  'id',
  'key',
  'type',
  'icon',
  'icons',
  'sprite',
  'spritename',
  'image',
  'texture',
  'audio',
  'clip',
  'sound',
  'music',
  'asset',
  'assetname',
  'bundle',
  'path',
  'file',
  'filename',
  'scene',
  'prefab',
  'color',
  'font',
  'speakerid',
  'next',
  'locale',
  'language',
  'lang',
  'code',
  'version',
  'context',
  'comment',
  'note',
  'notes',
  'description_key',
]);

export function decodeLanguageCode(raw: string): LangCode | null {
  const k = raw.trim().toLowerCase().replace(/^\uFEFF/, '').replace(/[\s]+/g, '');
  if (!k) return null;
  if (['en', 'enus', 'en-us', 'eng', 'english'].includes(k) || /^en[-_]/.test(k)) return 'en';
  if (['ja', 'jp', 'jpn', 'ja-jp', 'jajp', 'japanese', 'jp-jp'].includes(k) || /^ja[-_]/.test(k)) return 'ja';
  if (
    ['zh-cn', 'zhcn', 'zh-hans', 'zh-hans-cn', 'chs', 'cn', 'schinese', 'chinese-simplified', 'simplifiedchinese', 'zh'].includes(k) ||
    /^zh[-_](cn|hans|sg)/.test(k)
  ) {
    return 'zh-CN';
  }
  if (
    ['zh-tw', 'zhtw', 'zh-hant', 'zh-hant-tw', 'cht', 'tw', 'tchinese', 'traditionalchinese', 'chinese-traditional'].includes(k) ||
    /^zh[-_](tw|hk|hant|mo)/.test(k)
  ) {
    return 'zh-TW';
  }
  if (['ko', 'kr', 'kor', 'ko-kr', 'korean'].includes(k) || /^ko[-_]/.test(k)) return 'ko';
  if (['ru', 'rus', 'ru-ru', 'russian'].includes(k) || /^ru[-_]/.test(k)) return 'ru';
  return null;
}

function isLangKey(key: string): boolean {
  return decodeLanguageCode(key) !== null;
}

function pickSourceLangKey(keys: string[], ctx: Pick<EngineContext, 'languageFrom' | 'languageTo'>): string | null {
  const preferred = ctx.languageFrom && ctx.languageFrom !== 'auto' ? decodeLanguageCode(ctx.languageFrom) : null;
  const target = decodeLanguageCode(ctx.languageTo);
  const candidates = keys.filter((k) => isLangKey(k));
  if (preferred) {
    const hit = candidates.find((k) => decodeLanguageCode(k) === preferred);
    if (hit) return hit;
  }
  for (const lang of AUTO_PRIORITY) {
    if (lang === target && candidates.some((k) => decodeLanguageCode(k) !== target)) continue;
    const hit = candidates.find((k) => decodeLanguageCode(k) === lang);
    if (hit) return hit;
  }
  return candidates[0] ?? null;
}

function isLocPath(rel: string): boolean {
  return rel
    .toLowerCase()
    .split('/')
    .slice(0, -1)
    .some((seg) => LOC_SEGMENTS.has(seg));
}

function isDialogueLikeName(rel: string): boolean {
  return /(?:dialog|dialogue|story|script|lines|conversation|say)/i.test(path.basename(rel));
}

function isTextLikeName(rel: string): boolean {
  return /(?:strings?|localization|localisation|locales?|dialogue|dialog|story|script|text|translations?|l10n|lang)/i.test(
    path.basename(rel),
  );
}

function looksLikeAssetPath(value: string): boolean {
  const v = value.trim();
  if (!v) return false;
  if (/^(https?:)?\/\//i.test(v)) return true;
  if (/^[\w\-./\\]+\.(png|jpe?g|webp|gif|bmp|ogg|wav|mp3|mp4|webm|unity|prefab|asset|mat|shader|ttf|otf|json|txt|csv)$/i.test(v)) return true;
  return false;
}

function looksLikeKey(value: string): boolean {
  return /^[a-z0-9_.\-]+$/i.test(value) && value.includes('.') && !value.includes(' ');
}

function isTranslatableValue(value: string): boolean {
  const t = value.trim();
  if (!t) return false;
  if (/^[\d\s+\-*/%.,:;]+$/.test(t)) return false;
  if (looksLikeAssetPath(t)) return false;
  return true;
}

function kindForFile(rel: string): ScanDraft['kind'] {
  return isDialogueLikeName(rel) ? 'dialogue' : 'ui';
}

function extractCsv(rel: string, text: string, ctx: EngineContext): { drafts: ScanDraft[]; skippedReason?: string } {
  const rows = parseCsv(text);
  if (rows.length < 2) return { drafts: [] };
  const header = rows[0];
  const langCols: Array<{ col: number; lang: LangCode; raw: string }> = [];
  header.forEach((h, idx) => {
    const lang = decodeLanguageCode(h);
    if (lang) langCols.push({ col: idx, lang, raw: h });
  });
  const distinct = new Set(langCols.map((c) => c.lang));
  const locLike = isLocPath(rel) || isTextLikeName(rel) || isDialogueLikeName(rel);
  if (langCols.length === 0 || (distinct.size < 2 && !locLike)) {
    return { drafts: [], skippedReason: 'CSV 表头未识别出语言列（或多语言列不足两列）' };
  }
  const preferred = ctx.languageFrom !== 'auto' ? decodeLanguageCode(ctx.languageFrom) : null;
  const target = decodeLanguageCode(ctx.languageTo);
  let srcCol = preferred ? langCols.find((c) => c.lang === preferred) : undefined;
  if (!srcCol) {
    for (const lang of AUTO_PRIORITY) {
      if (lang === target && langCols.some((c) => c.lang !== target)) continue;
      srcCol = langCols.find((c) => c.lang === lang);
      if (srcCol) break;
    }
  }
  if (!srcCol) srcCol = langCols[0];
  // 若 CSV 已存在目标语言列，则译文写入目标列；否则原地覆盖原文列
  const targetCol = target ? langCols.find((c) => c.lang === target && c.col !== srcCol.col) : undefined;
  const writeCol = targetCol ? targetCol.col : srcCol.col;
  const firstColLang = decodeLanguageCode(header[0] ?? '');
  const hasKeyCol = !firstColLang && header.length > langCols.length;
  const kind = kindForFile(rel);
  const drafts: ScanDraft[] = [];
  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    const value = row[srcCol.col] ?? '';
    if (!isTranslatableValue(value)) continue;
    if (looksLikeKey(value) && value === value.toLowerCase()) continue;
    const key = hasKeyCol ? row[0] : undefined;
    drafts.push({
      file: rel,
      locator: {
        type: 'csv-cell',
        row: r,
        col: srcCol.col,
        writeCol,
        header: srcCol.raw,
        ...(targetCol ? { targetHeader: targetCol.raw } : {}),
        ...(key ? { key } : {}),
      },
      kind,
      source: value,
      context: `${rel}${key ? ` · ${key}` : ''} · ${srcCol.raw}${targetCol ? ` → ${targetCol.raw}` : '（原地覆盖）'}`,
    });
  }
  return { drafts };
}

function collectPlain(
  node: any,
  ptr: string,
  rel: string,
  ctx: EngineContext,
  out: ScanDraft[],
  kind: ScanDraft['kind'],
  depth = 0,
) {
  if (depth > 16 || node === null || node === undefined) return;
  if (typeof node === 'string') {
    if (isTranslatableValue(node)) out.push({ file: rel, locator: { type: 'json-pointer', pointer: ptr || '/' }, kind, source: node, context: rel });
    return;
  }
  if (typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((v, i) => collectPlain(v, pointerJoin(ptr, i), rel, ctx, out, kind, depth + 1));
    return;
  }
  const keys = Object.keys(node);
  const localeKeys = keys.filter(isLangKey);
  const localeLike =
    localeKeys.length >= 2 &&
    localeKeys.every((k) => typeof node[k] === 'string' || node[k] === null || typeof node[k] === 'number');
  if (localeLike) {
    const srcKey = pickSourceLangKey(localeKeys, ctx);
    if (srcKey && typeof node[srcKey] === 'string' && isTranslatableValue(node[srcKey])) {
      out.push({
        file: rel,
        locator: { type: 'json-pointer', pointer: pointerJoin(ptr, srcKey) },
        kind,
        source: node[srcKey],
        context: `${rel} · ${srcKey}`,
      });
    }
    return;
  }
  for (const k of keys) {
    const lower = k.toLowerCase();
    if (NON_TRANSLATABLE_KEYS.has(lower) || k.startsWith('_')) continue;
    collectPlain(node[k], pointerJoin(ptr, k), rel, ctx, out, kind, depth + 1);
  }
}

function extractJson(
  rel: string,
  text: string,
  ctx: EngineContext,
): { drafts: ScanDraft[]; skippedReason?: string } {
  let root: any;
  try {
    root = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (err: any) {
    return { drafts: [], skippedReason: `JSON 解析失败：${err?.message ?? err}` };
  }
  const inLoc = isLocPath(rel) || isTextLikeName(rel) || isDialogueLikeName(rel);
  const kind = kindForFile(rel);
  const out: ScanDraft[] = [];

  // 形态 A：根对象直接按语言代码分组，例如 { "ja": {...}, "zh-CN": {...} }
  if (root && typeof root === 'object' && !Array.isArray(root)) {
    const keys = Object.keys(root);
    const rootLangKeys = keys.filter((k) => isLangKey(k) && (typeof root[k] === 'string' || (root[k] && typeof root[k] === 'object')));
    const otherKeys = keys.filter((k) => !isLangKey(k) && !NON_TRANSLATABLE_KEYS.has(k.toLowerCase()));
    if (rootLangKeys.length >= 1 && otherKeys.length <= 1 && rootLangKeys.some((k) => root[k] && typeof root[k] === 'object')) {
      const srcKey = pickSourceLangKey(rootLangKeys, ctx);
      if (srcKey) {
        collectPlain(root[srcKey], pointerJoin('', srcKey), rel, ctx, out, kind);
      }
      return { drafts: out };
    }
  }

  if (!inLoc) {
    // 非本地化目录的普通 JSON 不猜字段，避免误提取配置
    return { drafts: [], skippedReason: '非本地化目录的普通 JSON，已跳过' };
  }

  collectPlain(root, '', rel, ctx, out, kind);
  return { drafts: out };
}

function extractTxt(rel: string, text: string): ScanDraft[] {
  const kind = kindForFile(rel);
  const lines = text.split(/\r?\n/);
  const drafts: ScanDraft[] = [];
  for (let i = 0; i < lines.length && drafts.length < 5000; i += 1) {
    const raw = lines[i];
    const t = raw.trim();
    if (!t) continue;
    if (t.startsWith('#') || t.startsWith('//')) continue;
    if (/^[\[{].*[\]}]$/.test(t) && (t.startsWith('{') || t.startsWith('['))) continue;
    if (isTranslatableValue(t)) {
      drafts.push({
        file: rel,
        locator: { type: 'text-line', line: i },
        kind,
        source: t,
        context: `${rel} · 第 ${i + 1} 行`,
      });
    }
  }
  return drafts;
}

export async function findUnityExe(root: string): Promise<string | undefined> {
  try {
    const items = await fsp.readdir(root, { withFileTypes: true });
    const exes = items
      .filter((d) => d.isFile() && /\.exe$/i.test(d.name))
      .map((d) => d.name)
      .filter((n) => !/unins|crash|vcredist|dxwebsetup|notification|bepinex/i.test(n));
    if (exes.length === 0) return undefined;
    const dataDirs = items.filter((d) => d.isDirectory() && /_Data$/i.test(d.name)).map((d) => d.name.replace(/_Data$/i, ''));
    const matched = exes.find((e) => dataDirs.includes(e.replace(/\.exe$/i, '')));
    return path.join(root, matched ?? exes[0]);
  } catch {
    return undefined;
  }
}

export async function detectUnityBackend(root: string): Promise<string> {
  if (await fileExists(path.join(root, 'GameAssembly.dll'))) return 'IL2CPP';
  try {
    const dirs = (await fsp.readdir(root, { withFileTypes: true })).filter((d) => d.isDirectory() && /_Data$/i.test(d.name));
    for (const d of dirs) {
      if (await fileExists(path.join(root, d.name, 'Managed', 'Assembly-CSharp.dll'))) return 'Mono';
    }
  } catch {
    // ignore
  }
  return '脚本后端未知';
}

export async function scanUnity(root: string, ctx: EngineContext): Promise<ScanResult> {
  const warnings: string[] = [];
  const drafts: ScanDraft[] = [];
  const fileHashes: Record<string, string> = {};
  const candidates = await listFiles(root, {
    extensions: ['.csv', '.tsv', '.json', '.txt'],
    recursive: true,
    maxDepth: 7,
    maxFiles: 5000,
  });
  let filesScanned = 0;
  let textDir: string | undefined;

  for (const rel of candidates) {
    const lower = rel.toLowerCase();
    const base = path.basename(lower);
    const inStreaming = lower.startsWith('streamingassets/') || lower.includes('/streamingassets/');
    const inLoc = isLocPath(rel);
    const ext = path.extname(lower);
    if (!inLoc && !inStreaming) continue;
    if (inLoc && !textDir) textDir = toPosix(path.dirname(rel));
    if (ext === '.txt' && !inLoc && !isTextLikeName(rel)) continue;
    if (ext === '.json' && !inLoc && !isTextLikeName(rel) && !isDialogueLikeName(rel)) continue;

    const full = path.join(root, rel);
    let stat: any;
    try {
      stat = await fsp.stat(full);
    } catch {
      continue;
    }
    if (stat.size > 2 * 1024 * 1024) continue;
    let text: string;
    try {
      text = (await readFileSmart(full)).text;
    } catch (err: any) {
      warnings.push(`读取失败：${rel}`);
      continue;
    }

    const before = drafts.length;
    if (ext === '.csv' || ext === '.tsv') {
      const extracted = extractCsv(rel, text, ctx);
      if (extracted.drafts.length > 0) drafts.push(...extracted.drafts);
      else if (inLoc && extracted.skippedReason && ext === '.csv') {
        warnings.push(`${rel}：${extracted.skippedReason}`);
      }
    } else if (ext === '.json') {
      const extracted = extractJson(rel, text, ctx);
      if (extracted.drafts.length > 0) drafts.push(...extracted.drafts);
      else if (inLoc && extracted.skippedReason?.startsWith('JSON 解析失败')) warnings.push(`${rel}：${extracted.skippedReason}`);
    } else if (ext === '.txt') {
      drafts.push(...extractTxt(rel, text));
    }
    if (drafts.length > before) {
      filesScanned += 1;
      fileHashes[rel] = await hashFile(full);
    }
  }

  const backend = await detectUnityBackend(root);
  return {
    engine: 'unity',
    engineDetail: `Unity · ${backend} · StreamingAssets 文本`,
    drafts,
    fileHashes,
    filesScanned,
    dataRoot: await fileExists(path.join(root, 'StreamingAssets')) ? path.join(root, 'StreamingAssets') : root,
    textDir,
    warnings,
  };
}

export async function patchUnityFile(root: string, relFile: string, entries: StringEntry[]): Promise<void> {
  const abs = path.join(root, relFile);
  const { buffer, text, bom, eol } = await readFileSmart(abs);
  const rawText = buffer.toString('utf8');
  const ext = path.extname(relFile).toLowerCase();
  if (ext === '.csv' || ext === '.tsv') {
    const rows = parseCsv(text);
    for (const entry of entries) {
      if (entry.locator.type !== 'csv-cell') throw new Error(`条目 ${entry.id} 的定位类型不是 CSV 单元格`);
      const { row, col, writeCol } = entry.locator;
      if (row < 0 || row >= rows.length) throw new Error(`${relFile} 第 ${row + 1} 行不存在`);
      const targetRow = rows[row];
      const destCol = writeCol ?? col;
      while (targetRow.length <= destCol) targetRow.push('');
      targetRow[destCol] = entry.translation;
    }
    const outText = stringifyCsv(rows, eol, /[\r\n]$/.test(text));
    await fsp.writeFile(abs, (bom ? '\uFEFF' : '') + outText, 'utf8');
    return;
  }
  if (ext === '.json') {
    let data: any;
    try {
      data = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch (err: any) {
      throw new Error(`${relFile} 不是有效的 JSON：${err?.message ?? err}`);
    }
    for (const entry of entries) {
      if (entry.locator.type !== 'json-pointer') throw new Error(`条目 ${entry.id} 的定位类型不是 JSON 指针`);
      if (!setByPointer(data, entry.locator.pointer, entry.translation)) {
        throw new Error(`${relFile} 中找不到路径 ${entry.locator.pointer}，游戏文件可能已变更`);
      }
    }
    const { text: out } = serializeJsonLike(text, data);
    await fsp.writeFile(abs, out, 'utf8');
    return;
  }
  if (ext === '.txt') {
    const lines = text.split(/\r?\n/);
    for (const entry of entries) {
      if (entry.locator.type !== 'text-line') throw new Error(`条目 ${entry.id} 的定位类型不是文本行`);
      const { line } = entry.locator;
      if (line < 0 || line >= lines.length) throw new Error(`${relFile} 第 ${line + 1} 行不存在`);
      lines[line] = entry.translation.replace(/\r?\n/g, ' ');
    }
    const outText = lines.join(eol);
    await fsp.writeFile(abs, (bom ? '\uFEFF' : '') + outText, 'utf8');
    return;
  }
  throw new Error(`不支持的 Unity 文本文件类型：${relFile}`);
}
