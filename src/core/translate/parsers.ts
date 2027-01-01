import { TranslationError } from './types';

function stripFences(raw: string): string {
  let s = raw.trim();
  const fence = /^```(?:json|JSON)?\s*([\s\S]*?)\s*```$/.exec(s);
  if (fence) s = fence[1].trim();
  return s;
}

function tryJson(s: string): any | null {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

/**
 * 从大模型输出中稳健提取 id → 译文 映射。
 * 兼容 {"translations":[...]}、直接数组、{id: text} 对象以及代码块包裹。
 */
export function parseOpenAITranslations(content: string, expectedIds: string[]): Map<string, string> {
  const result = new Map<string, string>();
  if (typeof content !== 'string' || !content.trim()) {
    throw new TranslationError('parse', '模型返回了空内容');
  }
  const cleaned = stripFences(content);
  let parsed: any = tryJson(cleaned);
  if (parsed === null) {
    const candidates: string[] = [];
    const objStart = cleaned.indexOf('{');
    const objEnd = cleaned.lastIndexOf('}');
    if (objStart >= 0 && objEnd > objStart) candidates.push(cleaned.slice(objStart, objEnd + 1));
    const arrStart = cleaned.indexOf('[');
    const arrEnd = cleaned.lastIndexOf(']');
    if (arrStart >= 0 && arrEnd > arrStart) candidates.push(cleaned.slice(arrStart, arrEnd + 1));
    for (const c of candidates) {
      parsed = tryJson(c);
      if (parsed !== null) break;
    }
  }
  if (parsed === null) {
    throw new TranslationError('parse', '模型输出不是合法 JSON');
  }

  const add = (id: unknown, text: unknown) => {
    if (typeof id !== 'string' && typeof id !== 'number') return;
    if (typeof text !== 'string') return;
    const key = String(id);
    if (expectedIds.includes(key) && text.trim()) result.set(key, text);
  };

  const consume = (value: any) => {
    if (Array.isArray(value)) {
      value.forEach((item, idx) => {
        if (typeof item === 'string') {
          add(expectedIds[idx], item);
        } else if (item && typeof item === 'object') {
          add(item.id ?? item.key ?? idx, item.text ?? item.translation ?? item.translated ?? item.target);
        }
      });
      return;
    }
    if (value && typeof value === 'object') {
      if (Array.isArray(value.translations)) {
        consume(value.translations);
        return;
      }
      if (Array.isArray(value.items)) {
        consume(value.items);
        return;
      }
      // { "id": "译文" } 或 { "id": { "text": "译文" } }
      for (const [k, v] of Object.entries<any>(value)) {
        if (typeof v === 'string') add(k, v);
        else if (v && typeof v === 'object') add(k, v.text ?? v.translation);
      }
    }
  };

  consume(parsed);
  if (result.size === 0) {
    throw new TranslationError('parse', '模型输出中未找到可用的译文条目');
  }
  return result;
}

export function extractChatContent(payload: any): string {
  const choice = payload?.choices?.[0];
  if (!choice) throw new TranslationError('parse', '接口响应缺少 choices');
  const content = choice?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((part: any) => (typeof part === 'string' ? part : part?.text ?? '')).join('');
  }
  throw new TranslationError('parse', '接口响应缺少 message.content');
}
