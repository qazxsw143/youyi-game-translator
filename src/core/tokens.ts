import { findProtectedTokenSpans } from '../shared/validate';
import type { EngineId } from '../shared/types';

const PUA_START = '\uE000';
const PUA_END = '\uE001';

function encodeIndex(n: number): string {
  return String(n)
    .split('')
    .map((d) => String.fromCharCode(0xe010 + Number(d)))
    .join('');
}

export interface ProtectedText {
  text: string;
  tokens: string[];
}

/**
 * 将控制符、标签、占位符替换为私有区字符占位，避免被传统机器翻译引擎破坏。
 * 仅用于 Google / DeepL / LibreTranslate 这类非 LLM 引擎。
 */
export function protectTokens(text: string, engine: EngineId): ProtectedText {
  const spans = findProtectedTokenSpans(text, engine);
  if (spans.length === 0) return { text, tokens: [] };
  const tokens = spans.map((s) => s.token);
  let out = '';
  let cursor = 0;
  spans.forEach((span, idx) => {
    out += text.slice(cursor, span.index) + PUA_START + encodeIndex(idx) + PUA_END;
    cursor = span.index + span.length;
  });
  out += text.slice(cursor);
  return { text: out, tokens };
}

export function restoreTokens(text: string, tokens: string[]): string {
  if (tokens.length === 0) return text;
  const re = new RegExp(`${PUA_START}([\\uE010-\\uE019]+)${PUA_END}`, 'g');
  return text.replace(re, (whole, digits: string) => {
    let n = 0;
    for (const ch of digits) n = n * 10 + (ch.charCodeAt(0) - 0xe010);
    return tokens[n] ?? whole;
  });
}
