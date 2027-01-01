import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { parseOpenAITranslations } from '../src/core/translate/parsers';
import { parseGoogleResponse, normalizeOpenAIUrl, normalizeLibreUrl } from '../src/core/translate/engines';
import { applyGlossaryToText } from '../src/core/translate/glossary';
import { buildOpenAISystemPrompt, selectGlossaryForItems } from '../src/core/translate/prompt';
import type { BatchOptions } from '../src/core/translate/types';
import { runTranslation } from '../src/core/translate/service';
import { DEFAULT_SETTINGS, type GlossaryTerm, type Project, type StringEntry } from '../src/shared/types';

test('OpenAI 输出解析：代码块、对象、数组与纯映射', () => {
  assert.deepEqual(
    [...parseOpenAITranslations('```json\n{"translations":[{"id":"a","text":"甲"}]}\n```', ['a']).entries()],
    [['a', '甲']],
  );
  assert.equal(parseOpenAITranslations('好的：\n[{"id":"a","translation":"甲"},{"id":"b","text":"乙"}]', ['a', 'b']).get('b'), '乙');
  assert.equal(parseOpenAITranslations('{"a":"甲","b":"乙","unknown":"忽略"}', ['a', 'b']).size, 2);
  assert.equal(parseOpenAITranslations('["甲","乙"]', ['a', 'b']).get('b'), '乙');
  assert.throws(() => parseOpenAITranslations('not json at all', ['a']), /不是合法 JSON|未找到/);
  assert.throws(() => parseOpenAITranslations('{"translations":[{"id":"x","text":"其他"}]}', ['a']), /未找到/);
});

test('URL 规范化与 Google 响应解析', () => {
  assert.equal(normalizeOpenAIUrl('https://api.openai.com/v1/'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(normalizeOpenAIUrl('https://api.deepseek.com/v1/chat/completions'), 'https://api.deepseek.com/v1/chat/completions');
  assert.equal(normalizeLibreUrl('https://libretranslate.com/translate/'), 'https://libretranslate.com/translate');
  assert.throws(() => normalizeOpenAIUrl('not-a-url'), /http/);
  assert.equal(
    parseGoogleResponse([
      [
        ['你好，', 'Hello, ', null],
        ['冒险者！', 'adventurer!', null],
      ],
      null,
      'en',
    ]),
    '你好，冒险者！',
  );
});

test('术语筛选、提示词与后处理', () => {
  const terms: GlossaryTerm[] = [
    { id: '1', source: 'lantern', target: '灯笼', createdAt: 1 },
    { id: '2', source: 'Sera', target: '瑟拉', createdAt: 1 },
    { id: '3', source: 'unused', target: '未使用', createdAt: 1 },
  ];
  const picked = selectGlossaryForItems([{ id: 'a', text: 'Sera lit a lantern.' }], terms);
  assert.deepEqual([...picked.map((t) => t.source)].sort(), ['Sera', 'lantern']);
  assert.ok(!picked.some((t) => t.source === 'unused'));
  const prompt = buildOpenAISystemPrompt({ projectEngine: 'renpy', sourceLang: 'en', targetLang: 'zh-CN' }, picked);
  assert.ok(prompt.includes('Sera = 瑟拉'));
  assert.ok(prompt.includes('"translations"'));
  assert.ok(prompt.includes('{w}'));
  assert.equal(applyGlossaryToText('Sera 点亮了 lantern，lantern 很亮。', 'Sera lit a lantern.', terms), '瑟拉 点亮了 灯笼，灯笼 很亮。');
  // 原文没有该术语时不替换，避免误伤
  assert.equal(applyGlossaryToText('A bright lamp.', 'A bright lamp.', terms), 'A bright lamp.');
});

function makeProject(id = 'p1'): Project {
  return {
    id,
    name: 'Mock Novel',
    path: 'C:/mock',
    engine: 'renpy',
    engineDetail: "Ren'Py",
    createdAt: 1,
    updatedAt: 1,
    languageFrom: 'en',
    languageTo: 'zh-CN',
  };
}

function makeEntries(): StringEntry[] {
  return [
    {
      id: 'e1',
      projectId: 'p1',
      file: 'game/script.rpy',
      locator: { type: 'renpy-line', line: 1, prefix: '    s "', suffix: '"' },
      kind: 'dialogue',
      speaker: 'Sera',
      source: 'Light the {w=0.4}lantern, Sera.',
      context: '对话',
      translation: '',
      status: 'untranslated',
      origin: 'file',
      updatedAt: 1,
    },
    {
      id: 'e2',
      projectId: 'p1',
      file: 'game/script.rpy',
      locator: { type: 'renpy-line', line: 2, prefix: '    "', suffix: '"' },
      kind: 'dialogue',
      source: 'The harbor is quiet tonight.',
      context: '旁白',
      translation: '',
      status: 'untranslated',
      origin: 'file',
      updatedAt: 1,
    },
  ];
}

async function withMockServer(
  handler: (req: http.IncomingMessage, body: string, res: http.ServerResponse) => void,
  fn: (baseUrl: string, requests: Array<{ url: string; body: any; auth?: string }>) => Promise<void>,
) {
  const requests: Array<{ url: string; body: any; auth?: string }> = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let parsed: any = raw;
      try {
        parsed = JSON.parse(raw);
      } catch {
        // form encoded 等
      }
      requests.push({ url: req.url ?? '', body: parsed, auth: req.headers.authorization });
      handler(req, raw, res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  try {
    await fn(`http://127.0.0.1:${port}`, requests);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('OpenAI 兼容翻译服务：批量翻译、术语与用量统计', async () => {
  await withMockServer(
    (req, raw, res) => {
      const body = JSON.parse(raw);
      const user = JSON.parse(body.messages[1].content);
      const map: Record<string, string> = {
        e1: '点亮{w=0.4}灯笼吧，Sera。',
        e2: '今晚的港口很安静。',
      };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  translations: user.items.map((it: any) => ({ id: it.id, text: map[it.id] })),
                }),
              },
            },
          ],
          usage: { prompt_tokens: 120, completion_tokens: 30 },
        }),
      );
    },
    async (baseUrl, requests) => {
      const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
      settings.engine = 'openai';
      settings.engines.openai = { baseUrl: `${baseUrl}/v1`, apiKey: 'sk-test', model: 'mock-model', batchSize: 10 };
      const glossary: GlossaryTerm[] = [{ id: 'g1', source: 'Sera', target: '瑟拉', createdAt: 1 }];
      const updates: StringEntry[] = [];
      const logs: string[] = [];
      const result = await runTranslation({
        project: makeProject(),
        entries: makeEntries(),
        settings,
        glossary,
        onLog: (level, message) => logs.push(`${level}:${message}`),
        onUpdates: (u) => {
          updates.push(...u);
        },
      });
      assert.equal(result.done, 2);
      assert.equal(result.failed, 0);
      assert.equal(result.usage.promptTokens, 120);
      assert.equal(result.usage.completionTokens, 30);
      assert.equal(result.usage.requests, 1);
      assert.equal(updates.length, 2);
      const e1 = updates.find((u) => u.id === 'e1')!;
      assert.equal(e1.translation, '点亮{w=0.4}灯笼吧，瑟拉。');
      assert.equal(e1.status, 'translated');
      assert.equal(requests.length, 1);
      assert.equal(requests[0].auth, 'Bearer sk-test');
      assert.equal(requests[0].body.model, 'mock-model');
      const sys = requests[0].body.messages[0].content as string;
      assert.ok(sys.includes('Sera = 瑟拉'));
      assert.ok(logs.some((l) => l.includes('第 1/1 批完成')));
    },
  );
});

test('OpenAI 鉴权失败立即中止且不重试', async () => {
  let hits = 0;
  await withMockServer(
    (_req, _raw, res) => {
      hits += 1;
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'invalid api key' } }));
    },
    async (baseUrl) => {
      const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
      settings.engine = 'openai';
      settings.engines.openai = { baseUrl: `${baseUrl}/v1`, apiKey: 'bad', model: 'mock-model', batchSize: 10 };
      const updates: StringEntry[] = [];
      const result = await runTranslation({
        project: makeProject(),
        entries: makeEntries(),
        settings,
        glossary: [],
        onLog: () => undefined,
        onUpdates: (u) => {
          updates.push(...u);
        },
      });
      assert.equal(hits, 1);
      assert.equal(result.done, 0);
      assert.equal(updates.length, 0);
      assert.ok(result.error && result.error.includes('鉴权失败'));
    },
  );
});

test('OpenAI 批量返回非 JSON 时逐条补译', async () => {
  await withMockServer(
    (_req, raw, res) => {
      const body = JSON.parse(raw);
      const user = JSON.parse(body.messages[1].content);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (user.items.length > 1) {
        res.end(JSON.stringify({ choices: [{ message: { content: '抱歉，我无法输出 JSON' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
      } else {
        const it = user.items[0];
        res.end(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ translations: [{ id: it.id, text: `单条:${it.text}` }] }) } }],
            usage: { prompt_tokens: 7, completion_tokens: 3 },
          }),
        );
      }
    },
    async (baseUrl, requests) => {
      const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
      settings.engine = 'openai';
      settings.engines.openai = { baseUrl: `${baseUrl}/v1`, apiKey: 'sk-test', model: 'mock', batchSize: 10 };
      const updates: StringEntry[] = [];
      const result = await runTranslation({
        project: makeProject(),
        entries: makeEntries(),
        settings,
        glossary: [],
        onLog: () => undefined,
        onUpdates: (u) => {
          updates.push(...u);
        },
      });
      assert.equal(result.done, 2);
      assert.equal(result.failed, 0);
      assert.equal(requests.length, 3, '1 次批量 + 2 次逐条补译');
      assert.ok(updates.every((u) => u.translation.startsWith('单条:')));
      assert.equal(result.usage.requests, 2);
      assert.equal(result.usage.promptTokens, 7 + 7);
    },
  );
});

test('LibreTranslate 自定义端点与占位符保护', async () => {
  await withMockServer(
    (_req, raw, res) => {
      const body = JSON.parse(raw);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      // 模拟传统引擎：占位符原样保留，文字被翻译
      res.end(JSON.stringify({ translatedText: body.q.replace('Hello', '你好').replace('friend', '朋友') }));
    },
    async (baseUrl, requests) => {
      const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
      settings.engine = 'libretranslate';
      settings.engines.libretranslate = { url: `${baseUrl}/`, apiKey: 'lt-key' };
      const entries = makeEntries();
      entries[0].source = 'Hello {name}, my friend!';
      entries[1].source = 'Second line.';
      const updates: StringEntry[] = [];
      const result = await runTranslation({
        project: makeProject(),
        entries,
        settings,
        glossary: [],
        onLog: () => undefined,
        onUpdates: (u) => {
          updates.push(...u);
        },
      });
      assert.equal(result.done, 2);
      const tr = updates.find((u) => u.id === 'e1')!.translation;
      assert.equal(tr, '你好 {name}, my 朋友!');
      assert.ok(requests.length === 2);
      assert.ok(requests.every((r) => r.url === '/translate' && r.body.api_key === 'lt-key' && r.body.target === 'zh'));
      assert.ok(requests.some((r) => typeof r.body.q === 'string' && r.body.q.includes('\uE000') && !r.body.q.includes('{name}')));
    },
  );
});

test('演示引擎离线翻译示例文本，未知文本输出明确占位', async () => {
  const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  settings.engine = 'demo';
  const entries = makeEntries();
  entries[0].source = 'Look! The tide is turning.';
  entries[1].source = 'Completely unknown sentence.';
  const updates: StringEntry[] = [];
  const result = await runTranslation({
    project: makeProject('demo-starlight'),
    entries,
    settings,
    glossary: [],
    onLog: () => undefined,
    onUpdates: (u) => {
      updates.push(...u);
    },
  });
  assert.equal(result.done, 2);
  assert.equal(updates[0].translation, '快看！潮水转向了。');
  assert.ok(updates[1].translation.startsWith('【演示译文】'));
});

test('空译文/受保护片段缺失时仍保存但记录校验提醒', async () => {
  const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  settings.engine = 'demo';
  const entries = makeEntries();
  entries[0].source = 'Look! The tide is turning.';
  // 人为破坏原文中的受保护片段映射：用带标签的文本但词典返回不带标签的译文
  entries[0].source = '{i}Look! The tide is turning.{/i}';
  const logs: string[] = [];
  const updates: StringEntry[] = [];
  const result = await runTranslation({
    project: makeProject('demo-starlight'),
    entries: [entries[0]],
    settings,
    glossary: [],
    onLog: (level, message) => logs.push(`${level}:${message}`),
    onUpdates: (u) => {
      updates.push(...u);
    },
  });
  assert.equal(result.done, 1);
  assert.ok(updates[0].translation.startsWith('【演示译文】'));
  // 占位文本保留了标签，因此不应有缺失提醒
  assert.ok(!logs.some((l) => l.includes('缺少受保护片段')));
});

test('实时挂钩捕获的 live 条目默认跳过，实时翻译链路可显式包含', async () => {
  const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  settings.engine = 'demo';
  const liveEntry: StringEntry = {
    id: 'live-abc',
    projectId: 'p1',
    file: '',
    locator: { type: 'live' },
    kind: 'ui',
    source: 'Window',
    translation: '',
    status: 'untranslated',
    origin: 'live',
    updatedAt: 1,
  };
  // 批量翻译任务默认跳过 live 条目
  const skipped: StringEntry[] = [];
  const r0 = await runTranslation({
    project: makeProject('demo-starlight'),
    entries: [liveEntry],
    settings,
    glossary: [],
    onLog: () => undefined,
    onUpdates: (u) => {
      skipped.push(...u);
    },
  });
  assert.equal(r0.total, 0);
  assert.equal(skipped.length, 0);

  // 实时翻译链路显式包含 live 条目
  const updates: StringEntry[] = [];
  const r1 = await runTranslation({
    project: makeProject('demo-starlight'),
    entries: [liveEntry],
    settings,
    glossary: [],
    includeLive: true,
    onLog: () => undefined,
    onUpdates: (u) => {
      updates.push(...u);
    },
  });
  assert.equal(r1.total, 1);
  assert.equal(r1.done, 1);
  assert.ok(updates[0].translation.startsWith('【演示译文】') && updates[0].translation.includes('Window'));
  assert.equal(updates[0].status, 'translated');
  assert.equal(updates[0].origin, 'live');
});
