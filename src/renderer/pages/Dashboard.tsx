import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookOpenCheck,
  CircleAlert,
  CircleCheck,
  Clock3,
  Cpu,
  FileText,
  FolderOpen,
  Gauge,
  Languages,
  LibraryBig,
  PackageCheck,
  Play,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type { EngineId, PatchPlanData, TranslationEngineId } from '../../shared/types';
import { SOURCE_LANG_LABELS, TARGET_LANG_LABELS } from '../../shared/types';
import { DEMO_PROJECTS } from '../../core/demo';
import { useApp } from '../context';
import {
  ENGINE_META,
  TRANS_ENGINE_META,
  activeEntries,
  computeStats,
  coverageOf,
  cx,
  engineReadiness,
  greeting,
  relativeTime,
  todayLabel,
} from '../lib';
import { EmptyState, PageHeader } from '../components/shell';
import { EngineBadge, EngineIcon, SegmentedProgress, TransEngineBadge } from '../components/ui';

const DEMO_BLURBS: Record<string, string> = {
  starlight: '雨夜旅馆的温柔相遇。包含角色对话、选项分支与角色定义，约 40 条文本。',
  'mist-harbor': '雾港边的小旅店。包含事件对话、数据库物品、技能与系统文本，约 94 条文本。',
  'neon-drift': '赛博都市的竞速物语。包含 CSV 本地化表、JSON 战斗文本与提示文本，约 28 条文本。',
};

export default function DashboardPage() {
  const app = useApp();
  const { project, entries, settings, projects, job, liveStatus, planVersion } = app;
  const [plan, setPlan] = useState<PatchPlanData | null>(null);

  useEffect(() => {
    if (!project) {
      setPlan(null);
      return;
    }
    let alive = true;
    window.yuyi
      .getPatchPlan(project.id)
      .then((p) => {
        if (alive) setPlan(p);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [project?.id, planVersion]);

  const stats = useMemo(() => computeStats(entries), [entries]);
  const coverage = coverageOf(stats);
  const active = useMemo(() => activeEntries(entries), [entries]);
  const pendingIds = useMemo(
    () => entries.filter((e) => e.origin !== 'live' && !e.applied && e.status === 'untranslated').map((e) => e.id),
    [entries],
  );
  const engineMeta = project ? ENGINE_META[project.engine] : null;
  const liveAuto = project ? project.engine === 'renpy' || project.engine === 'rpgmaker-mv' || project.engine === 'rpgmaker-mz' || project.engine === 'unity' : false;

  const demoImported = (id: string) => projects.some((p) => p.id === id);
  const importingAll = projects.length === 0;

  const handleImportAll = async () => {
    await app.importDemos();
    app.goto('dashboard');
  };

  if (!project) {
    return (
      <div className="page">
        <PageHeader eyebrow="仪表盘" title="游戏翻译工作台" subtitle="把游戏里的文字完整提取出来，用你信任的翻译引擎译成中文，再安全地写回游戏文件。" />
        <div className="dash-welcome">
          <h2>把喜欢的游戏，完整地译成中文。</h2>
          <p>
            游译面向 RPG 视觉小说与 Unity 游戏：自动识别引擎与文本形态，批量提取对话、选项、数据库与界面文本；多引擎翻译并校验占位符；写入前自动备份，支持一键还原；还提供实时挂钩，在游戏运行时核对译文、收集漏翻文本。
          </p>
          <div className="welcome-actions">
            <button className="btn btn-primary btn-lg" onClick={() => app.requestCreateProject()}>
              <FolderOpen size={17} />
              选择游戏并创建项目
            </button>
            <button className="btn btn-ghost btn-lg" onClick={() => void handleImportAll()}>
              <Wand2 size={16} />
              一键导入三个示例工程
            </button>
          </div>
          <div className="onboard-steps">
            <div className="onboard-step">
              <div className="onboard-num">01</div>
              <h4>识别引擎 · 提取文本</h4>
              <p>自动识别 Ren'Py、RPG Maker MV / MZ 与 Unity 文本资源，只读扫描，不改动原文件。</p>
            </div>
            <div className="onboard-step">
              <div className="onboard-num">02</div>
              <h4>多引擎翻译 · 逐条审校</h4>
              <p>大模型 API、DeepL、Google、LibreTranslate 或离线演示引擎；术语表锁定专名，校验受保护片段。</p>
            </div>
            <div className="onboard-step">
              <div className="onboard-num">03</div>
              <h4>备份写回 · 实时核对</h4>
              <p>写回前完整备份，失败自动回滚，可随时还原；实时挂钩在运行时校验译文并收集漏翻文本。</p>
            </div>
          </div>
        </div>

        <div className="card card-pad">
          <div className="card-head">
            <div className="card-head-left">
              <div className="card-icon card-icon-teal">
                <Sparkles size={16} />
              </div>
              <div>
                <div className="card-title">示例工程 · 立即体验完整流程</div>
                <div className="card-desc">示例会复制到本地数据目录，可放心翻译、写回、还原或移除，不影响任何真实游戏。</div>
              </div>
            </div>
          </div>
          <div className="demo-grid">
            {DEMO_PROJECTS.map((m) => {
              const imported = demoImported(m.projectId);
              return (
                <div key={m.kind} className="demo-card" style={{ ['--demo-glow' as string]: `${m.accent}33` }}>
                  <EngineIcon engine={m.kind === 'starlight' ? 'renpy' : m.kind === 'mist-harbor' ? 'rpgmaker-mv' : 'unity'} size="md" />
                  <h4>{m.title}</h4>
                  <div className="demo-sub">{m.subtitle}</div>
                  <p>{DEMO_BLURBS[m.kind]}</p>
                  <button
                    className={cx('btn btn-sm', imported ? 'btn-ghost' : 'btn-primary')}
                    disabled={imported}
                    onClick={() => void app.importDemos(m.kind).then(() => app.goto('dashboard'))}
                  >
                    {imported ? (
                      <>
                        <CircleCheck size={14} />
                        已导入
                      </>
                    ) : (
                      <>
                        <Play size={13} />
                        导入并体验
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  const reviewed = stats.reviewed;
  const translated = stats.translated;
  const untranslated = Math.max(0, entries.length - stats.ignored - reviewed - translated);
  const validTotal = Math.max(0, entries.length - stats.ignored);
  const errorCount = plan?.errors.length ?? 0;
  const warningCount = plan?.warnings.length ?? 0;
  const engineId: TranslationEngineId = settings.engine;
  const transMeta = TRANS_ENGINE_META[engineId];
  const readiness = engineReadiness(engineId, settings);
  const liveState = liveStatus && liveStatus.projectId === project.id ? liveStatus : null;
  const lastBackup = plan?.backups?.[0];
  const jobActive = job && job.projectId === project.id ? job : null;

  const pipelineState = (tone: 'ok' | 'warn' | 'err' | 'idle') =>
    tone === 'ok' ? 'pipe-state-ok' : tone === 'warn' ? 'pipe-state-warn' : tone === 'err' ? 'pipe-state-err' : '';

  return (
    <div className="page">
      <PageHeader
        eyebrow="仪表盘"
        title={`${greeting()}，欢迎回到游译`}
        subtitle={`${todayLabel()} · 当前项目「${project.name}」`}
        actions={
          <>
            <button className="btn btn-ghost" onClick={() => void app.rescan()} title="重新扫描游戏目录（写回补丁后需先还原）">
              <RefreshCw size={15} />
              重新扫描
            </button>
            <button className="btn btn-primary" onClick={() => app.goto('translate')}>
              <Languages size={15} />
              翻译工作台
            </button>
          </>
        }
      />

      <div className="stat-grid">
        <div className="stat-card" style={{ ['--stat-accent' as string]: '#5ad8c4', ['--stat-glow' as string]: 'rgba(90,216,196,.18)' }}>
          <div className="stat-head">
            <span>翻译覆盖率</span>
            <Gauge size={17} />
          </div>
          <div className="stat-value">
            {Math.round(coverage * 100)}
            <small>%</small>
          </div>
          <div className="stat-sub">
            已翻译与已审校 <b>{translated + reviewed}</b> / {validTotal} 条有效文本
          </div>
        </div>
        <div className="stat-card" style={{ ['--stat-accent' as string]: '#f6b45c' }}>
          <div className="stat-head">
            <span>文本条目</span>
            <LibraryBig size={17} />
          </div>
          <div className="stat-value">{stats.entries}</div>
          <div className="stat-sub">
            <b>{stats.files}</b> 个文件{stats.ignored > 0 ? ` · 已忽略 ${stats.ignored} 条` : ''}
          </div>
        </div>
        <div className="stat-card" style={{ ['--stat-accent' as string]: '#5fd69a', ['--stat-glow' as string]: 'rgba(95,214,154,.15)' }}>
          <div className="stat-head">
            <span>已写回游戏</span>
            <PackageCheck size={17} />
          </div>
          <div className="stat-value">{stats.applied}</div>
          <div className="stat-sub">{stats.applied > 0 ? `共 ${plan?.backups.length ?? 0} 份备份，可随时还原` : '尚未写回，原文件保持不变'}</div>
        </div>
        <div className="stat-card" style={{ ['--stat-accent' as string]: '#ff8492', ['--stat-glow' as string]: 'rgba(255,132,146,.16)' }}>
          <div className="stat-head">
            <span>待翻译</span>
            <Languages size={17} />
          </div>
          <div className="stat-value">{untranslated}</div>
          <div className="stat-sub">
            已翻译 {translated} 条 · 已审校 {reviewed} 条
          </div>
        </div>
      </div>

      <div className="dash-grid">
        <div className="stack">
          <div className="card card-pad">
            <div className="card-head">
              <div className="card-head-left">
                <div className="card-icon card-icon-teal">
                  <Gauge size={17} />
                </div>
                <div>
                  <div className="card-title">翻译进度</div>
                  <div className="card-desc">覆盖率 =（已翻译 + 已审校）/（总条目 − 已忽略）</div>
                </div>
              </div>
              <span className="card-hint">{untranslated === 0 ? '所有有效条目均已处理' : `还有 ${untranslated} 条等待翻译`}</span>
            </div>
            <div className="coverage-row">
              <div>
                <div className="coverage-big">{Math.round(coverage * 100)}%</div>
                <div className="coverage-caption">
                  {translated + reviewed} / {validTotal} 条已具备译文{stats.applied > 0 ? `，其中 ${stats.applied} 条已写回` : ''}
                </div>
              </div>
              <div style={{ textAlign: 'right', fontSize: 12.5, color: 'var(--text-3)', lineHeight: 1.6 }}>
                当前引擎
                <div style={{ marginTop: 4 }}>
                  <TransEngineBadge engine={engineId} />
                </div>
              </div>
            </div>
            <SegmentedProgress stats={{ reviewed, translated, untranslated, ignored: stats.ignored, entries: entries.length }} />
            <div className="legend">
              <div className="legend-item">
                <span className="legend-dot" style={{ background: 'linear-gradient(90deg,#3fc590,#6ee2ac)' }} />
                <div>
                  <div className="legend-num">{reviewed}</div>
                  <div className="legend-label">已审校</div>
                </div>
              </div>
              <div className="legend-item">
                <span className="legend-dot" style={{ background: 'linear-gradient(90deg,#e8963a,#ffc56f)' }} />
                <div>
                  <div className="legend-num">{translated}</div>
                  <div className="legend-label">已翻译</div>
                </div>
              </div>
              <div className="legend-item">
                <span className="legend-dot" style={{ background: 'rgba(140,160,190,.5)' }} />
                <div>
                  <div className="legend-num">{untranslated}</div>
                  <div className="legend-label">未翻译</div>
                </div>
              </div>
              <div className="legend-item">
                <span className="legend-dot" style={{ background: 'rgba(110,128,152,.55)' }} />
                <div>
                  <div className="legend-num">{stats.ignored}</div>
                  <div className="legend-label">已忽略</div>
                </div>
              </div>
            </div>
            <div className="quick-actions">
              <button
                className="btn btn-primary"
                disabled={pendingIds.length === 0 || !!job?.running}
                onClick={() => void app.startTranslate(pendingIds)}
                title={pendingIds.length === 0 ? '没有未翻译的条目' : '使用当前引擎翻译全部未翻译条目'}
              >
                <Sparkles size={15} />
                {job?.running ? '翻译进行中…' : `翻译未完成条目（${pendingIds.length}）`}
              </button>
              <button className="btn btn-ghost" onClick={() => app.gotoLibrary('all')}>
                <BookOpenCheck size={15} />
                打开文本库
              </button>
              <button className="btn btn-ghost" onClick={() => app.goto('patches')}>
                <PackageCheck size={15} />
                前往补丁中心
              </button>
            </div>
          </div>

          <div className="card card-pad">
            <div className="card-head">
              <div className="card-head-left">
                <div className="card-icon">
                  <Activity size={16} />
                </div>
                <div>
                  <div className="card-title">项目流水线</div>
                  <div className="card-desc">从提取到写回的四步流程，随时可以看到卡在哪一步</div>
                </div>
              </div>
            </div>
            <div className="pipeline">
              <div className={cx('pipe-step', entries.length > 0 && 'is-done')}>
                <div className="pipe-num">01</div>
                <div className="pipe-body">
                  <div className="pipe-top">
                    <div className="pipe-title">文本提取</div>
                    <span className={cx('pipe-state', pipelineState(entries.length > 0 ? 'ok' : 'idle'))}>{entries.length > 0 ? '已完成' : '待扫描'}</span>
                  </div>
                  <div className="pipe-desc">
                    {engineMeta?.label} · {project.engineDetail}；共 {stats.files} 个文件、{stats.entries} 条文本。
                  </div>
                </div>
              </div>
              <div className={cx('pipe-step', coverage >= 1 ? 'is-done' : pendingIds.length > 0 ? 'is-active' : '')}>
                <div className="pipe-num">02</div>
                <div className="pipe-body">
                  <div className="pipe-top">
                    <div className="pipe-title">翻译与审校</div>
                    <span className={cx('pipe-state', pipelineState(coverage >= 1 ? 'ok' : coverage > 0 ? 'warn' : 'idle'))}>
                      {coverage >= 1 ? '全部覆盖' : coverage > 0 ? `覆盖 ${Math.round(coverage * 100)}%` : '待开始'}
                    </span>
                  </div>
                  <div className="pipe-desc">
                    {translated + reviewed} 条已有译文（其中 {reviewed} 条已审校），{untranslated} 条未翻译；当前引擎为 {transMeta.name}
                    {!readiness.ready ? '（尚未完成配置）' : ''}。
                  </div>
                </div>
              </div>
              <div className={cx('pipe-step', errorCount > 0 ? 'is-error' : stats.applied > 0 ? 'is-done' : active.length > 0 ? 'is-active' : '')}>
                <div className="pipe-num">03</div>
                <div className="pipe-body">
                  <div className="pipe-top">
                    <div className="pipe-title">校验与写回</div>
                    <span className={cx('pipe-state', pipelineState(errorCount > 0 ? 'err' : stats.applied > 0 ? 'ok' : 'idle'))}>
                      {errorCount > 0 ? `${errorCount} 项错误` : stats.applied > 0 ? `已写回 ${stats.applied} 条` : plan ? `${plan.readyCount} 条可写回` : '读取中'}
                    </span>
                  </div>
                  <div className="pipe-desc">
                    {errorCount > 0
                      ? `有 ${errorCount} 条译文未通过占位符 / 受保护片段校验，写回前需先修正${warningCount > 0 ? `（另有 ${warningCount} 项提醒）` : ''}。`
                      : plan && plan.readyCount > 0
                        ? `按 ${plan.readyGroups.length} 个文件分组待写回；写入前会自动完整备份原文件。`
                        : stats.applied > 0
                          ? '当前译文已写入游戏文件；如需修改，请先在补丁中心还原全部补丁。'
                          : '完成翻译后，在补丁中心校验并写回游戏文件。'}
                  </div>
                </div>
              </div>
              <div
                className={cx(
                  'pipe-step',
                  liveState?.state === 'running' ? 'is-done' : liveState?.state === 'error' ? 'is-error' : liveAuto ? 'is-active' : '',
                )}
              >
                <div className="pipe-num">04</div>
                <div className="pipe-body">
                  <div className="pipe-top">
                    <div className="pipe-title">实时挂钩</div>
                    <span className={cx('pipe-state', pipelineState(liveState?.state === 'running' ? 'ok' : liveState?.state === 'error' ? 'err' : liveAuto ? 'warn' : 'idle'))}>
                      {liveState?.state === 'running' ? '运行中' : liveState?.state === 'starting' ? '启动中' : liveState?.state === 'error' ? '出错' : liveAuto ? '未启动' : '不支持'}
                    </span>
                  </div>
                  <div className="pipe-desc">
                    {!liveAuto
                      ? '当前引擎不支持实时挂钩，请使用离线提取与写回流程。'
                      : liveState?.state === 'running' || liveState?.state === 'starting'
                        ? liveState.detail || '正在监听游戏运行时文本。'
                        : '启动游戏时实时核对译文、收集漏翻文本；只读捕获，不改写游戏内存。'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="stack">
          <div className="card card-pad">
            <div className="card-head">
              <div className="card-head-left">
                <div className="card-icon card-icon-rose">
                  <Cpu size={16} />
                </div>
                <div>
                  <div className="card-title">当前项目</div>
                </div>
              </div>
              <button className="icon-btn" onClick={() => void window.yuyi.openPath(project.path).catch(() => app.notify('error', '无法打开目录'))} title="在资源管理器中打开项目目录">
                <FolderOpen size={16} />
              </button>
            </div>
            <div className="info-list">
              <div className="info-row">
                <div className="info-k">引擎</div>
                <div className="info-v">
                  <EngineBadge engine={project.engine} />
                  <span style={{ color: 'var(--text-3)', fontSize: 12 }}>{project.isDemo ? '示例工程' : project.engineDetail}</span>
                </div>
              </div>
              <div className="info-row">
                <div className="info-k">项目目录</div>
                <div className="info-v">
                  <span className="path-text">{project.path}</span>
                </div>
              </div>
              {project.exePath ? (
                <div className="info-row">
                  <div className="info-k">启动程序</div>
                  <div className="info-v">
                    <span className="path-text">{project.exePath}</span>
                  </div>
                </div>
              ) : null}
              <div className="info-row">
                <div className="info-k">语言方向</div>
                <div className="info-v">
                  <span className="tag">{SOURCE_LANG_LABELS[project.languageFrom]}</span>
                  <ArrowRight size={13} style={{ color: 'var(--text-4)' }} />
                  <span className="tag" style={{ color: 'var(--teal)', borderColor: 'rgba(90,216,196,.28)', background: 'var(--teal-soft)' }}>
                    {TARGET_LANG_LABELS[project.languageTo]}
                  </span>
                  <span style={{ color: 'var(--text-4)', fontSize: 11.5 }}>可在项目页修改</span>
                </div>
              </div>
              <div className="info-row">
                <div className="info-k">上次扫描</div>
                <div className="info-v">
                  <Clock3 size={13} style={{ color: 'var(--text-4)' }} />
                  {relativeTime(project.lastScanAt)}
                  <span style={{ color: 'var(--text-4)', fontSize: 11.5 }}>· 创建于 {relativeTime(project.createdAt)}</span>
                </div>
              </div>
              <div className="info-row">
                <div className="info-k">写入保护</div>
                <div className="info-v">
                  <ShieldCheck size={14} style={{ color: 'var(--green)' }} />
                  写回前自动备份，失败回滚，支持一键还原
                </div>
              </div>
            </div>
          </div>

          <div className="card card-pad">
            <div className="card-head">
              <div className="card-head-left">
                <div className="card-icon">
                  <Wand2 size={16} />
                </div>
                <div>
                  <div className="card-title">翻译引擎</div>
                </div>
              </div>
              <button className="link-btn" onClick={() => app.goto('settings')}>
                配置引擎
                <ArrowRight size={13} />
              </button>
            </div>
            <div className="engine-now">
              <span
                className="trans-eng-glyph"
                style={{ ['--eng-color' as string]: transMeta.color, width: 36, height: 36, borderRadius: 11, fontSize: 12 }}
              >
                {transMeta.glyph}
              </span>
              <div className="engine-now-info">
                <div className="engine-now-name">{transMeta.name}</div>
                <div className="engine-now-sub">
                  {readiness.ready ? `${readiness.label} · ${readiness.hint}` : `${readiness.label} · ${readiness.hint}`}
                </div>
              </div>
              <span className={cx('engine-now-dot', !readiness.ready && 'is-warn')} title={readiness.ready ? '引擎可用' : '引擎尚未配置完成'} />
            </div>
            <div className="quick-actions" style={{ marginTop: 14 }}>
              <button className="btn btn-ghost btn-sm" onClick={() => app.goto('translate')}>
                <Languages size={14} />
                切换翻译引擎
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => app.goto('glossary')}>
                <BookOpenCheck size={14} />
                术语库（{app.glossary.length}）
              </button>
            </div>
          </div>

          <div className="card card-pad">
            <div className="card-head">
              <div className="card-head-left">
                <div className="card-icon card-icon-blue">
                  <Clock3 size={16} />
                </div>
                <div>
                  <div className="card-title">最近动态</div>
                </div>
              </div>
            </div>
            <div className="activity-list">
              {jobActive ? (
                <div className="activity-item">
                  <span className="activity-dot" style={{ background: jobActive.running ? 'var(--amber)' : jobActive.error ? 'var(--red)' : 'var(--green)' }} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    {jobActive.running
                      ? `翻译任务进行中：${jobActive.done} / ${jobActive.total} 条`
                      : `最近一次翻译：成功 ${jobActive.done} 条${jobActive.failed ? `，失败 ${jobActive.failed} 条` : ''}`}
                  </span>
                  <span className="activity-time">{relativeTime(jobActive.running ? jobActive.startedAt : jobActive.finishedAt ?? jobActive.startedAt)}</span>
                </div>
              ) : null}
              {lastBackup ? (
                <div className="activity-item">
                  <span className="activity-dot" style={{ background: 'var(--green)' }} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    写回补丁 <b style={{ fontFamily: 'var(--mono)', fontWeight: 600, color: 'var(--teal)' }}>{lastBackup.id}</b>，涉及 {lastBackup.files.length} 个文件、{lastBackup.entryIds.length} 条译文
                  </span>
                  <span className="activity-time">{relativeTime(lastBackup.createdAt)}</span>
                </div>
              ) : null}
              <div className="activity-item">
                <span className="activity-dot" style={{ background: 'var(--amber)' }} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  扫描完成，共提取 {stats.entries} 条文本，来自 {stats.files} 个文件
                </span>
                <span className="activity-time">{relativeTime(project.lastScanAt ?? project.createdAt)}</span>
              </div>
              {liveState && liveState.events.length > 0 ? (
                (() => {
                  const last = liveState.events[liveState.events.length - 1];
                  return (
                    <div className="activity-item">
                      <span className="activity-dot" style={{ background: 'var(--teal)' }} />
                      <span style={{ flex: 1, minWidth: 0 }}>
                        实时挂钩：{last.message || `${last.type} · ${last.source ? last.source.slice(0, 28) : ''}`}
                      </span>
                      <span className="activity-time">{relativeTime(last.ts)}</span>
                    </div>
                  );
                })()
              ) : null}
              {stats.applied === 0 && errorCount > 0 ? (
                <div className="activity-item">
                  <span className="activity-dot" style={{ background: 'var(--red)' }} />
                  <span style={{ flex: 1, minWidth: 0 }}>校验发现 {errorCount} 项错误，补丁中心已列出位置</span>
                  <span className="activity-time">现在</span>
                </div>
              ) : null}
              {!jobActive && !lastBackup && liveState?.events.length === 0 && stats.entries === 0 ? (
                <EmptyState icon={<FileText size={22} />} title="暂无动态" desc="重新扫描项目或前往翻译工作台开始第一次翻译。" />
              ) : null}
            </div>
            {errorCount > 0 || stats.applied === 0 ? (
              <div className="quick-actions" style={{ marginTop: 14 }}>
                {errorCount > 0 ? (
                  <button className="btn btn-ghost btn-sm" onClick={() => app.goto('patches')}>
                    <CircleAlert size={14} style={{ color: 'var(--red)' }} />
                    查看 {errorCount} 项校验错误
                  </button>
                ) : (
                  <button className="btn btn-ghost btn-sm" onClick={() => app.goto('patches')}>
                    <Radio size={14} style={{ color: 'var(--teal)' }} />
                    预览补丁计划
                  </button>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
