import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { EntryKind, EntryLocator, EngineId, StringEntry } from '../shared/types';

export interface ScanDraft {
  file: string;
  locator: EntryLocator;
  kind: EntryKind;
  speaker?: string;
  source: string;
  context?: string;
}

export interface ScanResult {
  engine: EngineId;
  engineDetail: string;
  drafts: ScanDraft[];
  fileHashes: Record<string, string>;
  filesScanned: number;
  dataRoot?: string;
  rpyCount?: number;
  rpycCount?: number;
  jsonCount?: number;
  textDir?: string;
  warnings: string[];
}

export interface EngineContext {
  projectId: string;
  languageFrom: string;
  languageTo: string;
}

export const DEFAULT_IGNORE_DIRS = new Set([
  'node_modules',
  '.git',
  '.svn',
  '__pycache__',
  'yuyi_live',
  '.yuyi',
  'save',
  'saves',
  'cache',
  'logs',
  'bepinex',
  'autotranslator',
]);

export function toPosix(p: string): string {
  return p.replace(/\\/g, '/');
}

export function sha1(input: string | Buffer): string {
  return crypto.createHash('sha1').update(input).digest('hex');
}

export function sha256(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function shortId(input: string, length = 16): string {
  return sha1(input).slice(0, length);
}

export function makeEntryId(file: string, locator: EntryLocator, source: string): string {
  const loc = locator.type === 'live' ? 'live' : JSON.stringify(locator);
  return shortId(`${toPosix(file)}|${loc}|${source}`, 16);
}

export function finalizeDrafts(
  drafts: ScanDraft[],
  projectId: string,
  now = Date.now(),
): { entries: StringEntry[]; duplicates: number } {
  const seen = new Set<string>();
  const entries: StringEntry[] = [];
  let duplicates = 0;
  for (const draft of drafts) {
    if (!draft.source || !draft.source.trim()) continue;
    const id = makeEntryId(draft.file, draft.locator, draft.source);
    if (seen.has(id)) {
      duplicates += 1;
      continue;
    }
    seen.add(id);
    entries.push({
      id,
      projectId,
      file: toPosix(draft.file),
      locator: draft.locator,
      kind: draft.kind,
      speaker: draft.speaker,
      source: draft.source,
      context: draft.context,
      translation: '',
      status: 'untranslated',
      origin: 'file',
      updatedAt: now,
    });
  }
  return { entries, duplicates };
}

export async function listFiles(
  root: string,
  opts: {
    extensions?: string[];
    recursive?: boolean;
    maxDepth?: number;
    ignoreDirs?: Set<string>;
    maxFiles?: number;
    filenamePattern?: RegExp;
  } = {},
): Promise<string[]> {
  const exts = opts.extensions ? new Set(opts.extensions.map((e) => e.toLowerCase())) : null;
  const ignore = opts.ignoreDirs ?? DEFAULT_IGNORE_DIRS;
  const maxDepth = opts.maxDepth ?? 12;
  const maxFiles = opts.maxFiles ?? 20000;
  const out: string[] = [];

  async function visit(dir: string, depth: number) {
    if (out.length >= maxFiles) return;
    let items: fs.Dirent[];
    try {
      items = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items) {
      if (out.length >= maxFiles) return;
      const full = path.join(dir, item.name);
      if (item.isDirectory()) {
        if (depth >= maxDepth) continue;
        const lower = item.name.toLowerCase();
        if (ignore.has(lower)) continue;
        if (!opts.recursive) continue;
        await visit(full, depth + 1);
      } else if (item.isFile()) {
        const lower = item.name.toLowerCase();
        if (exts && !exts.has(path.extname(lower))) continue;
        if (opts.filenamePattern && !opts.filenamePattern.test(item.name)) continue;
        out.push(toPosix(path.relative(root, full)));
      }
    }
  }
  await visit(root, 0);
  return out.sort();
}

export async function readFileSmart(filePath: string): Promise<{
  buffer: Buffer;
  text: string;
  bom: boolean;
  eol: '\n' | '\r\n';
}> {
  const buffer = await fsp.readFile(filePath);
  const bom = buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf;
  const body = bom ? buffer.subarray(3) : buffer;
  let text: string;
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    text = buffer.subarray(2).toString('utf16le');
  } else {
    text = body.toString('utf8');
  }
  const eol: '\n' | '\r\n' = text.includes('\r\n') ? '\r\n' : '\n';
  return { buffer, text, bom, eol };
}

export async function hashFile(filePath: string): Promise<string> {
  const buffer = await fsp.readFile(filePath);
  return sha256(buffer);
}

export async function fileExists(p: string): Promise<boolean> {
  try {
    await fsp.access(p);
    return true;
  } catch {
    return false;
  }
}

export async function isDirectory(p: string): Promise<boolean> {
  try {
    return (await fsp.stat(p)).isDirectory();
  } catch {
    return false;
  }
}

export async function isFile(p: string): Promise<boolean> {
  try {
    return (await fsp.stat(p)).isFile();
  } catch {
    return false;
  }
}

/** 若选中的是 exe 文件，则返回其所在目录；若为目录则原样返回。 */
export async function resolveGameRoot(inputPath: string): Promise<string> {
  const stat = await fsp.stat(inputPath);
  return stat.isDirectory() ? path.resolve(inputPath) : path.dirname(path.resolve(inputPath));
}

/** 找到 Ren'Py 的 game 脚本目录（兼容用户直接选择 game 文件夹） */
export async function findRenpyRoots(root: string): Promise<string> {
  if (path.basename(root).toLowerCase() === 'game') {
    const here = await listFiles(root, { extensions: ['.rpy', '.rpyc'], recursive: false });
    if (here.length > 0) return root;
  }
  const gameDir = path.join(root, 'game');
  if (await isDirectory(gameDir)) return gameDir;
  return root;
}

/** 将目录名转为好看的默认项目名 */
export function suggestProjectName(root: string): string {
  let name = path.basename(root);
  if (/^(www|game|data)$/i.test(name)) name = path.basename(path.dirname(root));
  name = name
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return name || '未命名游戏';
}

export function jsonPointerEscape(key: string): string {
  return key.replace(/~/g, '~0').replace(/\//g, '~1');
}

export function jsonPointerUnescape(key: string): string {
  return key.replace(/~1/g, '/').replace(/~0/g, '~');
}

export function pointerJoin(base: string, ...keys: Array<string | number>): string {
  return base + keys.map((k) => '/' + jsonPointerEscape(String(k))).join('');
}

export function getByPointer(root: any, pointer: string): any {
  if (!pointer || pointer === '/') return root;
  const parts = pointer.split('/').slice(1).map(jsonPointerUnescape);
  let cur = root;
  for (const part of parts) {
    if (cur === null || cur === undefined) return undefined;
    cur = cur[part];
  }
  return cur;
}

export function setByPointer(root: any, pointer: string, value: any): boolean {
  if (!pointer.startsWith('/')) return false;
  const parts = pointer.split('/').slice(1).map(jsonPointerUnescape);
  if (parts.length === 0) return false;
  let cur = root;
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return false;
    cur = cur[parts[i]];
  }
  if (cur === null || cur === undefined || typeof cur !== 'object') return false;
  cur[parts[parts.length - 1]] = value;
  return true;
}

export function detectEol(text: string): '\n' | '\r\n' {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

export function serializeJsonLike(originalText: string, obj: any): { text: string; bom: boolean } {
  const bom = originalText.charCodeAt(0) === 0xfeff;
  const clean = bom ? originalText.slice(1) : originalText;
  const pretty = /\n\s+["}[\]\d-]/.test(clean) || clean.split('\n').length > 3;
  const eol = detectEol(clean);
  let out = pretty ? JSON.stringify(obj, null, 2) : JSON.stringify(obj);
  if (eol === '\r\n') out = out.replace(/\n/g, '\r\n');
  return { text: (bom ? '\uFEFF' : '') + out, bom };
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error('操作已取消');
    (err as any).code = 'ABORTED';
    throw err;
  }
}
