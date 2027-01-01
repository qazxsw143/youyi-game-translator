// 端到端验收脚本：真实启动 Electron 应用，走完 导入示例 → 编辑译文 → 翻译 → 写回 → 实时桥 → 术语 → 设置 → 还原 全流程并截图。
// 运行：npm run e2e （需先 npm run build）
import { _electron as electron } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const shotsDir = path.join(root, 'screenshots');
const tmpRoot = path.join(os.tmpdir(), `youyi-e2e-${Date.now()}`);
const userData = path.join(tmpRoot, 'user-data');
const dataDir = path.join(tmpRoot, 'data');

const errors = [];
const steps = [];
let shotIndex = 0;

function logStep(name, ok, extra = '') {
  steps.push({ name, ok, extra });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  — ${extra}` : ''}`);
}

async function main() {
  await fs.mkdir(shotsDir, { recursive: true });
  for (const name of await fs.readdir(shotsDir).catch(() => [])) {
    if (name.endsWith('.png')) await fs.rm(path.join(shotsDir, name), { force: true }).catch(() => undefined);
  }
  await fs.mkdir(userData, { recursive: true });
  await fs.mkdir(dataDir, { recursive: true });

  const app = await electron.launch({
    args: ['.'],
    cwd: root,
    env: {
      ...process.env,
      YUYI_USER_DATA: userData,
      YUYI_DATA_DIR: dataDir,
      YUYI_EXAMPLES_DIR: path.join(root, 'examples'),
      ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
    },
    timeout: 60000,
  });

  let page;
  const shot = async (name) => {
    shotIndex += 1;
    const file = path.join(shotsDir, `${String(shotIndex).padStart(2, '0')}-${name}.png`);
    await page.screenshot({ path: file });
    return file;
  };

  try {
    page = await app.firstWindow({ timeout: 60000 });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    await page.waitForSelector('.app-shell', { timeout: 30000 });
    await page.waitForTimeout(500);
    await shot('dashboard-empty');
    logStep('启动应用并进入仪表盘（空工作区）', true);

    // 1. 导入全部示例
    await page.getByRole('button', { name: /一键导入三个示例工程/ }).click();
    await page.waitForSelector('.stat-grid', { timeout: 30000 });
    await page.waitForSelector('.proj-card, .dash-grid', { timeout: 15000 }).catch(() => undefined);
    await page.waitForTimeout(900);
    await shot('dashboard');
    const projName = await page.locator('.tb-workspace b').first().textContent().catch(() => '');
    logStep('导入三个示例工程并加载仪表盘', !!projName, `当前项目 ${projName}`);

    // 2. 项目页
    await page.locator('.nav-item', { hasText: '游戏项目' }).click();
    await page.waitForSelector('.proj-card');
    await page.waitForTimeout(400);
    await shot('projects');
    const projCount = await page.locator('.proj-card').count();
    logStep('游戏项目页', projCount === 3, `项目卡片 ${projCount} 个`);

    // 3. 文本库：筛选 + 手动编辑一条未翻译条目
    await page.locator('.nav-item', { hasText: '文本库' }).click();
    await page.waitForSelector('.entry-row');
    await page.waitForTimeout(400);
    await shot('library');
    const totalText = await page.locator('.pager-info').textContent();
    logStep('文本库列表', /共 \d+ 条/.test(totalText || ''), (totalText || '').trim());

    const untranslatedRow = page.locator('.entry-row').filter({ has: page.locator('.status-untranslated') }).first();
    await untranslatedRow.scrollIntoViewIfNeeded();
    const rowSource = (await untranslatedRow.locator('.entry-source').textContent()) || '';
    const manualText = '（手动校译）这是测试用的译文。';
    const ta = untranslatedRow.locator('textarea');
    await ta.fill(manualText);
    await ta.press('Control+Enter');
    await page.waitForFunction(
      (src) => {
        const rows = [...document.querySelectorAll('.entry-row')];
        const r = rows.find((el) => (el.querySelector('.entry-source')?.textContent || '') === src);
        return !!r && !!r.querySelector('.status-translated') && !!r.querySelector('textarea') && r.querySelector('textarea').value === '（手动校译）这是测试用的译文。';
      },
      rowSource,
      { timeout: 10000 },
    );
    await page.waitForTimeout(300);
    await shot('library-edited');
    logStep('文本库手动编辑并保存译文', true, `原文「${rowSource.slice(0, 32)}…」`);

    // 4. 搜索筛选截图
    await page.locator('.search-box input').first().fill('lantern');
    await page.waitForTimeout(450);
    await shot('library-search');
    const filteredInfo = await page.locator('.pager-info').textContent();
    logStep('文本库搜索筛选', !!filteredInfo && !/共 0 条/.test(filteredInfo), (filteredInfo || '').trim());
    await page.locator('.search-box input').first().fill('');
    await page.waitForTimeout(300);

    // 5. 翻译工作台：使用演示引擎翻译全部未翻译条目
    await page.locator('.nav-item', { hasText: '翻译工作台' }).click();
    await page.waitForSelector('.trans-engine');
    await page.waitForSelector('.pick-row');
    await page.waitForTimeout(400);
    await shot('translate-idle');
    const pickedBefore = await page.locator('.pick-row.is-checked').count();
    await page.getByRole('button', { name: /开始翻译（/ }).click();
    await page.waitForSelector('.job-status.is-done, .job-status.is-error', { timeout: 45000 });
    await page.waitForTimeout(1300);
    await shot('translate-done');
    const jobBadge = (await page.locator('.job-status').first().textContent()) || '';
    const jobFraction = (await page.locator('.job-fraction').first().textContent()) || '';
    logStep('翻译任务完成', /已完成/.test(jobBadge), `默认选中 ${pickedBefore} 条，${jobFraction.replace(/\s+/g, ' ').trim()}，状态「${jobBadge.trim()}」`);

    // 6. 翻译后的文本库
    await page.locator('.nav-item', { hasText: '文本库' }).click();
    await page.waitForSelector('.entry-row');
    await page.waitForTimeout(600);
    await shot('library-translated');
    const remainUntranslated = await page.locator('.filter-tab', { hasText: '未翻译' }).locator('.filter-count').textContent();
    logStep('翻译结果回填文本库', remainUntranslated === '0', `剩余未翻译 ${remainUntranslated} 条`);

    // 7. 补丁中心：预览并写回
    await page.locator('.nav-item', { hasText: '补丁中心' }).click();
    await page.waitForSelector('.tile-grid');
    await page.waitForFunction(
      () => {
        const btns = [...document.querySelectorAll('.page-actions .btn')];
        const b = btns[btns.length - 1];
        return !!b && !b.disabled && /写回游戏/.test(b.textContent || '');
      },
      null,
      { timeout: 15000 },
    );
    await page.waitForTimeout(400);
    await shot('patches');
    const tilesBefore = await page.locator('.tile-value').allTextContents();
    const applyLabel = await page.locator('.page-actions .btn').last().textContent();
    await page.locator('.page-actions .btn').last().click();
    await page.waitForSelector('.modal-card');
    await page.waitForTimeout(350);
    await shot('apply-modal');
    await page.locator('.modal-foot button').last().click();
    await page.waitForSelector('.modal-card', { state: 'detached', timeout: 30000 });
    await page.waitForSelector('.helper-box-success', { timeout: 15000 });
    await page.waitForTimeout(1000);
    await shot('patches-applied');
    const tilesAfter = await page.locator('.tile-value').allTextContents();
    const backupCount = await page.locator('.backup-item').count();
    logStep('写回补丁（自动备份）', backupCount >= 1, `按钮「${(applyLabel || '').trim()}」，备份 ${backupCount} 份，统计 ${tilesBefore.map((s) => s.replace(/\s+/g, '')).join(' / ')} → ${tilesAfter.map((s) => s.replace(/\s+/g, '')).join(' / ')}`);

    // 8. 实时挂钩：Ren'Py 实时桥安装 / 卸载
    await page.locator('.nav-item', { hasText: '实时挂钩' }).click();
    await page.waitForSelector('.live-hero');
    await page.waitForTimeout(500);
    await shot('live');
    const liveModeTitle = await page.locator('.live-state-title').first().textContent();
    await page.getByRole('button', { name: '安装实时桥' }).click();
    await page.waitForFunction(
      () => {
        const badges = [...document.querySelectorAll('.switch-row .status-badge')];
        return badges.some((b) => (b.textContent || '').includes('已就绪'));
      },
      null,
      { timeout: 15000 },
    );
    await page.waitForTimeout(500);
    await shot('live-renpy-installed');
    const installMsg = await page.locator('.live-grid .helper-box').first().textContent();
    await page.getByRole('button', { name: '卸载实时桥' }).click();
    await page.waitForFunction(
      () => [...document.querySelectorAll('.switch-row .status-badge')].some((b) => (b.textContent || '').includes('待安装')),
      null,
      { timeout: 15000 },
    );
    await page.waitForTimeout(400);
    logStep('Ren\u2019Py 实时桥安装与卸载', true, `${(liveModeTitle || '').trim()}｜${(installMsg || '').replace(/\s+/g, ' ').trim().slice(0, 64)}`);

    // 9. 术语库
    await page.locator('.nav-item', { hasText: '术语库' }).click();
    await page.waitForSelector('.gloss-composer');
    await page.waitForTimeout(350);
    await page.getByPlaceholder('例如 Silver Lantern').fill('Silver Lantern');
    await page.getByPlaceholder('例如 银灯旅店').fill('银灯旅店');
    await page.getByPlaceholder('例如：主角名，男性，全篇统一').fill('E2E 测试术语：地点名，全篇统一');
    await page.getByRole('button', { name: /添加术语/ }).click();
    await page.waitForSelector('.gloss-table td.col-src', { timeout: 10000 });
    await page.waitForTimeout(450);
    await shot('glossary');
    const glossText = await page.locator('.gloss-table tbody tr').first().textContent();
    logStep('术语库添加术语', /Silver Lantern/.test(glossText || '') && /银灯旅店/.test(glossText || ''), (glossText || '').replace(/\s+/g, ' ').trim().slice(0, 80));

    // 10. 设置 + 测试连接
    await page.locator('.nav-item', { hasText: '设置' }).click();
    await page.waitForSelector('.settings-wrap');
    await page.waitForTimeout(450);
    await shot('settings');
    await page.getByRole('button', { name: /测试连接/ }).click();
    await page.waitForSelector('.test-ok, .test-fail', { timeout: 20000 });
    await page.waitForTimeout(300);
    await shot('settings-test');
    const testText = (await page.locator('.test-result').textContent()) || '';
    logStep('设置页测试翻译引擎连接', /连接成功/.test(testText), testText.replace(/\s+/g, ' ').trim().slice(0, 110));

    // 11. 回到仪表盘（写回后的状态）
    await page.locator('.nav-item', { hasText: '仪表盘' }).click();
    await page.waitForSelector('.stat-grid');
    await page.waitForTimeout(900);
    await shot('dashboard-final');
    logStep('写回后的仪表盘', true);

    // 12. 还原全部补丁
    await page.locator('.nav-item', { hasText: '补丁中心' }).click();
    await page.waitForSelector('.tile-grid');
    await page.waitForSelector('.btn-danger-ghost:has-text("还原全部")', { timeout: 15000 });
    await page.waitForTimeout(350);
    await page.locator('.btn-danger-ghost:has-text("还原全部")').click();
    await page.waitForSelector('.modal-card');
    await page.waitForTimeout(300);
    await shot('restore-modal');
    await page.locator('.modal-foot button').last().click();
    await page.waitForSelector('.modal-card', { state: 'detached', timeout: 30000 });
    await page.waitForFunction(
      () => {
        const tiles = [...document.querySelectorAll('.tile')];
        const applied = tiles.find((t) => (t.querySelector('.tile-label')?.textContent || '').includes('已写回游戏'));
        const val = applied?.querySelector('.tile-value')?.textContent || '';
        return /^\s*0\s*/.test(val);
      },
      null,
      { timeout: 15000 },
    );
    await page.waitForTimeout(1000);
    await shot('restored');
    const afterRestore = await page.locator('.tile-value').allTextContents();
    logStep('还原全部备份', true, `统计 ${afterRestore.map((s) => s.replace(/\s+/g, '')).join(' / ')}`);

    // 13. 切换其它示例项目：RPG Maker MV 与 Unity 的仪表盘 / 实时挂钩
    const switchTo = async (name, shotBase, expectLive) => {
      await page.locator('.side-project-btn').click();
      await page.waitForSelector('.side-project-menu');
      await page.locator('.side-project-menu .side-project-item', { hasText: name }).first().click();
      await page.waitForFunction((n) => (document.querySelector('.tb-workspace b')?.textContent || '') === n, name, { timeout: 15000 });
      await page.locator('.nav-item', { hasText: '仪表盘' }).click();
      await page.waitForSelector('.stat-grid');
      await page.waitForTimeout(900);
      await shot(shotBase);
      const stats = (await page.locator('.stat-value').allTextContents()).map((s) => s.replace(/\s+/g, '')).join(' / ');
      await page.locator('.nav-item', { hasText: '实时挂钩' }).click();
      await page.waitForSelector('.live-hero');
      await page.waitForTimeout(700);
      await shot(`${shotBase}-live`);
      const detail = (await page.locator('.live-hero .live-state-detail').first().textContent()) || '';
      logStep(`切换到「${name}」并查看实时挂钩`, detail.includes(expectLive), `${detail.trim().slice(0, 48)}｜仪表盘 ${stats}`);
    };
    await switchTo('雾港旅店', 'mist-harbor', 'RPG Maker MV / MZ');
    await switchTo('霓虹漂移', 'neon-drift', 'Unity');

    // 14. 项目页最终态
    await page.locator('.nav-item', { hasText: '游戏项目' }).click();
    await page.waitForSelector('.proj-card');
    await page.waitForTimeout(450);
    await shot('projects-final');
  } catch (err) {
    errors.push(`e2e: ${err?.stack || err}`);
    try {
      if (page) await shot('failure');
    } catch {
      // ignore
    }
    logStep('E2E 流程异常', false, err?.message?.slice(0, 200));
  } finally {
    await app.close().catch(() => undefined);
  }

  console.log('\n===== E2E 汇总 =====');
  const failed = steps.filter((s) => !s.ok).length;
  console.log(`步骤：${steps.length - failed}/${steps.length} 通过，截图 ${shotIndex} 张（screenshots/）`);
  if (errors.length > 0) {
    console.log('捕获到的错误：');
    for (const e of errors) console.log(' - ' + e);
  } else {
    console.log('未捕获到渲染进程错误日志。');
  }
  await fs.writeFile(path.join(shotsDir, 'e2e-report.json'), JSON.stringify({ steps, errors, at: new Date().toISOString() }, null, 2), 'utf8');
  process.exit(failed > 0 || errors.length > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
