import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { detectGame, scanGame, patchGameFile } from '../src/core/detect';
import { finalizeDrafts, getByPointer } from '../src/core/fsutil';
import { encodeRenpyText, extractRenpyFromText, parseRenpyCharacterDefine } from '../src/core/renpy';
import { DEMO_PENDING, DEMO_SEEDS, buildSeedMap, type DemoKind } from '../src/core/demo';
import { parseCsv } from '../src/core/csv';
import { parseXunityLine, mergeXunityTranslations, escapeXunity, unescapeXunity } from '../src/core/live/xunity';

const ROOT = process.cwd();

async function tempCopy(example: string): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'yuyi-test-'));
  await fsp.cp(path.join(ROOT, 'examples', example), dir, { recursive: true });
  return dir;
}

test('Ren\'Py：解析对话、选项与角色名，跳过 python 块与注释', () => {
  const script = `# comment
define s = Character("Sera", color="#fff")
define cfg = "not a character"

init python:
    def helper():
        """
        Docstring with "quotes" must not be extracted.
        """
        x = "not dialogue either"
        return x

label start:
    scene bg harbor with fade
    "Narration line."
    s happy "Hello, {w=0.4}[player]!" with dissolve
    extend " More words."
    $ renpy.notify("ignored")
    menu:
        "Step forward.":
            s "Let's go."
            jump next
        "Stay here.":
            "Silence."
`;
  const drafts = extractRenpyFromText(script);
  const sources = drafts.map((d) => d.source);
  assert.deepEqual(sources, [
    'Sera',
    'Narration line.',
    'Hello, {w=0.4}[player]!',
    ' More words.',
    'Step forward.',
    "Let's go.",
    'Stay here.',
    'Silence.',
  ]);
  assert.equal(drafts[0].kind, 'name');
  assert.equal(drafts[2].speaker, 'Sera');
  assert.equal(drafts[2].kind, 'dialogue');
  assert.equal(drafts[4].kind, 'choice');
  assert.ok(!sources.some((s) => s.includes('Docstring') || s.includes('not dialogue')));
  const def = parseRenpyCharacterDefine(`define k = Character("Old Keeper", color="#c7b8ff")`);
  assert.equal(def?.varName, 'k');
  assert.equal(def?.source, 'Old Keeper');
  assert.equal(def?.prefix, 'define k = Character("');
});

test('Ren\'Py 回写编码：引号、换行与已有转义序列', () => {
  assert.equal(encodeRenpyText('他说："你好"\n第二行'), '他说：\\"你好\\"\\n第二行');
  assert.equal(encodeRenpyText('{i}斜体{/i} 与 {w=0.5}'), '{i}斜体{/i} 与 {w=0.5}');
  assert.equal(encodeRenpyText('已有\\n换行和\\t制表'), '已有\\n换行和\\t制表');
  assert.equal(encodeRenpyText('C:\\path'), 'C:\\path');
});

test('三个示例工程均可被正确识别与提取', async () => {
  const starlight = await detectGame(path.join(ROOT, 'examples', 'starlight'));
  assert.equal(starlight.engine, 'renpy');
  assert.equal(starlight.supported, true);
  assert.equal(starlight.exePath, undefined);
  const starScan = await scanGame(starlight.root, starlight.engine, { projectId: 'p', languageFrom: 'en', languageTo: 'zh-CN' });
  assert.equal(starScan.drafts.length, 40);
  assert.equal(starScan.rpyCount, 2);
  assert.deepEqual(starScan.warnings, []);
  assert.equal(starScan.drafts.filter((d) => d.kind === 'choice').length, 3);
  assert.equal(starScan.drafts.filter((d) => d.kind === 'name').length, 3);
  assert.ok(starScan.drafts.some((d) => d.source === 'Together.' && d.kind === 'dialogue'));

  const rpg = await detectGame(path.join(ROOT, 'examples', 'mist-harbor'));
  assert.equal(rpg.engine, 'rpgmaker-mv');
  const rpgScan = await scanGame(rpg.root, rpg.engine, { projectId: 'p', languageFrom: 'en', languageTo: 'zh-CN' });
  assert.equal(rpgScan.drafts.length, 94);
  assert.equal(rpgScan.filesScanned, 13);
  assert.deepEqual([...new Set(rpgScan.drafts.filter((d) => d.speaker).map((d) => d.speaker))], ['Maren', 'Old Bell']);
  const bell = rpgScan.drafts.find((d) => d.source.startsWith('The old bell tolls'))!;
  assert.equal(bell.source, 'The old bell tolls \\V[1] times across the water.');
  assert.equal(bell.speaker, 'Old Bell');
  assert.equal(rpgScan.drafts.filter((d) => d.kind === 'choice').length, 3);

  const unity = await detectGame(path.join(ROOT, 'examples', 'neon-drift'));
  assert.equal(unity.engine, 'unity');
  assert.match(unity.engineDetail, /Unity/);
  const unityScan = await scanGame(unity.root, unity.engine, { projectId: 'p', languageFrom: 'en', languageTo: 'zh-CN' });
  assert.equal(unityScan.drafts.length, 28);
  assert.equal(unityScan.drafts.filter((d) => d.file.endsWith('strings.csv')).length, 16);
  assert.equal(unityScan.drafts.filter((d) => d.file.endsWith('battle_text.json')).length, 8);
  assert.equal(unityScan.drafts.filter((d) => d.file.endsWith('loading_tips.txt')).length, 4);
  const firstCsv = unityScan.drafts.find((d) => d.file.endsWith('strings.csv'))!;
  assert.deepEqual(firstCsv.locator, {
    type: 'csv-cell',
    row: 1,
    col: 1,
    writeCol: 2,
    header: 'en',
    targetHeader: 'zh-CN',
    key: 'menu.start',
  });
  assert.ok(!unityScan.drafts.some((d) => d.file.endsWith('README.txt')));
});

test('示例工程的每个文本都有演示映射（预译或待译）', async () => {
  for (const kind of ['starlight', 'mist-harbor', 'neon-drift'] as DemoKind[]) {
    const example = kind === 'starlight' ? 'starlight' : kind === 'mist-harbor' ? 'mist-harbor' : 'neon-drift';
    const det = await detectGame(path.join(ROOT, 'examples', example));
    const scan = await scanGame(det.root, det.engine, { projectId: 'p', languageFrom: 'en', languageTo: 'zh-CN' });
    const seeds = buildSeedMap(kind);
    const pending = DEMO_PENDING[kind];
    const seedsUsed = new Set<string>();
    for (const d of scan.drafts) {
      if (seeds.has(d.source)) {
        seedsUsed.add(d.source);
        continue;
      }
      assert.ok(d.source in pending, `${kind} 缺少演示译文：${d.source}`);
    }
    assert.equal(seedsUsed.size, seeds.size, `${kind} 有未被提取到的预热译文键`);
    // 预译与待译之间不应重叠（否则待译条目会直接命中预译）
    for (const key of Object.keys(pending)) {
      if (key === 'Attack') continue; // 与预译 Attack 同名，实际条目已译
      assert.ok(!seeds.has(key), `${kind} 待译键与预译重叠：${key}`);
    }
  }
});

test('Ren\'Py 回写：只替换引号内文本，保持脚本结构', async () => {
  const dir = await tempCopy('starlight');
  try {
    const det = await detectGame(dir);
    const scan = await scanGame(det.root, det.engine, { projectId: 'p', languageFrom: 'en', languageTo: 'zh-CN' });
    const { entries } = finalizeDrafts(scan.drafts, 'p');
    const seeds = buildSeedMap('starlight');
    const pending = DEMO_PENDING.starlight;
    const toApply = entries.filter((e) => e.kind !== 'name').map((e) => ({
      ...e,
      translation: seeds.get(e.source)?.translation ?? pending[e.source] ?? e.source,
      status: 'translated' as const,
    }));
    const scriptPath = path.join(dir, 'game', 'script.rpy');
    const before = await fsp.readFile(scriptPath, 'utf8');
    const lineCountBefore = before.split('\n').length;
    await patchGameFile(det.engine, det.root, 'game/script.rpy', toApply.filter((e) => e.file === 'game/script.rpy'));
    const after = await fsp.readFile(scriptPath, 'utf8');
    assert.equal(after.split('\n').length, lineCountBefore);
    assert.ok(after.includes('    s "今晚的灯火真美……{w=0.4}不是吗？"'));
    assert.ok(after.includes('    "Their voices rose with the tide, and the ship turned home."') === false);
    assert.ok(after.includes('    "他们的歌声随潮水升起，那艘船调头归航。"'));
    assert.ok(after.includes('        "踏上光之路。":'));
    assert.ok(after.includes('define s = Character("Sera", color="#ffd27d")'), '角色名条目未包含时应保持原样');
    assert.ok(after.includes('label ending_together:'));
    assert.ok(after.includes('        jump ending_together'));
    const options = await fsp.readFile(path.join(dir, 'game', 'options.rpy'), 'utf8');
    assert.ok(options.includes('This docstring is not dialogue'));
    // 原文件不包含任何未译的原始英文旁白
    assert.ok(!after.includes('Below the pier, thousands of reflections'));
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('RPG Maker 回写：按 JSON 指针替换，保留结构与转义', async () => {
  const dir = await tempCopy('mist-harbor');
  try {
    const det = await detectGame(dir);
    const scan = await scanGame(det.root, det.engine, { projectId: 'p', languageFrom: 'en', languageTo: 'zh-CN' });
    const { entries } = finalizeDrafts(scan.drafts, 'p');
    const seeds = buildSeedMap('mist-harbor');
    const pending = DEMO_PENDING['mist-harbor'];
    const bySource = (src: string) => entries.find((e) => e.source === src)!;
    const targets = [
      bySource('\\C[5]Fog Sprite\\C[0] hums like rain on a tin roof.'),
      bySource('The old bell tolls \\V[1] times across the water.'),
      bySource('A lantern flickers in the \\C[3]east window\\C[0] of the inn.'),
      bySource('Take a room for the night.'),
      bySource('Welcome to the Mist Harbor Inn, traveler.'),
      bySource('\\C[2]Maren\\C[0] stacks the chairs and hums an old sailing tune.'),
    ].map((e) => ({ ...e, translation: seeds.get(e.source)?.translation ?? pending[e.source]! }));

    const files = [...new Set(targets.map((t) => t.file))];
    for (const file of files) {
      await patchGameFile(det.engine, det.root, file, targets.filter((t) => t.file === file));
    }
    const map1 = JSON.parse(await fsp.readFile(path.join(dir, 'www/data/Map001.json'), 'utf8'));
    assert.equal(
      getByPointer(map1, '/events/2/pages/0/list/1/parameters/0'),
      '老钟的钟声越过水面，回荡了 \\V[1] 下。',
    );
    assert.equal(
      getByPointer(map1, '/events/2/pages/0/list/2/parameters/0'),
      '\\C[3]东侧窗户\\C[0]里，一盏灯笼忽明忽暗。',
    );
    assert.equal(getByPointer(map1, '/events/1/pages/0/list/4/parameters/0/0'), '住一晚。');
    assert.equal(map1.events['1'].pages[0].list[4].parameters[1], 2, '选项其它参数保持不变');
    const troops = JSON.parse(await fsp.readFile(path.join(dir, 'www/data/Troops.json'), 'utf8'));
    assert.equal(getByPointer(troops, '/1/pages/0/list/2/parameters/0'), '\\C[5]雾灵\\C[0]发出像雨点敲打铁皮屋顶般的低鸣。');
    const common = JSON.parse(await fsp.readFile(path.join(dir, 'www/data/CommonEvents.json'), 'utf8'));
    assert.equal(getByPointer(common, '/1/list/2/parameters/0'), '\\C[2]玛伦\\C[0]叠起椅子，哼起一支古老的水手小调。');
    const system = JSON.parse(await fsp.readFile(path.join(dir, 'www/data/System.json'), 'utf8'));
    assert.equal(system.gameTitle, 'Mist Harbor Inn', '未选中的字段保持不变');
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('Unity 回写：CSV 写入目标语言列，JSON / TXT 原位替换', async () => {
  const dir = await tempCopy('neon-drift');
  try {
    const det = await detectGame(dir);
    const scan = await scanGame(det.root, det.engine, { projectId: 'p', languageFrom: 'en', languageTo: 'zh-CN' });
    const { entries } = finalizeDrafts(scan.drafts, 'p');
    const seeds = buildSeedMap('neon-drift');
    const pending = DEMO_PENDING['neon-drift'];
    const translate = (e: (typeof entries)[number]) => ({
      ...e,
      translation: seeds.get(e.source)?.translation ?? pending[e.source] ?? e.source,
    });
    const all = entries.filter((e) => e.file.endsWith('strings.csv')).map(translate);
    await patchGameFile(det.engine, det.root, 'StreamingAssets/Localization/strings.csv', all);
    const csvText = await fsp.readFile(path.join(dir, 'StreamingAssets/Localization/strings.csv'), 'utf8');
    const rows = parseCsv(csvText);
    assert.equal(rows[0].join(','), 'key,en,zh-CN');
    assert.equal(rows[1][1], 'Start Engine', '原文列不应被改写');
    assert.equal(rows[1][2], '启动引擎');
    assert.equal(rows.find((r) => r[0] === 'hud.lap')![1], 'Lap {0}/{1}');
    assert.equal(rows.find((r) => r[0] === 'hud.lap')![2], '第 {0}/{1} 圈');
    assert.equal(rows.find((r) => r[0] === 'dialog.tutorial_01')![2], '使用 [W][A][S][D] 控制方向，按住 [Shift] 漂移。');

    const jsonEntries = entries.filter((e) => e.file.endsWith('battle_text.json')).map(translate);
    await patchGameFile(det.engine, det.root, 'StreamingAssets/Localization/battle_text.json', jsonEntries);
    const json = JSON.parse(await fsp.readFile(path.join(dir, 'StreamingAssets/Localization/battle_text.json'), 'utf8'));
    assert.equal(json['battle.intro'], '雷达上发现敌舰。');
    assert.equal(json['battle.time_bonus'], '时间奖励：+{0} 点数');

    const txtEntries = entries.filter((e) => e.file.endsWith('loading_tips.txt')).map(translate);
    await patchGameFile(det.engine, det.root, 'StreamingAssets/Localization/loading_tips.txt', txtEntries);
    const txt = await fsp.readFile(path.join(dir, 'StreamingAssets/Localization/loading_tips.txt'), 'utf8');
    assert.ok(txt.startsWith('提示：入弯前先松开油门'));
    assert.equal(txt.split('\n').filter(Boolean).length, 4);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('Unity CSV 无目标语言列时原地覆盖原文列', async () => {
  const dir = await tempCopy('neon-drift');
  try {
    // 删掉 zh-CN 列，只保留 key,en
    const file = path.join(dir, 'StreamingAssets/Localization/strings.csv');
    const rows = parseCsv(await fsp.readFile(file, 'utf8')).map((r) => r.slice(0, 2));
    await fsp.writeFile(file, rows.map((r) => r.join(',')).join('\n') + '\n', 'utf8');
    const det = await detectGame(dir);
    const scan = await scanGame(det.root, det.engine, { projectId: 'p', languageFrom: 'en', languageTo: 'zh-CN' });
    const { entries } = finalizeDrafts(scan.drafts, 'p');
    const csv = entries.filter((e) => e.file.endsWith('strings.csv'));
    assert.equal((csv[0].locator as any).writeCol, 1);
    await patchGameFile(det.engine, det.root, 'StreamingAssets/Localization/strings.csv', [{ ...csv[0], translation: '启动引擎' }]);
    const out = parseCsv(await fsp.readFile(file, 'utf8'));
    assert.equal(out[1][1], '启动引擎');
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('XUnity 译文文件解析、转义与合并', () => {
  assert.equal(unescapeXunity('第一行\\n第二行\\\\路径'), '第一行\n第二行\\路径');
  assert.equal(escapeXunity('第一行\n第二行\\路径'), '第一行\\n第二行\\\\路径');
  const parsed = parseXunityLine('Hello\\nworld=你好\\n世界');
  assert.deepEqual(parsed, { source: 'Hello\nworld', translation: '你好\n世界' });
  assert.equal(parseXunityLine('// comment=ignored'), null);
  assert.equal(parseXunityLine('no equals sign'), null);
  const existing = 'Alpha=阿尔法\nBeta=贝塔\n';
  const merged = mergeXunityTranslations(existing, new Map([['Beta', '贝塔改'], ['Gamma', '伽马']]));
  assert.equal(merged, 'Alpha=阿尔法\nBeta=贝塔改\nGamma=伽马\n');
  assert.equal(mergeXunityTranslations('', new Map([['A=B', '甲=乙']])), 'A=B=甲=乙\n');
});
