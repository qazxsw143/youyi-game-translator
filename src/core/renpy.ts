import fsp from 'node:fs/promises';
import path from 'node:path';
import type { StringEntry } from '../shared/types';
import {
  findRenpyRoots,
  hashFile,
  listFiles,
  readFileSmart,
  toPosix,
  type EngineContext,
  type ScanDraft,
  type ScanResult,
} from './fsutil';

export interface RenpyLineParse {
  source: string;
  prefix: string;
  suffix: string;
  kind: 'dialogue' | 'choice';
  speakerVar?: string;
}

const SUFFIX_DIALOGUE =
  /^(?:\s+with\s+[A-Za-z_]\w*(?:\s+[A-Za-z_]\w*)*)?\s*(?::)?\s*(?:#.*)?$/;

/**
 * 解析单行 Ren'Py 脚本中的旁白 / 角色对话 / 菜单选项。
 * 返回 prefix 与 suffix，便于在回写时精确替换引号内文本而不破坏行内其它代码。
 */
export function parseRenpyDialogueLine(
  line: string,
  characters: Map<string, string>,
): RenpyLineParse | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('$')) return null;

  // 1) 旁白：以双引号开头
  const narr = /^(\s*)"((?:[^"\\]|\\.)*)"(.*)$/.exec(line);
  if (narr) {
    const suffix = narr[3];
    if (SUFFIX_DIALOGUE.test(suffix)) {
      const isChoice = /^\s*:\s*(?:#.*)?$/.test(suffix);
      return {
        source: narr[2],
        prefix: `${narr[1]}"`,
        suffix: `"${suffix}`,
        kind: isChoice ? 'choice' : 'dialogue',
      };
    }
  }

  // 2) 角色对话：<character> [attributes...] "text" [with ...]
  const say = /^(\s*)([A-Za-z_]\w*)((?:\s+@?[A-Za-z_]\w*)*)\s+"((?:[^"\\]|\\.)*)"(.*)$/.exec(line);
  if (say) {
    const who = say[2];
    const suffix = say[5];
    if ((characters.has(who) || who === 'extend') && SUFFIX_DIALOGUE.test(suffix)) {
      const quoteIndex = line.indexOf('"', say[1].length + who.length + say[3].length);
      return {
        source: say[4],
        prefix: line.slice(0, quoteIndex + 1),
        suffix: `"${suffix}`,
        kind: 'dialogue',
        speakerVar: who,
      };
    }
  }
  return null;
}

interface CharacterDefineParse {
  source: string;
  prefix: string;
  suffix: string;
  varName: string;
}

export function parseRenpyCharacterDefine(line: string): CharacterDefineParse | null {
  const head =
    /^(\s*(?:define|default)\s+([A-Za-z_]\w*)\s*=\s*(?:Character|DynamicCharacter)\(\s*(?:_\(\s*)?)"((?:[^"\\]|\\.)*)"(.*)$/.exec(
      line,
    );
  if (!head) return null;
  const prefix = line.slice(0, head[1].length + 1);
  return {
    source: head[3],
    prefix,
    suffix: `"${head[4]}`,
    varName: head[2],
  };
}

function isPythonBlockHeader(trimmed: string): boolean {
  return (
    /^(?:init\s+(?:-?\d+\s+)?)?python(?:\s+early)?\s*:/.test(trimmed) ||
    /^init\s+-?\d+\s+python\s*:/.test(trimmed) ||
    /^\$\s*$/.test(trimmed)
  );
}

function indentWidth(line: string): number {
  let width = 0;
  for (const ch of line) {
    if (ch === ' ') width += 1;
    else if (ch === '\t') width += 8 - (width % 8);
    else break;
  }
  return width;
}

export function extractRenpyFromText(text: string): ScanDraft[] {
  const lines = text.split(/\r?\n/);
  const characters = new Map<string, string>();
  const drafts: ScanDraft[] = [];
  let skipPythonIndent: number | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    const indent = indentWidth(line);

    if (skipPythonIndent !== null) {
      if (!trimmed) continue;
      if (indent > skipPythonIndent) continue;
      skipPythonIndent = null;
    }
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (isPythonBlockHeader(trimmed)) {
      skipPythonIndent = indent;
      continue;
    }

    const define = parseRenpyCharacterDefine(line);
    if (define) {
      characters.set(define.varName, define.source);
      if (define.source.trim()) {
        drafts.push({
          file: '',
          locator: { type: 'renpy-line', line: i, prefix: define.prefix, suffix: define.suffix },
          kind: 'name',
          source: define.source,
          context: `角色显示名（${define.varName}）`,
        });
      }
      continue;
    }

    const parsed = parseRenpyDialogueLine(line, characters);
    if (!parsed) continue;
    if (!parsed.source.trim()) continue;
    const speaker =
      parsed.speakerVar === 'extend'
        ? 'extend'
        : parsed.speakerVar
          ? characters.get(parsed.speakerVar) ?? parsed.speakerVar
          : undefined;
    drafts.push({
      file: '',
      locator: { type: 'renpy-line', line: i, prefix: parsed.prefix, suffix: parsed.suffix },
      kind: parsed.kind,
      speaker,
      source: parsed.source,
      context:
        parsed.kind === 'choice'
          ? '菜单选项'
          : speaker && speaker !== 'extend'
            ? `对话 · ${speaker}`
            : parsed.speakerVar === 'extend'
              ? '接续对话（extend）'
              : '旁白',
    });
  }
  return drafts;
}

export async function scanRenpy(root: string, _ctx: EngineContext): Promise<ScanResult> {
  const warnings: string[] = [];
  const gamedir = await findRenpyRoots(root);
  const rpyFiles = (await listFiles(gamedir, { extensions: ['.rpy'], recursive: true })).filter(
    (rel) => !rel.split('/').includes('tl') && path.basename(rel) !== 'yuyi_live_bridge.rpy',
  );
  const allRpyc = await listFiles(gamedir, { extensions: ['.rpyc'], recursive: true });
  const drafts: ScanDraft[] = [];
  const fileHashes: Record<string, string> = {};

  for (const rel of rpyFiles) {
    const full = path.join(gamedir, rel);
    let text: string;
    try {
      text = (await readFileSmart(full)).text;
    } catch (err: any) {
      warnings.push(`读取失败：${rel}（${err?.message ?? err}）`);
      continue;
    }
    const parsed = extractRenpyFromText(text);
    if (parsed.length > 0) {
      fileHashes[toPosix(path.relative(root, full))] = await hashFile(full);
    }
    for (const draft of parsed) {
      drafts.push({ ...draft, file: toPosix(path.relative(root, full)) });
    }
  }

  if (rpyFiles.length === 0 && allRpyc.length > 0) {
    warnings.push('仅检测到已编译的 .rpyc 脚本，没有可解析的 .rpy 源码；请安装 Ren\'Py SDK 或在源码工程中使用。');
  }

  return {
    engine: 'renpy',
    engineDetail: allRpyc.length > 0 ? `Ren'Py · 含 ${allRpyc.length} 个 .rpyc` : "Ren'Py 源码工程",
    drafts,
    fileHashes,
    filesScanned: rpyFiles.length,
    dataRoot: gamedir,
    rpyCount: rpyFiles.length,
    rpycCount: allRpyc.length,
    warnings,
  };
}

/** 将译文编码为 Ren'Py 双引号字符串内部形式（保留已有转义序列与文本标签） */
export function encodeRenpyText(text: string): string {
  const normalized = text.replace(/\r\n?/g, '\n');
  let out = '';
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    if (ch === '\\') {
      const next = normalized[i + 1];
      if (next !== undefined) {
        out += '\\' + next;
        i += 1;
      } else {
        out += '\\\\';
      }
    } else if (ch === '"') {
      out += '\\"';
    } else if (ch === '\n') {
      out += '\\n';
    } else if (ch === '\t') {
      out += '\\t';
    } else {
      out += ch;
    }
  }
  return out;
}

export async function patchRenpyFile(root: string, relFile: string, entries: StringEntry[]): Promise<void> {
  const abs = path.join(root, relFile);
  const { buffer, text, bom } = await readFileSmart(abs);
  const hasBom = bom || buffer[0] === 0xff;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const sorted = [...entries].sort((a, b) => {
    const la = a.locator.type === 'renpy-line' ? a.locator.line : 0;
    const lb = b.locator.type === 'renpy-line' ? b.locator.line : 0;
    return la - lb;
  });
  for (const entry of sorted) {
    if (entry.locator.type !== 'renpy-line') {
      throw new Error(`条目 ${entry.id} 的定位类型不是 Ren'Py 行`);
    }
    const { line, prefix, suffix } = entry.locator;
    if (line < 0 || line >= lines.length) {
      throw new Error(`${relFile} 第 ${line + 1} 行不存在`);
    }
    const current = lines[line];
    if (!current.startsWith(prefix) || (suffix && !current.endsWith(suffix))) {
      throw new Error(`${relFile} 第 ${line + 1} 行与扫描时不一致，已中止写入`);
    }
    lines[line] = prefix + encodeRenpyText(entry.translation) + suffix;
  }
  let out = lines.join(eol);
  if (hasBom && !bom) out = '\uFEFF' + out;
  await fsp.writeFile(abs, out, 'utf8');
}

export async function findRenpyExe(root: string): Promise<string | undefined> {
  try {
    const items = await fsp.readdir(root, { withFileTypes: true });
    const exes = items.filter((d) => d.isFile() && /\.exe$/i.test(d.name)).map((d) => d.name);
    const preferred = exes.find((n) => !/unins|crash|renpy\.exe/i.test(n)) ?? exes[0];
    if (preferred) return path.join(root, preferred);
  } catch {
    // ignore
  }
  return undefined;
}
