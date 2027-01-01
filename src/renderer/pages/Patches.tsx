import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  Clock3,
  CornerDownRight,
  FileCode2,
  History,
  Info,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
} from 'lucide-react';
import type { ApplyResult, PatchPlanData } from '../../shared/types';
import { useApp } from '../context';
import { cx, errorText, formatDateTime, snippet, truncateMiddle } from '../lib';
import { EmptyState, PageHeader } from '../components/shell';
import { ConfirmDialog, EngineBadge, Spinner } from '../components/ui';

function baseName(file: string): string {
  const parts = file.split('/');
  return parts[parts.length - 1] || file;
}

const MAX_ISSUES = 12;

export default function PatchesPage() {
  const app = useApp();
  const { project, entries, planVersion } = app;
  const pid = project?.id ?? null;

  const [plan, setPlan] = useState<PatchPlanData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [applyOpen, setApplyOpen] = useState(false);
  const [forceMode, setForceMode] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [applyResult, setApplyResult] = useState<ApplyResult | null>(null);

  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  useEffect(() => {
    if (!pid) {
      setPlan(null);
      return;
    }
    let alive = true;
    window.yuyi
      .getPatchPlan(pid)
      .then((p) => {
        if (!alive) return;
        setPlan(p);
        setLoadError(null);
      })
      .catch((err) => {
        if (alive) setLoadError(errorText(err));
      });
    return () => {
      alive = false;
    };
  }, [pid, planVersion]);

  const refreshPlan = useCallback(async (silent = false) => {
    if (!pid) return;
    if (!silent) setRefreshing(true);
    try {
      const p = await window.yuyi.getPatchPlan(pid);
      setPlan(p);
      setLoadError(null);
    } catch (err) {
      setLoadError(errorText(err));
    } finally {
      if (!silent) setRefreshing(false);
    }
  }, [pid]);

  const entryById = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);

  if (!project || !pid) {
    return (
      <div className="page">
        <PageHeader eyebrow="补丁中心" title="补丁中心" subtitle="校验译文、自动备份原文件并写回游戏；任何一步失败都会整体回滚，可随时还原。" />
        <div className="card">
          <EmptyState
            icon={<PackageCheck size={24} />}
            title="尚未选择项目"
            desc="请先创建或选择一个游戏项目并完成翻译，再回到补丁中心校验并写回游戏文件。"
            actions={
              <button className="btn btn-primary" onClick={() => app.goto('projects')}>
                前往游戏项目
              </button>
            }
          />
        </div>
      </div>
    );
  }

  const errors = plan?.errors ?? [];
  const warnings = plan?.warnings ?? [];
  const errorCount = errors.length;
  const warningCount = warnings.length;
  const readyCount = plan?.readyCount ?? 0;
  const readyGroups = plan?.readyGroups ?? [];
  const backups = plan?.backups ?? [];
  const appliedCount = plan?.appliedCount ?? 0;
  const canApply = readyCount > 0 && !applying;

  const openApply = () => {
    if (readyCount === 0) return;
    setForceMode(errorCount > 0);
    setApplyError(null);
    setApplyResult(null);
    setApplyOpen(true);
  };

  const confirmApply = async () => {
    if (applying) return;
    setApplying(true);
    setApplyError(null);
    try {
      const res = await window.yuyi.applyPatch(pid, { force: forceMode });
      if (res.ok) {
        setApplyResult(res);
        setApplyOpen(false);
        app.notify(
          'success',
          `已写回 ${res.appliedEntries} 条译文，涉及 ${res.files} 个文件`,
          res.compileMessage ? res.compileMessage : `原文件已完整备份${res.backup ? `（${res.backup.id}）` : ''}，可随时在本页还原。`,
        );
        await app.reload();
      } else {
        setApplyError(res.error || '写回失败，未修改游戏文件。');
        await refreshPlan(true);
      }
    } catch (err) {
      setApplyError(errorText(err));
      await refreshPlan(true);
    } finally {
      setApplying(false);
    }
  };

  const confirmRestore = async () => {
    if (restoring) return;
    setRestoring(true);
    setRestoreError(null);
    try {
      const res = await window.yuyi.restoreBackups(pid);
      setRestoreOpen(false);
      app.notify('success', `已还原 ${res.restored} 份备份，恢复 ${res.files} 个文件`, res.compileMessage ? res.compileMessage : '游戏文件已恢复到写回前的状态，对应条目已重置为未写回。');
      await app.reload();
    } catch (err) {
      setRestoreError(errorText(err));
      await refreshPlan(true);
    } finally {
      setRestoring(false);
    }
  };

  const planLoading = !plan && !loadError;

  return (
    <div className="page">
      <PageHeader
        eyebrow="补丁中心"
        title="补丁中心"
        subtitle="写回前逐条校验受保护片段（占位符、控制符、文本标签），确认文件基线未被外部改动，并完整备份原文件后再事务写入。"
        actions={
          <>
            <button className="btn btn-ghost" onClick={() => void refreshPlan()} disabled={refreshing}>
              {refreshing ? <Spinner size={14} /> : <RefreshCw size={15} />}
              刷新计划
            </button>
            <button
              className={cx('btn', errorCount > 0 && canApply ? 'btn-danger' : 'btn-primary')}
              disabled={!canApply}
              onClick={openApply}
              title={readyCount === 0 ? '当前没有可写回的译文' : errorCount > 0 ? '存在校验错误，点击查看详情' : '写回游戏文件（会自动备份）'}
            >
              <PackageCheck size={16} />
              {applying
                ? '正在写回…'
                : readyCount === 0
                  ? appliedCount > 0
                    ? '全部译文已写回'
                    : '暂无可写回译文'
                  : `写回游戏（${readyGroups.length} 个文件 · ${readyCount} 条）`}
            </button>
          </>
        }
      />

      {loadError ? (
        <div className="helper-box helper-box-danger" style={{ marginBottom: 16 }}>
          <CircleAlert size={16} />
          <span style={{ flex: 1 }}>
            读取补丁计划失败：{loadError}
            <button className="link-btn" style={{ marginLeft: 8 }} onClick={() => void refreshPlan()}>
              重试
            </button>
          </span>
        </div>
      ) : null}

      {applyResult && applyResult.ok ? (
        <div className="helper-box helper-box-success" style={{ marginBottom: 16 }}>
          <CheckCircle2 size={16} />
          <span style={{ flex: 1 }}>
            最近一次写回成功：{applyResult.appliedEntries} 条译文写入 {applyResult.files} 个文件
            {applyResult.backup ? `，备份编号 ${applyResult.backup.id}` : ''}。
            {applyResult.compileMessage ? ` ${applyResult.compileMessage}` : ''}
          </span>
          <button className="link-btn" onClick={() => setApplyResult(null)}>
            知道了
          </button>
        </div>
      ) : null}

      <div className="tile-grid">
        <div className="tile tile-amber">
          <div className="tile-label">
            <Sparkles size={14} />
            待写回条目
          </div>
          <div className="tile-value">
            {planLoading ? '—' : readyCount}
            <small>条</small>
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-3)', marginTop: 4 }}>{readyGroups.length} 个文件分组</div>
        </div>
        <div className="tile tile-green">
          <div className="tile-label">
            <ShieldCheck size={14} />
            已写回游戏
          </div>
          <div className="tile-value">
            {planLoading ? '—' : appliedCount}
            <small>条</small>
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-3)', marginTop: 4 }}>{backups.length} 份备份可还原</div>
        </div>
        <div className={cx('tile', errorCount > 0 ? 'tile-red' : 'tile-slate')}>
          <div className="tile-label">
            <CircleAlert size={14} />
            校验错误
          </div>
          <div className="tile-value">
            {planLoading ? '—' : errorCount}
            <small>项</small>
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-3)', marginTop: 4 }}>{errorCount > 0 ? '默认阻止写回' : '全部通过校验'}</div>
        </div>
        <div className="tile tile-slate">
          <div className="tile-label">
            <Clock3 size={14} />
            未翻译 · 已忽略
          </div>
          <div className="tile-value">
            {planLoading ? '—' : plan?.untranslatedCount ?? 0}
            <small>条未译 / {plan?.ignoredCount ?? 0} 条忽略</small>
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-3)', marginTop: 4 }}>不会进入本次补丁</div>
        </div>
      </div>

      {errorCount > 0 ? (
        <div className="issue-panel">
          <div className="issue-panel-head">
            <div>
              <div className="issue-panel-title">
                <CircleAlert size={16} />
                校验未通过 · {errorCount} 项错误{errorCount > MAX_ISSUES ? `（显示前 ${MAX_ISSUES} 项）` : ''}
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-3)', marginTop: 4, lineHeight: 1.65 }}>
                以下译文的占位符、控制符或文本标签与原文不一致，直接写回可能导致游戏显示异常，因此默认阻止写回。
              </div>
            </div>
            <button className="btn btn-sm btn-ghost" onClick={() => app.gotoLibrary('translated')}>
              去文本库修正
              <ArrowRight size={13} />
            </button>
          </div>
          <div className="issue-list">
            {errors.slice(0, MAX_ISSUES).map((issue, i) => {
              const entry = entryById.get(issue.entryId);
              return (
                <div key={`${issue.entryId}-${issue.code}-${i}`} className="issue-row">
                  <span className="issue-file" title={issue.file}>
                    {baseName(issue.file)}
                  </span>
                  <span className="issue-msg">
                    <b>{issue.code === 'missing_tokens' ? '缺少片段' : issue.code === 'extra_tokens' ? '多出片段' : issue.code === 'empty' ? '译文为空' : '校验'}</b>
                    {issue.message}
                    {entry ? <span style={{ color: 'var(--text-3)' }}> · 原文「{snippet(entry.source, 44)}」</span> : null}
                  </span>
                </div>
              );
            })}
            {errorCount > MAX_ISSUES ? (
              <div style={{ fontSize: 12, color: 'var(--text-3)', padding: '2px 4px' }}>还有 {errorCount - MAX_ISSUES} 项错误，修正前面这些后列表会自动刷新。</div>
            ) : null}
          </div>
        </div>
      ) : null}

      {warningCount > 0 ? (
        <div className="issue-panel issue-panel-warn">
          <div className="issue-panel-head">
            <div className="issue-panel-title">
              <TriangleAlert size={16} />
              提醒 · {warningCount} 项{warningCount > 6 ? `（显示前 6 项）` : ''}，不影响写回
            </div>
          </div>
          <div className="issue-list">
            {warnings.slice(0, 6).map((issue, i) => (
              <div key={`${issue.entryId}-${issue.code}-${i}`} className="issue-row">
                <span className="issue-file" title={issue.file}>
                  {baseName(issue.file)}
                </span>
                <span className="issue-msg">{issue.message}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="plan-grid">
        {/* 左：待写回文件分组 */}
        <div className="card card-pad">
          <div className="card-head">
            <div className="card-head-left">
              <div className="card-icon card-icon-teal">
                <FileCode2 size={16} />
              </div>
              <div>
                <div className="card-title">待写回文件</div>
                <div className="card-desc">
                  {engineBadgeText(project.engine)} · 每个文件作为一组独立写回；写回前会记录基线哈希并备份原文件。
                </div>
              </div>
            </div>
            <EngineBadge engine={project.engine} subtle />
          </div>

          {planLoading ? (
            <div className="pick-foot-note" style={{ padding: '26px 0', justifyContent: 'center' }}>
              <Spinner size={15} />
              正在生成补丁计划…
            </div>
          ) : readyGroups.length === 0 ? (
            <EmptyState
              icon={<PackageCheck size={24} />}
              title={appliedCount > 0 ? '全部译文都已写回' : errorCount > 0 ? '暂时没有通过校验的可写回条目' : '还没有可写回的译文'}
              desc={
                appliedCount > 0
                  ? '当前没有新的待写回译文。如需修改已写回的条目，请先在右侧还原全部补丁。'
                  : errorCount > 0
                    ? '请先到文本库修正校验错误；修正后这里会自动刷新。'
                    : '前往翻译工作台翻译文本，或在文本库手动填写译文；已翻译且未忽略的条目会自动出现在这里。'
              }
              actions={
                <button className="btn btn-ghost btn-sm" onClick={() => app.goto(appliedCount > 0 ? 'library' : 'translate')}>
                  {appliedCount > 0 ? '打开文本库' : '前往翻译工作台'}
                </button>
              }
            />
          ) : (
            <>
              {readyGroups.map((group) => (
                <div key={group.file} className="file-group">
                  <div className="file-group-head">
                    <span className="file-group-icon">
                      <FileCode2 size={15} />
                    </span>
                    <span className="file-group-name" title={group.file}>
                      {group.file}
                    </span>
                    <span className="tag">{group.entries.length} 条</span>
                  </div>
                  <div className="file-group-list">
                    {group.entries.map((e) => (
                      <div key={e.id} className="file-entry">
                        <div className="file-entry-src">
                          {e.speaker ? <span style={{ color: 'var(--amber-strong)', fontWeight: 600, marginRight: 5 }}>{e.speaker}</span> : null}
                          {e.source}
                        </div>
                        <div className="file-entry-tr">
                          <CornerDownRight size={13} />
                          <span>{e.translation}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              {plan?.compileHint ? (
                <div className="helper-box compile-note">
                  <Info size={15} />
                  <span>{plan.compileHint}</span>
                </div>
              ) : null}
              <div className="helper-box" style={{ marginTop: 12 }}>
                <ShieldCheck size={15} />
                <span>
                  写回采用事务方式：写入前校验每个文件的基线哈希，全部通过后才逐个原子替换；若中途失败会自动从备份回滚本次改动，不会留下半成品。
                </span>
              </div>
            </>
          )}
        </div>

        {/* 右：备份与还原 */}
        <div className="card card-pad">
          <div className="card-head">
            <div className="card-head-left">
              <div className="card-icon card-icon-green">
                <History size={16} />
              </div>
              <div>
                <div className="card-title">备份与还原</div>
                <div className="card-desc">每次写回都会完整备份被修改的文件；还原按时间从新到旧逐个校验并恢复。</div>
              </div>
            </div>
            {backups.length > 0 ? (
              <button
                className="btn btn-sm btn-danger-ghost"
                onClick={() => {
                  setRestoreError(null);
                  setRestoreOpen(true);
                }}
              >
                <RotateCcw size={13} />
                还原全部
              </button>
            ) : null}
          </div>

          {backups.length === 0 ? (
            <EmptyState
              icon={<History size={22} />}
              title="还没有写回记录"
              desc="首次写回游戏文件时，游译会自动在这里保存完整备份；之后可随时一键还原到写回前的状态。"
            />
          ) : (
            <div className="backup-list">
              {backups.map((b) => (
                <div key={b.id} className="backup-item">
                  <div className="backup-top">
                    <span className="backup-id">{b.id}</span>
                    <span className="backup-time">{formatDateTime(b.createdAt)}</span>
                    <span style={{ marginLeft: 'auto' }} className="tag">
                      {b.files.length} 文件 · {b.entryIds.length} 条
                    </span>
                  </div>
                  <div className="backup-meta">
                    {b.note ? <span>{b.note}</span> : null}
                    {b.note ? <span style={{ color: 'var(--text-4)' }}>·</span> : null}
                    {b.files.map((f) => (
                      <span key={f.file} className="tag" title={f.file} style={{ fontFamily: 'var(--mono)', fontWeight: 500 }}>
                        {baseName(f.file)}
                      </span>
                    ))}
                  </div>
                  {b.compileMessage ? (
                    <div className="backup-compile">
                      <CheckCircle2 size={13} style={{ flex: '0 0 auto', marginTop: 2 }} />
                      <span>{b.compileMessage}</span>
                    </div>
                  ) : null}
                </div>
              ))}
              <div className="field-hint" style={{ marginTop: 4 }}>
                备份保存在本地数据目录（{truncateMiddle(app.info?.dataDir ?? '', 46)}），不会上传到任何服务器。
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ---------------- 写回确认 ---------------- */}
      <ConfirmDialog
        open={applyOpen}
        title={forceMode ? `存在 ${errorCount} 项校验错误，仍要强制写回？` : '确认写回游戏文件？'}
        confirmLabel={forceMode ? '忽略错误并强制写回' : `写回 ${readyCount} 条译文`}
        cancelLabel="取消"
        tone={forceMode ? 'danger' : 'primary'}
        busy={applying}
        onCancel={() => {
          if (!applying) setApplyOpen(false);
        }}
        onConfirm={() => void confirmApply()}
        message={
          forceMode ? (
            <>
              <div className="risk-box">
                <AlertTriangle size={16} />
                <span>
                  所选译文中有 <b>{errorCount} 项受保护片段校验错误</b>。忽略错误强制写回后，游戏内可能出现占位符未替换、控制符错乱或文本显示异常。
                  <br />
                  建议先返回文本库修正错误；修正后再回来写回即可，无需强制。
                </span>
              </div>
              <div className="issue-list" style={{ marginTop: 10 }}>
                {errors.slice(0, 5).map((issue, i) => (
                  <div key={i} className="issue-row">
                    <span className="issue-file" title={issue.file}>
                      {baseName(issue.file)}
                    </span>
                    <span className="issue-msg">{issue.message}</span>
                  </div>
                ))}
                {errorCount > 5 ? <div style={{ fontSize: 12, color: 'var(--text-3)', padding: '2px 4px' }}>另有 {errorCount - 5} 项错误未在此列出。</div> : null}
              </div>
            </>
          ) : (
            <div className="apply-summary">
              <div className="apply-row">
                <span>目标项目</span>
                <b>{project.name}</b>
              </div>
              <div className="apply-row">
                <span>写入文件</span>
                <b>{readyGroups.length} 个</b>
              </div>
              <div className="apply-row">
                <span>写入译文</span>
                <b>{readyCount} 条</b>
              </div>
              <div className="apply-row">
                <span>引擎与格式</span>
                <b>{engineBadgeText(project.engine)}</b>
              </div>
              <div className="helper-box">
                <ShieldCheck size={15} />
                <span>
                  写回前会自动完整备份原文件到本地数据目录；所有文件先通过基线校验再原子替换，任一步骤失败都会自动回滚。写回后可随时在补丁中心还原。
                </span>
              </div>
              {plan?.compileHint ? (
                <div className="helper-box">
                  <Info size={15} />
                  <span>{plan.compileHint}</span>
                </div>
              ) : null}
            </div>
          )
        }
      >
        {applyError ? <div className="modal-error">写回失败：{applyError}</div> : null}
        {forceMode ? (
          <div style={{ marginTop: 12 }}>
            <button
              className="link-btn"
              disabled={applying}
              onClick={() => {
                setApplyOpen(false);
                app.gotoLibrary('translated');
              }}
            >
              先去文本库修正错误
              <ArrowRight size={13} />
            </button>
          </div>
        ) : null}
      </ConfirmDialog>

      {/* ---------------- 还原确认 ---------------- */}
      <ConfirmDialog
        open={restoreOpen}
        title={`还原全部 ${backups.length} 份备份？`}
        confirmLabel={`还原 ${backups.length} 份备份`}
        tone="danger"
        busy={restoring}
        onCancel={() => {
          if (!restoring) setRestoreOpen(false);
        }}
        onConfirm={() => void confirmRestore()}
        message={
          <>
            将按时间从新到旧依次还原以下 <b>{backups.length}</b> 份写回备份，游戏文件会恢复到首次写回前的原始内容，对应的 <b>{appliedCount}</b> 条条目将重置为「未写回」状态（已有译文会保留）。
            <br />
            还原前会逐个校验备份与当前文件哈希；若检测到游戏文件被外部更新或手动修改，将整体中止并保留现状，避免覆盖你的改动。
            <div className="backup-list" style={{ marginTop: 12 }}>
              {backups.slice(0, 5).map((b) => (
                <div key={b.id} className="backup-meta" style={{ padding: '6px 9px', borderRadius: 8, background: 'rgba(255,255,255,.035)', border: '1px solid var(--border)' }}>
                  <span className="backup-id">{b.id}</span>
                  <span>{formatDateTime(b.createdAt)}</span>
                  <span style={{ color: 'var(--text-4)' }}>·</span>
                  <span>
                    {b.files.length} 个文件 · {b.entryIds.length} 条译文
                  </span>
                </div>
              ))}
              {backups.length > 5 ? <div style={{ fontSize: 12, color: 'var(--text-3)' }}>另有较旧的 {backups.length - 5} 份备份也会一并还原。</div> : null}
            </div>
          </>
        }
      >
        {restoreError ? <div className="modal-error">还原失败：{restoreError}</div> : null}
      </ConfirmDialog>
    </div>
  );
}

function engineBadgeText(engine: string): string {
  switch (engine) {
    case 'renpy':
      return "Ren'Py 脚本（.rpy）";
    case 'rpgmaker-mv':
      return 'RPG Maker MV（data/*.json）';
    case 'rpgmaker-mz':
      return 'RPG Maker MZ（data/*.json）';
    case 'unity':
      return 'Unity 文本资源（Localization / StreamingAssets）';
    default:
      return engine;
  }
}
