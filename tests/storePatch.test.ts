import test from 'node:test';
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AppStore } from '../src/main/store';
import { runTranslation } from '../src/core/translate/service';
import { validateTranslation } from '../src/shared/validate';
import { DEFAULT_SETTINGS, type Settings, type StringEntry } from '../src/shared/types';

const ROOT = process.cwd();
const EXAMPLES = path.join(ROOT, 'examples');

function fakeSecret() {
  return {
    encrypt(plain: string) {
      return plain ? `enc:${Buffer.from(`youyi:${plain}`, 'utf8').toString('base64')}` : '';
    },
    decrypt(stored: string) {
      if (!stored) return '';
      if (stored.startsWith('enc:')) {
        const v = Buffer.from(stored.slice(4), 'base64').toString('utf8');
        return v.startsWith('youyi:') ? v.slice(6) : '';
      }
      return stored;
    },
  };
}

async function makeStore() {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'yuyi-store-'));
  return { dir, store: new AppStore({ dataDir: dir, examplesDir: EXAMPLES, version: '1.0.0-test', secret: fakeSecret() }) };
}

async function translateAll(store: AppStore, projectId: string) {
  const project = store.getProjectById(projectId)!;
  const entries = store.getEntries(projectId).filter((e) => e.status === 'untranslated' && e.origin !== 'live' && !e.applied);
  const updated: StringEntry[] = [];
  const logs: string[] = [];
  const result = await runTranslation({
    project,
    entries,
    settings: store.getSettings(),
    glossary: store.getGlossary(),
    onLog: (level, msg) => logs.push(`${level}:${msg}`),
    onUpdates: async (u) => {
      updated.push(...u);
      await store.applyTranslationUpdates(projectId, u);
    },
  });
  return { result, updated, logs, count: entries.length };
}

test('完整流程：三个示例工程导入 → 演示翻译 → 校验 → 写入 → 还原', async () => {
  const { dir, store } = await makeStore();
  try {
    await store.init();
    const imported = await store.importDemos();
    assert.deepEqual(imported.projects.map((p) => p.id), ['demo-starlight', 'demo-mist-harbor', 'demo-neon-drift']);
    assert.equal(imported.activeProjectId, 'demo-starlight');

    const expectedUntranslated: Record<string, number> = {
      'demo-starlight': 24,
      'demo-mist-harbor': 45,
      'demo-neon-drift': 16,
    };
    const expectedEntries: Record<string, number> = {
      'demo-starlight': 40,
      'demo-mist-harbor': 94,
      'demo-neon-drift': 28,
    };

    for (const projectId of ['demo-starlight', 'demo-mist-harbor', 'demo-neon-drift']) {
      const project = store.getProjectById(projectId)!;
      const entries = await store.activateProject(projectId);
      assert.equal(entries.length, expectedEntries[projectId], `${projectId} 条目数`);
      assert.equal(entries.filter((e) => e.status === 'untranslated').length, expectedUntranslated[projectId], `${projectId} 初始未译数`);

      const { result, count, logs } = await translateAll(store, projectId);
      assert.equal(result.total, count);
      assert.equal(result.done, count, `${projectId} 应全部翻译成功；日志：${logs.filter((l) => l.startsWith('warn') || l.startsWith('error')).join(' | ')}`);
      assert.equal(result.failed, 0);
      assert.equal(settingsEngine(store), 'demo');

      // 所有译文都应通过引擎级校验（受保护片段完整）
      const all = store.getEntries(projectId);
      const invalid = all
        .filter((e) => e.status !== 'untranslated' && e.status !== 'ignored')
        .flatMap((e) => validateTranslation(e.source, e.translation, project.engine).map((m) => `${e.source} => ${e.translation}: ${m.message}`));
      assert.deepEqual(invalid, [], `${projectId} 存在校验失败译文`);

      const plan = await store.getPatchPlan(projectId);
      assert.equal(plan.readyCount, all.length, `${projectId} 待写入数应等于全部条目`);
      assert.equal(plan.errors.length, 0, `${projectId} 不应有校验错误`);
      assert.equal(plan.readyGroups.length >= 1, true);

      // 记录写入前的游戏文件字节
      const originals = new Map<string, Buffer>();
      for (const group of plan.readyGroups) {
        originals.set(group.file, await fsp.readFile(path.join(project.path, group.file)));
      }

      const applied = await store.applyPatch(projectId);
      assert.equal(applied.ok, true);
      assert.equal(applied.appliedEntries, plan.readyCount, `${projectId} 写入条目数`);
      assert.equal(applied.files, plan.readyGroups.length, `${projectId} 写入文件数`);
      assert.ok(applied.backup && applied.backup.files.length === applied.files);

      // 写入后文件确实变化
      for (const group of plan.readyGroups) {
        const after = await fsp.readFile(path.join(project.path, group.file));
        assert.ok(!after.equals(originals.get(group.file)!), `${projectId} 文件 ${group.file} 应发生变化`);
      }
      const afterPlan = await store.getPatchPlan(projectId);
      assert.equal(afterPlan.readyCount, 0, `${projectId} 写入后不应再有待写入条目`);
      assert.equal(afterPlan.appliedCount, all.length);

      // 已写入条目禁止直接改译文
      await assert.rejects(
        () => store.updateEntry(projectId, all[0].id, { translation: '被禁止的修改' }),
        /已写入游戏文件/,
      );
      // 存在补丁时禁止重新扫描
      await assert.rejects(() => store.rescanProject(projectId), /还原全部补丁/);
      // 再次写入没有可写条目
      await assert.rejects(() => store.applyPatch(projectId), /没有可写入/);

      // 还原
      const restored = await store.restoreBackups(projectId);
      assert.equal(restored.restored, 1);
      for (const group of plan.readyGroups) {
        const after = await fsp.readFile(path.join(project.path, group.file));
        assert.ok(after.equals(originals.get(group.file)!), `${projectId} 文件 ${group.file} 应完整还原为原始字节`);
      }
      const afterRestore = store.getEntries(projectId);
      assert.ok(afterRestore.every((e) => !e.applied));
      assert.equal(afterRestore.filter((e) => e.translation.trim()).length, all.length, '还原后译文应保留');
      const planAfterRestore = await store.getPatchPlan(projectId);
      assert.equal(planAfterRestore.readyCount, all.length);
      assert.equal(planAfterRestore.backups.length, 0);

      // 还原后可以重新扫描，且按原文继承已有译文
      const rescan = await store.rescanProject(projectId);
      assert.equal(rescan.entries.filter((e) => e.translation.trim()).length, all.length, '重新扫描应继承译文');
    }
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

function settingsEngine(store: AppStore): string {
  return store.getSettings().engine;
}

test('校验阻止：缺少受保护片段时默认禁止写入，显式忽略后可写入', async () => {
  const { dir, store } = await makeStore();
  try {
    await store.init();
    await store.importDemos('neon-drift');
    const id = 'demo-neon-drift';
    const entries = store.getEntries(id);
    const lap = entries.find((e) => e.source === 'Lap {0}/{1}')!;
    // 人为破坏占位符
    await store.updateEntry(id, lap.id, { translation: '第 0/1 圈' });
    const plan = await store.getPatchPlan(id);
    assert.ok(plan.errors.some((e) => e.entryId === lap.id && e.code === 'missing_tokens'));
    await assert.rejects(() => store.applyPatch(id, false), /未通过校验/);
    assert.equal(store.getEntries(id).some((e) => e.applied), false, '被阻止时不应写入任何内容');
    // 确认文件未被修改
    const planNow = await store.getPatchPlan(id);
    assert.ok(planNow.readyCount > 0);
    // 显式忽略校验
    const applied = await store.applyPatch(id, true);
    assert.equal(applied.ok, true);
    assert.ok(applied.backup?.note?.includes('忽略校验'));
    assert.equal(store.getEntries(id).find((e) => e.id === lap.id)!.applied, true);
    await store.restoreBackups(id);
    assert.equal(store.getEntries(id).find((e) => e.id === lap.id)!.applied, false);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('文件在扫描后被外部修改时写入中止；写入后文件被改动则还原中止', async () => {
  const { dir, store } = await makeStore();
  try {
    await store.init();
    await store.importDemos('starlight');
    const id = 'demo-starlight';
    const project = store.getProjectById(id)!;
    const scriptPath = path.join(project.path, 'game', 'script.rpy');

    // 情形一：扫描后改动文件，写入应被拒绝
    const original = await fsp.readFile(scriptPath, 'utf8');
    await fsp.writeFile(scriptPath, original + '\n# external edit\n', 'utf8');
    await assert.rejects(() => store.applyPatch(id), /在扫描后已被修改/);
    // 恢复原状并重新同步基线（还原文件并重新扫描继承译文）
    await fsp.writeFile(scriptPath, original, 'utf8');
    // 这里 store 中仍是旧基线，正好等于恢复后的原始文件，继续流程
    await translateAll(store, id);
    const applied = await store.applyPatch(id);
    assert.equal(applied.ok, true);

    // 情形二：写入后用户又手动改了文件，还原应整体中止，且不覆盖用户改动
    const patched = await fsp.readFile(scriptPath, 'utf8');
    await fsp.writeFile(scriptPath, patched + '\n# my own mod\n', 'utf8');
    await assert.rejects(() => store.restoreBackups(id), /又被修改过/);
    assert.ok((await fsp.readFile(scriptPath, 'utf8')).includes('# my own mod'));
    // 备份记录仍在，未被误删
    assert.equal(store.getEntries(id).filter((e) => e.applied).length > 0, true);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('术语库 CRUD、CSV 导入与设置加密持久化', async () => {
  const { dir, store } = await makeStore();
  try {
    await store.init();
    const a = await store.addGlossary({ source: 'Sera', target: '瑟拉', note: '女主' });
    assert.equal(a.source, 'Sera');
    await assert.rejects(() => store.addGlossary({ source: 'sera', target: '另一译名' }), /已存在/);
    const b = await store.updateGlossary(a.id, { target: '瑟拉·星灯' });
    assert.equal(b.target, '瑟拉·星灯');
    const csvFile = path.join(dir, 'terms.csv');
    await fsp.writeFile(
      csvFile,
      'source,target,note,caseSensitive\nSera,瑟拉,女主,false\nLantern,灯笼,道具,false\nHP,生命值,属性,true\n',
      'utf8',
    );
    const imported = await store.importGlossaryCsv(csvFile);
    assert.equal(imported.updated, 1);
    assert.equal(imported.added, 2);
    assert.equal(store.getGlossary().length, 3);
    await store.deleteGlossary(b.id);
    assert.equal(store.getGlossary().length, 2);

    const next: Settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    next.engine = 'openai';
    next.engines.openai = { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-super-secret-key', model: 'deepseek-chat', batchSize: 12 };
    next.engines.deepl = { apiKey: 'deepl-secret:fx' };
    next.engines.baidu = { appId: '20240001', secretKey: 'baidu-secret-key' };
    next.renpySdkPath = 'C:/RenPySDK';
    const saved = await store.saveSettings(next);
    assert.equal(saved.engines.openai.apiKey, 'sk-super-secret-key');
    assert.equal(saved.engines.baidu.appId, '20240001');
    assert.equal(saved.engines.baidu.secretKey, 'baidu-secret-key');

    const rawState = await fsp.readFile(path.join(dir, 'state.json'), 'utf8');
    assert.ok(!rawState.includes('sk-super-secret-key'), '状态文件不应明文保存 API Key');
    assert.ok(!rawState.includes('deepl-secret:fx'));
    assert.ok(!rawState.includes('baidu-secret-key'), '状态文件不应明文保存百度翻译密钥');
    assert.ok(rawState.includes('enc:'));

    // 新实例重新加载并解密
    const store2 = new AppStore({ dataDir: dir, examplesDir: EXAMPLES, version: '1.0.0-test', secret: fakeSecret() });
    await store2.init();
    const reloaded = store2.getSettings();
    assert.equal(reloaded.engine, 'openai');
    assert.equal(reloaded.engines.openai.apiKey, 'sk-super-secret-key');
    assert.equal(reloaded.engines.openai.model, 'deepseek-chat');
    assert.equal(reloaded.engines.openai.batchSize, 12);
    assert.equal(reloaded.engines.deepl.apiKey, 'deepl-secret:fx');
    assert.equal(reloaded.engines.baidu.appId, '20240001');
    assert.equal(reloaded.engines.baidu.secretKey, 'baidu-secret-key');
    assert.equal(reloaded.renpySdkPath, 'C:/RenPySDK');
    assert.equal(store2.getGlossary().length, 2);

    // 新增引擎可通过白名单保存并保持配置
    const savedBaidu = await store2.saveSettings({ ...reloaded, engine: 'baidu' });
    assert.equal(savedBaidu.engine, 'baidu');
    assert.equal(savedBaidu.engines.baidu.secretKey, 'baidu-secret-key');
    const savedOffline = await store2.saveSettings({ ...reloaded, engine: 'offline' });
    assert.equal(savedOffline.engine, 'offline');
    assert.equal(savedOffline.engines.baidu.secretKey, 'baidu-secret-key');
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('手动编辑译文、审校、忽略、清空与批量操作', async () => {
  const { dir, store } = await makeStore();
  try {
    await store.init();
    await store.importDemos('starlight');
    const id = 'demo-starlight';
    const entries = store.getEntries(id);
    const untranslated = entries.find((e) => e.status === 'untranslated')!;
    const translated = await store.updateEntry(id, untranslated.id, { translation: '手动译文' });
    assert.equal(translated.status, 'translated');
    const reviewed = await store.updateEntry(id, untranslated.id, { status: 'reviewed' });
    assert.equal(reviewed.status, 'reviewed');
    // 显式设为未翻译会清空译文
    const cleared = await store.updateEntry(id, untranslated.id, { status: 'untranslated' });
    assert.equal(cleared.translation, '');
    assert.equal(cleared.status, 'untranslated');
    // 未填译文不能标记已审校
    await assert.rejects(() => store.updateEntry(id, untranslated.id, { status: 'reviewed' }), /先填写译文/);
    // 忽略
    const ignored = await store.updateEntry(id, untranslated.id, { status: 'ignored' });
    assert.equal(ignored.status, 'ignored');
    // 批量清空
    const seeded = entries.filter((e) => e.status === 'translated' || e.status === 'reviewed').slice(0, 2);
    const out = await store.bulkUpdateEntries(id, seeded.map((e) => e.id), { clearTranslation: true });
    assert.equal(out.length, 2);
    assert.ok(out.every((e) => e.translation === '' && e.status === 'untranslated'));
    // 忽略条目不会被翻译任务处理
    const { count } = await translateAll(store, id);
    assert.equal(store.getEntries(id).find((e) => e.id === ignored.id)!.status, 'ignored');
    assert.ok(count > 0);
    // 项目名与语言修改
    const updated = await store.updateProject(id, { name: '星灯物语 · 改', languageFrom: 'en', languageTo: 'zh-TW' });
    assert.equal(updated.name, '星灯物语 · 改');
    assert.equal(updated.languageTo, 'zh-TW');
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});
