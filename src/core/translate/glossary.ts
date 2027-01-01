import type { GlossaryTerm } from '../../shared/types';

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 术语表后处理：仅在原文确实包含术语且译文中仍保留术语原文时替换，避免误伤。
 */
export function applyGlossaryToText(text: string, source: string, terms: GlossaryTerm[]): string {
  if (!text || terms.length === 0) return text;
  let out = text;
  const sorted = [...terms].sort((a, b) => b.source.length - a.source.length);
  for (const term of sorted) {
    if (!term.source || !term.target || term.source === term.target) continue;
    const flags = term.caseSensitive ? 'g' : 'gi';
    const reSource = new RegExp(escapeRegExp(term.source), flags);
    if (!reSource.test(source)) continue;
    const reTarget = new RegExp(escapeRegExp(term.source), flags);
    out = out.replace(reTarget, (match) => (term.caseSensitive ? term.target : term.target));
  }
  return out;
}
