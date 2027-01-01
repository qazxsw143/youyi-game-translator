import type { EngineId, EntryStatus, StringEntry, ValidationIssue } from './types';

export interface ValidationMessage {
  code: string;
  level: 'error' | 'warning';
  message: string;
}

interface TokenDef {
  token: string;
  pattern: RegExp;
}

/**
 * 提取译文中必须保留的受保护片段。
 * - Ren'Py: {w} {color=#fff} 等文本标签，[player] 等插值
 * - RPG Maker: \V[1] \N[2] \C[0] \. \| 等控制符
 * - Unity / 通用: {0} {name} %s %1$d {{count}} 以及富文本标签
 */
export interface TokenSpan {
  index: number;
  length: number;
  token: string;
}

export function findProtectedTokenSpans(text: string, engine: EngineId): TokenSpan[] {
  const matches: Array<{ index: number; token: string }> = [];
  const pushMatches = (pattern: RegExp) => {
    const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m[0].length === 0) break;
      matches.push({ index: m.index, token: m[0] });
    }
  };

  if (engine === 'renpy') {
    // 成对标签作为整体保留：{color=#fff}...{/color}
    pushMatches(/\{[^{}\n]*\}/);
    pushMatches(/\[[^\[\]\n]+\]/);
    pushMatches(/\{\{|\}\}/);
  } else {
    if (engine === 'rpgmaker-mv' || engine === 'rpgmaker-mz' || engine === 'rpgmaker-legacy') {
      pushMatches(/\\(?:[A-Za-z]+(?:\[[^\]\n]*\])?|[\\{}|.!<>^$])/);
    }
    // 双花括号占位符优先于单花括号
    pushMatches(/\{\{[^{}\n]*\}\}/);
    pushMatches(/\{[A-Za-z_][\w.]*\}|\{\d+\}/);
    pushMatches(/%(?:\d+\$)?[sdif]|%\d+/);
    if (engine === 'unity') {
      pushMatches(/<\/?[A-Za-z][^<>\n]*>/);
    }
  }

  // 去重：同一位置被多个规则命中时优先保留更长的片段
  matches.sort((a, b) => a.index - b.index || b.token.length - a.token.length);
  const spans: TokenSpan[] = [];
  let occupiedUntil = -1;
  for (const item of matches) {
    if (item.index < occupiedUntil) continue;
    spans.push({ index: item.index, length: item.token.length, token: item.token });
    occupiedUntil = item.index + item.token.length;
  }
  return spans;
}

export function extractProtectedTokens(text: string, engine: EngineId): string[] {
  return findProtectedTokenSpans(text, engine).map((s) => s.token);
}

function countTokens(tokens: string[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const token of tokens) map.set(token, (map.get(token) ?? 0) + 1);
  return map;
}

export function validateTranslation(
  source: string,
  translation: string,
  engine: EngineId,
): ValidationMessage[] {
  const messages: ValidationMessage[] = [];
  if (!translation.trim()) {
    messages.push({ code: 'empty', level: 'error', message: '译文为空' });
    return messages;
  }
  if (!source.trim()) return messages;

  const srcTokens = extractProtectedTokens(source, engine);
  if (srcTokens.length === 0) return messages;
  const dstTokens = extractProtectedTokens(translation, engine);
  const srcCounts = countTokens(srcTokens);
  const dstCounts = countTokens(dstTokens);
  const allTokens = new Set([...srcCounts.keys(), ...dstCounts.keys()]);
  const missing: string[] = [];
  const extra: string[] = [];
  for (const token of allTokens) {
    const a = srcCounts.get(token) ?? 0;
    const b = dstCounts.get(token) ?? 0;
    if (b < a) missing.push(`${token} ×${a - b}`);
    if (b > a) extra.push(`${token} ×${b - a}`);
  }
  if (missing.length > 0) {
    messages.push({
      code: 'missing_tokens',
      level: 'error',
      message: `译文缺少受保护片段：${missing.join('、')}`,
    });
  }
  if (extra.length > 0) {
    messages.push({
      code: 'extra_tokens',
      level: 'error',
      message: `译文多出受保护片段：${extra.join('、')}`,
    });
  }
  return messages;
}

export function statusOf(entry: Pick<StringEntry, 'translation' | 'status'>): EntryStatus {
  return entry.status;
}

export function buildValidationIssues(entries: StringEntry[], engine: EngineId): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const entry of entries) {
    if (entry.status === 'untranslated' || entry.status === 'ignored') continue;
    if (!entry.translation.trim()) {
      issues.push({
        entryId: entry.id,
        file: entry.file,
        level: 'error',
        code: 'empty',
        message: '状态为已翻译但译文为空',
      });
      continue;
    }
    for (const msg of validateTranslation(entry.source, entry.translation, engine)) {
      issues.push({
        entryId: entry.id,
        file: entry.file,
        level: msg.level,
        code: msg.code,
        message: msg.message,
      });
    }
  }
  return issues;
}
