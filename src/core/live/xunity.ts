/**
 * XUnity.AutoTranslator 译文文件辅助函数。
 * 文件格式：每行 `原文=译文`，换行等控制字符以 \\n \\r \\t \\\\ 转义。
 */

export function unescapeXunity(text: string): string {
  return text.replace(/\\(\\|n|r|t)/g, (_m, ch: string) => {
    if (ch === 'n') return '\n';
    if (ch === 'r') return '\r';
    if (ch === 't') return '\t';
    return '\\';
  });
}

export function escapeXunity(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
}

export function parseXunityLine(line: string): { source: string; translation: string } | null {
  const raw = line.replace(/^\uFEFF+/, '').replace(/\r$/, '');
  if (!raw.trim()) return null;
  if (raw.trimStart().startsWith('//') || raw.trimStart().startsWith('#')) return null;
  const idx = raw.indexOf('=');
  if (idx <= 0) return null;
  const source = unescapeXunity(raw.slice(0, idx));
  const translation = unescapeXunity(raw.slice(idx + 1));
  if (!source.trim()) return null;
  return { source, translation };
}

export function parseXunityTranslationFile(text: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const parsed = parseXunityLine(line);
    if (parsed) map.set(parsed.source, parsed.translation);
  }
  return map;
}

export function serializeXunityMap(map: Map<string, string>): string {
  const lines: string[] = [];
  for (const [source, translation] of map) {
    if (!source.trim()) continue;
    lines.push(`${escapeXunity(source)}=${escapeXunity(translation)}`);
  }
  return lines.join('\n') + (lines.length > 0 ? '\n' : '');
}

export function mergeXunityTranslations(existingText: string, updates: Map<string, string>): string {
  const map = parseXunityTranslationFile(existingText);
  for (const [source, translation] of updates) {
    if (source.trim() && translation.trim()) map.set(source, translation);
  }
  return serializeXunityMap(map);
}
