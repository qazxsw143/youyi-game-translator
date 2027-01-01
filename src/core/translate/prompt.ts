import type { GlossaryTerm } from '../../shared/types';
import { SOURCE_LANG_NAMES, TARGET_LANG_NAMES, type TextItem } from './types';
import type { BatchOptions } from './types';

export function selectGlossaryForItems(items: TextItem[], glossary: GlossaryTerm[], max = 30): GlossaryTerm[] {
  if (glossary.length === 0) return [];
  const scored = glossary
    .map((term) => {
      let hits = 0;
      for (const item of items) {
        if (!term.source) continue;
        if (term.caseSensitive ? item.text.includes(term.source) : item.text.toLowerCase().includes(term.source.toLowerCase())) {
          hits += 1;
        }
      }
      return { term, hits };
    })
    .filter((x) => x.hits > 0)
    .sort((a, b) => b.hits - a.hits || b.term.source.length - a.term.source.length)
    .slice(0, max)
    .map((x) => x.term);
  return scored.length > 0 ? scored : glossary.slice(0, Math.min(12, glossary.length));
}

export function buildOpenAISystemPrompt(opts: Pick<BatchOptions, 'projectEngine' | 'sourceLang' | 'targetLang'>, terms: GlossaryTerm[]): string {
  const gameLabel: Record<string, string> = {
    renpy: "Ren'Py 视觉小说",
    'rpgmaker-mv': 'RPG Maker MV 角色扮演游戏',
    'rpgmaker-mz': 'RPG Maker MZ 角色扮演游戏',
    unity: 'Unity 游戏',
  };
  const label = gameLabel[opts.projectEngine] ?? '游戏';
  const lines = [
    `你是一位资深游戏本地化译者，正在翻译一款${label}。`,
    `请把每条游戏文本从${SOURCE_LANG_NAMES[opts.sourceLang]}翻译为${TARGET_LANG_NAMES[opts.targetLang]}。`,
    '',
    '翻译要求：',
    '1. 译文自然、口语化、有画面感，符合角色身份与场景语气；对话简洁，适合游戏文本框显示。',
    '2. 严格保留所有控制符、占位符、变量、文本标签与转义序列，例如 {w}、{color=#fff}、[player]、\\V[1]、\\N[2]、\\C[0]、{0}、%s、{{name}}、<color=#fff>。不得翻译、删除、增加或调换它们。',
    '3. 保留原文的换行；不要合并不同条目。',
    '4. 人名、地名、技能名、道具名需前后统一，并优先使用下方术语表。',
    '5. 只输出 JSON，不要 Markdown 代码块，不要任何解释。格式固定为：{"translations":[{"id":"条目id","text":"译文"}]}，id 必须与输入一一对应。',
  ];
  if (terms.length > 0) {
    lines.push('', '术语表（原文 = 指定译名）：');
    for (const term of terms) {
      lines.push(`- ${term.source} = ${term.target}${term.note ? `（${term.note}）` : ''}`);
    }
  }
  return lines.join('\n');
}

export function buildOpenAIUserPrompt(items: TextItem[]): string {
  const payload = items.map((item) => ({
    id: item.id,
    text: item.text,
    ...(item.speaker ? { speaker: item.speaker } : {}),
    ...(item.context ? { context: item.context } : {}),
  }));
  return JSON.stringify({ items: payload });
}
