import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DEFAULT_SETTINGS, type StringEntry } from '../src/shared/types';
import { runTranslation } from '../src/core/translate/service';
import {
  baiduSign,
  packBaiduLines,
  splitLongSegment,
  translateBaiduBatch,
} from '../src/core/translate/baidu';
import {
  cleanZhOutput,
  ensureTerminator,
  lookupUiDictionary,
  offlineRouteFor,
  translateOfflineBatch,
} from '../src/core/translate/offline';
import type { BatchOptions } from '../src/core/translate/types';

function makeOpts(overrides: Partial<BatchOptions> = {}): BatchOptions {
  const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  return {
    projectEngine: 'renpy',
    sourceLang: 'en',
    targetLang: 'zh-CN',
    glossary: [],
    settings,
    ...overrides,
  };
}

test('百度翻译：签名与官方文档示例一致，超长文本切分可还原', () => {
  assert.equal(baiduSign('2015063000000001', 'apple', '1435660288', '12345678'), 'f89f9594663708c1605f3d736d01d2d4');
  const long = 'This is the first sentence. '.repeat(80) + '最后一句。';
  const pieces = splitLongSegment(long);
  assert.ok(pieces.length > 1);
  for (const p of pieces) assert.ok(Buffer.byteLength(p, 'utf8') <= 1500);
  assert.equal(pieces.join(''), long);
  // 多行打包受字节与行数上限约束，且不丢行
  const lines = Array.from({ length: 45 }, (_, i) => ({ index: i, text: `Line ${i}: hello world` }));
  const chunks = packBaiduLines(lines);
  assert.ok(chunks.length >= 2);
  assert.equal(chunks.flat().length, 45);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 20);
    const q = chunk.map((l) => l.text).join('\n');
    assert.ok(Buffer.byteLength(q, 'utf8') <= 2400);
  }
});

test('百度翻译：提交签名、批量合并、占位符还原与逐行拼接', async () => {
  const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  settings.engine = 'baidu';
  settings.engines.baidu = { appId: '20240001', secretKey: 'secret-key' };
  const captured: Array<{ url: string; form: URLSearchParams }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input);
    const form = new URLSearchParams(String(init?.body ?? ''));
    captured.push({ url, form });
    const q = form.get('q') ?? '';
    const dstLines = q.split('\n').map((line) => `译:${line}`);
    return new Response(JSON.stringify({ from: 'en', to: 'zh', trans_result: dstLines.map((dst, i) => ({ src: `s${i}`, dst })) }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  try {
    const res = await translateBaiduBatch(
      [
        { id: 'a', text: 'Hello {name}, my friend!' },
        { id: 'b', text: 'First line.\nSecond line.' },
      ],
      makeOpts({ settings }),
    );
    assert.equal(captured.length, 1);
    assert.equal(captured[0].url, 'https://fanyi-api.baidu.com/api/trans/vip/translate');
    const form = captured[0].form;
    const q = form.get('q') ?? '';
    assert.equal(form.get('from'), 'en');
    assert.equal(form.get('to'), 'zh');
    assert.equal(form.get('appid'), '20240001');
    assert.equal(form.get('sign'), baiduSign('20240001', q, form.get('salt') ?? '', 'secret-key'));
    assert.ok(!q.includes('{name}'), '受保护占位符不应原样发给百度');
    assert.equal(res.translations.get('a'), '译:Hello {name}, my friend!');
    assert.equal(res.translations.get('b'), '译:First line.\n译:Second line.');
    assert.equal(res.usage?.requests, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('百度翻译：鉴权错误立即报错且不重试；缺少配置时给出明确提示', async () => {
  const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  settings.engine = 'baidu';
  settings.engines.baidu = { appId: '20240001', secretKey: 'wrong' };
  let calls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    calls += 1;
    return new Response(JSON.stringify({ error_code: '54001', error_msg: 'Invalid Sign' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  try {
    await assert.rejects(
      () => translateBaiduBatch([{ id: 'a', text: 'Hello' }], makeOpts({ settings })),
      /百度翻译错误 54001：签名错误/,
    );
    assert.equal(calls, 1, '签名错误不应重试');
  } finally {
    globalThis.fetch = originalFetch;
  }
  const missing = makeOpts();
  await assert.rejects(() => translateBaiduBatch([{ id: 'a', text: 'Hello' }], missing), /APP ID 与密钥/);
});

test('离线翻译：语言路由、界面词表与输出清理', () => {
  assert.equal(offlineRouteFor('en', 'zh-CN', 'Hello'), 'en');
  assert.equal(offlineRouteFor('ja', 'zh-CN', 'こんにちは'), 'ja');
  assert.equal(offlineRouteFor('auto', 'zh-CN', 'こんにちは、冒険者'), 'ja');
  assert.equal(offlineRouteFor('auto', 'zh-CN', 'Hello there'), 'en');
  assert.equal(offlineRouteFor('ko', 'zh-CN', '안녕하세요'), null);
  assert.equal(offlineRouteFor('en', 'zh-TW', 'Hello'), null);

  assert.equal(lookupUiDictionary('en', 'Settings'), '设置');
  assert.equal(lookupUiDictionary('en', '  yes! '), '是');
  assert.equal(lookupUiDictionary('ja', '設定'), '设置');
  assert.equal(lookupUiDictionary('en', 'unknown sentence'), null);

  assert.deepEqual(ensureTerminator('Settings', 'en'), { text: 'Settings.', added: true });
  assert.deepEqual(ensureTerminator('Settings.', 'en'), { text: 'Settings.', added: false });
  assert.deepEqual(ensureTerminator('設定', 'ja'), { text: '設定。', added: true });

  assert.equal(cleanZhOutput('设置设置设置。', false), '设置');
  assert.equal(cleanZhOutput('是的。 。 。 是的。', false), '是的');
  assert.equal(cleanZhOutput('你好,冒险家 欢迎来到银灯客栈', true), '你好，冒险家欢迎来到银灯客栈');
});

test('离线翻译：语言方向/模型目录校验', async () => {
  const enToEn = makeOpts({ targetLang: 'en', offlineModelDir: path.resolve('resources/models') });
  await assert.rejects(() => translateOfflineBatch([{ id: 'a', text: 'Hello' }], enToEn), /仅支持目标语言为简体中文/);

  const koSource = makeOpts({ sourceLang: 'ko', offlineModelDir: path.resolve('resources/models') });
  await assert.rejects(() => translateOfflineBatch([{ id: 'a', text: '안녕하세요' }], koSource), /不支持当前源语言：ko/);

  const noDir = makeOpts();
  await assert.rejects(() => translateOfflineBatch([{ id: 'a', text: 'Hello' }], noDir), /模型目录/);
});

test('离线翻译：随包模型可实际推理英语/日语 → 中文，并经由翻译服务写回', async () => {
  const settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  settings.engine = 'offline';
  const modelDir = path.resolve('resources/models');
  const opts = makeOpts({ settings, offlineModelDir: modelDir, sourceLang: 'auto' });
  const result = await translateOfflineBatch(
    [
      { id: 'ui', text: 'Settings' },
      { id: 'en', text: 'Hello, adventurer! Welcome to the Silver Lantern Inn.' },
      { id: 'ja', text: 'こんにちは、冒険者さん！銀灯亭へようこそ。' },
    ],
    opts,
  );
  assert.equal(result.translations.get('ui'), '设置');
  const en = result.translations.get('en') ?? '';
  assert.ok(en.length >= 4 && /[\u4e00-\u9fff]/.test(en), `英语句子应译出中文：${en}`);
  assert.ok(!en.includes('设置设置'), `不应出现重复输出：${en}`);
  const ja = result.translations.get('ja') ?? '';
  assert.ok(/[\u4e00-\u9fff]/.test(ja), `日语句子应译出中文：${ja}`);

  // 通过统一翻译服务跑一遍批量流程，确认选用 offline 分支并写回译文与术语表
  const entries: StringEntry[] = [
    {
      id: 'e1',
      projectId: 'p1',
      file: 'game/script.rpy',
      locator: { type: 'renpy-line', line: 1, prefix: '', suffix: '' },
      kind: 'dialogue',
      source: 'Settings',
      translation: '',
      status: 'untranslated',
      origin: 'file',
      updatedAt: 1,
    },
    {
      id: 'e2',
      projectId: 'p1',
      file: 'game/script.rpy',
      locator: { type: 'renpy-line', line: 2, prefix: '', suffix: '' },
      kind: 'dialogue',
      source: 'The ancient sword glows with a faint blue light.',
      translation: '',
      status: 'untranslated',
      origin: 'file',
      updatedAt: 1,
    },
  ];
  const updates: StringEntry[] = [];
  const logs: string[] = [];
  const run = await runTranslation({
    project: {
      id: 'p1',
      name: 'Offline Demo',
      path: 'C:/mock',
      engine: 'renpy',
      engineDetail: "Ren'Py",
      createdAt: 1,
      updatedAt: 1,
      languageFrom: 'auto',
      languageTo: 'zh-CN',
    },
    entries,
    settings,
    glossary: [],
    offlineModelDir: modelDir,
    onLog: (level, message) => logs.push(`${level}:${message}`),
    onUpdates: (u) => {
      updates.push(...u);
    },
  });
  assert.equal(run.done, 2);
  assert.equal(run.failed, 0);
  assert.equal(updates.find((u) => u.id === 'e1')?.translation, '设置');
  assert.ok(/[\u4e00-\u9fff]/.test(updates.find((u) => u.id === 'e2')?.translation ?? ''));
  assert.ok(logs.some((l) => l.includes('使用离线神经模型翻译')));
});
