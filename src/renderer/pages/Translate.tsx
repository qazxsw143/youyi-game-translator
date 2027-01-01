import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpenCheck,
  Bot,
  Check,
  CircleAlert,
  CircleCheck,
  CircleSlash,
  Clock3,
  Languages,
  ListChecks,
  PackageCheck,
  Search,
  Settings2,
  Sparkles,
  Square,
  Terminal,
  X,
  Zap,
} from 'lucide-react';
import type { StringEntry, TranslationEngineId } from '../../shared/types';
import { KIND_LABELS, STATUS_LABELS } from '../../shared/types';
import { useApp } from '../context';
import {
  TRANS_ENGINE_META,
  TRANSLATION_ENGINES,
  cx,
  engineReadiness,
  formatClock,
  snippet,
} from '../lib';
import { EmptyState, PageHeader } from '../components/shell';
import { Kbd, ProgressBar, Spinner, TransEngineBadge } from '../components/ui';

function fmtNumber(n: number): string {
  return n.toLocaleString('zh-CN');
}

function fmtDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} 秒`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m} 分 ${r} 秒`;
}

export default function TranslatePage() {
  const app = useApp();
  const { project, entries, settings, glossary, job } = app;

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [switching, setSwitching] = useState<TranslationEngineId | null>(null);
  const initRef = useRef<string | null>(null);
  const logBodyRef = useRef<HTMLDivElement | null>(null);

  const pid = project?.id ?? null;

  const candidates = useMemo(
    () => entries.filter((e) => e.origin !== 'live' && !e.applied && e.status !== 'ignored'),
    [entries],
  );
  const untranslatedIds = useMemo(() => candidates.filter((e) => e.status === 'untranslated').map((e) => e.id), [candidates]);

  // 进入页面或切换项目时，默认选中所有未翻译条目
  useEffect(() => {
    if (!pid) return;
    if (initRef.current !== pid) {
      initRef.current = pid;
      setSelected(new Set(untranslatedIds));
      setQuery('');
    }
  }, [pid, untranslatedIds]);

  // 选择集合裁剪：只保留仍然可选中的条目（已写回、已忽略、已删除的移除）
  useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      const ids = new Set(candidates.map((e) => e.id));
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (ids.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [candidates]);

  const activeJob = job && job.projectId === pid ? job : null;

  // 日志自动滚动到底部
  const logCount = activeJob?.logs.length ?? 0;
  useEffect(() => {
    const el = logBodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [logCount]);

  const readiness = engineReadiness(settings.engine, settings);
  const engineMeta = TRANS_ENGINE_META[settings.engine];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter((e) => `${e.source}\n${e.translation}\n${e.speaker ?? ''}\n${e.file}`.toLowerCase().includes(q));
  }, [candidates, query]);

  const visible = filtered.slice(0, 300);

  const toggle = (id: string, next: boolean) => {
    setSelected((prev) => {
      const s = new Set(prev);
      if (next) s.add(id);
      else s.delete(id);
      return s;
    });
  };

  const selectedEntries = useMemo(() => candidates.filter((e) => selected.has(e.id)), [candidates, selected]);
  const selectedCount = selectedEntries.length;
  const selectedChars = useMemo(() => selectedEntries.reduce((sum, e) => sum + e.source.length, 0), [selectedEntries]);

  const glossaryHits = useMemo(() => {
    if (glossary.length === 0 || selectedCount === 0) return 0;
    let hits = 0;
    for (const term of glossary) {
      const src = term.caseSensitive ? term.source : term.source.toLowerCase();
      if (!src) continue;
      const found = selectedEntries.some((e) => (term.caseSensitive ? e.source : e.source.toLowerCase()).includes(src));
      if (found) hits += 1;
    }
    return hits;
  }, [glossary, selectedEntries, selectedCount]);

  if (!project || !pid) {
    return (
      <div className="page">
        <PageHeader eyebrow="翻译工作台" title="翻译工作台" subtitle="选择待翻译条目，用当前引擎批量翻译，译文会实时回填到文本库。" />
        <div className="card">
          <EmptyState
            icon={<Languages size={24} />}
            title="尚未选择项目"
            desc="请先创建或选择一个游戏项目并提取文本，再回到翻译工作台开始批量翻译。"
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

  const running = !!activeJob?.running;
  const otherJobRunning = !!job?.running && job.projectId !== pid;

  const switchEngine = async (id: TranslationEngineId) => {
    if (id === settings.engine || switching || running) return;
    setSwitching(id);
    const saved = await app.saveSettings({ ...settings, engine: id });
    setSwitching(null);
    if (saved) {
      const r = engineReadiness(id, saved);
      app.notify('success', `已切换翻译引擎：${TRANS_ENGINE_META[id].name}`, r.ready ? undefined : `提示：${r.hint}`);
    }
  };

  const selectUntranslated = () => setSelected(new Set(untranslatedIds));
  const selectAll = () => setSelected(new Set(candidates.map((e) => e.id)));
  const clearSelection = () => setSelected(new Set());

  const handleStart = () => {
    if (selectedCount === 0 || running || otherJobRunning) return;
    const ids = selectedEntries.map((e) => e.id);
    setSelected(new Set());
    void app.startTranslate(ids);
  };

  const logTone = activeJob?.running
    ? 'is-running'
    : activeJob?.cancelled
      ? 'is-cancelled'
      : activeJob?.error && activeJob.done === 0
        ? 'is-error'
        : activeJob?.failed
          ? 'is-error'
          : activeJob
            ? 'is-done'
            : '';
  const jobLabel = !activeJob
    ? '空闲'
    : activeJob.running
      ? '运行中'
      : activeJob.cancelled
        ? '已取消'
        : activeJob.error && activeJob.done === 0
          ? '失败'
          : activeJob.failed > 0
            ? '部分失败'
            : '已完成';

  const pct = activeJob && activeJob.total > 0 ? Math.min(100, Math.round((activeJob.done / activeJob.total) * 100)) : 0;

  return (
    <div className="page">
      <PageHeader
        eyebrow="翻译工作台"
        title="翻译工作台"
        subtitle="选择翻译引擎与要翻译的条目，批量提交后译文实时回填到文本库；翻译失败或校验不通过的条目会单独提示。"
        actions={
          <>
            <button className="btn btn-ghost" onClick={() => app.goto('glossary')}>
              <BookOpenCheck size={15} />
              术语库（{glossary.length}）
            </button>
            <button className="btn btn-ghost" onClick={() => app.gotoLibrary('all')}>
              <ListChecks size={15} />
              打开文本库
            </button>
          </>
        }
      />

      <div className="trans-engines">
        {TRANSLATION_ENGINES.map((id) => {
          const meta = TRANS_ENGINE_META[id];
          const r = engineReadiness(id, settings);
          const active = settings.engine === id;
          return (
            <button
              key={id}
              className={cx('trans-engine', active && 'is-active')}
              style={{ ['--eng-color' as string]: meta.color }}
              onClick={() => void switchEngine(id)}
              disabled={running || !!switching}
              title={active ? '当前翻译引擎' : `切换到 ${meta.name}`}
            >
              <div className="trans-engine-top">
                <span className="trans-eng-glyph">{switching === id ? '…' : meta.glyph}</span>
              </div>
              <div className="trans-engine-name">{meta.name}</div>
              <div className="trans-engine-sub">{meta.sub}</div>
              <div className={cx('trans-engine-status', r.ready ? 'is-ok' : 'is-warn')}>
                <i />
                {r.label}
                {active ? ' · 当前' : ''}
              </div>
            </button>
          );
        })}
      </div>

      <div className="trans-grid">
        {/* ---------- 左：翻译范围 ---------- */}
        <div className="card card-pad">
          <div className="card-head">
            <div className="card-head-left">
              <div className="card-icon">
                <ListChecks size={16} />
              </div>
              <div>
                <div className="card-title">翻译范围</div>
                <div className="card-desc">已写回与已忽略的条目不会出现在这里；已翻译的条目可重新翻译。</div>
              </div>
            </div>
            <span className="card-hint">
              已选 <b style={{ color: 'var(--amber-strong)' }}>{selectedCount}</b> / {candidates.length} 条
            </span>
          </div>

          <div className="pick-tools">
            <button className="btn btn-sm btn-ghost" onClick={selectUntranslated} disabled={untranslatedIds.length === 0 || running}>
              <Sparkles size={13} />
              全选未翻译（{untranslatedIds.length}）
            </button>
            <button className="btn btn-sm btn-ghost" onClick={selectAll} disabled={candidates.length === 0 || running}>
              全选全部（{candidates.length}）
            </button>
            <button className="btn btn-sm btn-ghost" onClick={clearSelection} disabled={selectedCount === 0 || running}>
              清空选择
            </button>
            <div className="pick-search" style={{ marginLeft: 'auto' }}>
              <div className="search-box" style={{ width: '100%' }}>
                <Search size={14} />
                <input className="input" placeholder="搜索待翻译条目…" value={query} onChange={(e) => setQuery(e.target.value)} />
                {query ? (
                  <button
                    className="icon-btn"
                    style={{ position: 'absolute', right: 2, top: '50%', transform: 'translateY(-50%)', width: 26, height: 26, flexBasis: 26 }}
                    onClick={() => setQuery('')}
                    aria-label="清空搜索"
                  >
                    <X size={13} />
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          {candidates.length === 0 ? (
            <EmptyState
              icon={<CircleCheck size={24} />}
              title="没有待翻译的条目"
              desc={entries.length === 0 ? '当前项目还没有提取到文本。' : '所有条目都已写回、已忽略或没有可处理的文本。可前往文本库调整条目状态。'}
              actions={
                <button className="btn btn-ghost btn-sm" onClick={() => app.gotoLibrary('all')}>
                  打开文本库
                </button>
              }
            />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<Search size={22} />}
              title="没有匹配的条目"
              desc={`没有找到包含「${query.trim()}」的待翻译条目。`}
              actions={
                <button className="btn btn-ghost btn-sm" onClick={() => setQuery('')}>
                  清空搜索
                </button>
              }
            />
          ) : (
            <>
              <div className="pick-list">
                {visible.map((e) => {
                  const checked = selected.has(e.id);
                  return (
                    <label key={e.id} className={cx('pick-row', checked && 'is-checked')}>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={running}
                        onChange={(ev) => toggle(e.id, ev.target.checked)}
                      />
                      <div className="pick-row-text">
                        <div className="pick-row-src">{e.source}</div>
                        <div className={cx('pick-row-tr', !e.translation.trim() && 'is-empty')}>
                          {e.translation.trim() ? `现有译文：${snippet(e.translation, 46)}` : '尚无译文'}
                        </div>
                      </div>
                      <div className="pick-row-tags">
                        <span className="kind-badge">{KIND_LABELS[e.kind] ?? e.kind}</span>
                        <span className={cx('status-badge', `status-${e.status}`)}>{STATUS_LABELS[e.status]}</span>
                      </div>
                    </label>
                  );
                })}
              </div>
              {filtered.length > visible.length ? (
                <div className="pick-foot-note">
                  <CircleAlert size={13} />
                  仅显示前 {visible.length} 条，共 {filtered.length} 条；可用搜索缩小范围，批量按钮会作用于全部匹配条目。
                </div>
              ) : null}
            </>
          )}

          <div className="divider" />

          {!readiness.ready ? (
            <div className="helper-box helper-box-warn" style={{ marginBottom: 12 }}>
              <CircleAlert size={15} />
              <span>
                当前引擎 <b>{engineMeta.name}</b> 尚未配置完整（{readiness.hint}），直接开始翻译会失败。请先
                <button className="link-btn" style={{ margin: '0 3px', verticalAlign: 'baseline' }} onClick={() => app.goto('settings')}>
                  前往设置
                </button>
                补全参数，或切换到离线演示引擎体验流程。
              </span>
            </div>
          ) : settings.engine === 'demo' ? (
            <div className="helper-box" style={{ marginBottom: 12 }}>
              <Zap size={15} />
              <span>演示引擎内置了三个示例工程的离线词库，不联网即可体验完整流程；词库之外的文本会原样返回。</span>
            </div>
          ) : settings.engine === 'offline' ? (
            <div className="helper-box" style={{ marginBottom: 12 }}>
              <Zap size={15} />
              <span>离线翻译使用随应用附带的本地神经模型（不联网），当前支持英语 / 日语 → 简体中文；首次翻译前加载模型约 1–3 秒。</span>
            </div>
          ) : null}

          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <button
              className="btn btn-primary btn-lg"
              onClick={handleStart}
              disabled={selectedCount === 0 || running || otherJobRunning || candidates.length === 0}
              title={selectedCount === 0 ? '请先勾选要翻译的条目' : '开始批量翻译'}
            >
              {running ? <Spinner size={15} /> : <Sparkles size={16} />}
              {running ? '翻译进行中…' : `开始翻译（${selectedCount} 条）`}
            </button>
            <div style={{ fontSize: 12.5, color: 'var(--text-3)', lineHeight: 1.6, flex: 1, minWidth: 180 }}>
              约 <b style={{ color: 'var(--text-2)' }}>{fmtNumber(selectedChars)}</b> 字符
              {glossary.length > 0 ? (
                <>
                  {' '}
                  · 命中术语 <b style={{ color: 'var(--teal)' }}>{glossaryHits}</b> 条
                </>
              ) : null}
              <div style={{ fontSize: 12 }}>使用 {engineMeta.name}，按批次发送；可随时取消，已完成的译文会保留。</div>
            </div>
          </div>
        </div>

        {/* ---------- 右：任务与日志 ---------- */}
        <div className="card job-panel">
          <div className="job-head">
            <div className="card-head-left">
              <div className="card-icon card-icon-teal">
                <Bot size={16} />
              </div>
              <div>
                <div className="card-title">翻译任务</div>
                <div className="card-desc">
                  {activeJob ? (
                    <>
                      引擎 <TransEngineBadge engine={activeJob.engine} />
                    </>
                  ) : (
                    '提交后在此查看实时进度、用量与日志'
                  )}
                </div>
              </div>
            </div>
            <span className={cx('job-status', logTone)}>
              {running ? <span className="dot dot-pulse" /> : null}
              {jobLabel}
            </span>
          </div>

          {activeJob ? (
            <>
              <div className="job-big">
                <div className="job-fraction">
                  {activeJob.done}
                  <small> / {activeJob.total} 条</small>
                </div>
                <div className="job-percent">
                  {pct}%{activeJob.finishedAt ? ` · 耗时 ${fmtDuration(activeJob.finishedAt - activeJob.startedAt)}` : ''}
                </div>
              </div>
              <ProgressBar value={activeJob.total > 0 ? activeJob.done / activeJob.total : 0} tone="amber" height={8} className={running ? 'progress-running' : undefined} />
              <div className="job-nums">
                <div className="job-num job-num-ok">
                  <b>{activeJob.done}</b>
                  <span>成功译文</span>
                </div>
                <div className="job-num job-num-fail">
                  <b>{activeJob.failed}</b>
                  <span>失败条目</span>
                </div>
                <div className="job-num">
                  <b>{activeJob.usage.requests}</b>
                  <span>请求次数</span>
                </div>
                <div className="job-num">
                  <b>{fmtNumber(activeJob.usage.promptTokens + activeJob.usage.completionTokens)}</b>
                  <span>Token 用量</span>
                </div>
              </div>
              {activeJob.error ? (
                <div className="helper-box helper-box-danger" style={{ marginTop: 12 }}>
                  <CircleAlert size={15} />
                  <span>
                    {activeJob.cancelled ? '已取消：' : '错误信息：'}
                    {activeJob.error}
                  </span>
                </div>
              ) : null}
              <div className="job-actions">
                {running ? (
                  <button className="btn btn-danger-ghost" onClick={() => app.cancelTranslate()}>
                    <Square size={13} />
                    取消任务
                  </button>
                ) : (
                  <>
                    {activeJob.done > 0 ? (
                      <button className="btn btn-ghost btn-sm" onClick={() => app.gotoLibrary('translated')}>
                        <ListChecks size={14} />
                        查看已翻译条目
                      </button>
                    ) : null}
                    <button className="btn btn-ghost btn-sm" onClick={() => app.goto('patches')}>
                      <PackageCheck size={14} />
                      前往补丁中心
                    </button>
                  </>
                )}
                {activeJob.failed > 0 && !running ? (
                  <span style={{ fontSize: 12, color: 'var(--text-3)', alignSelf: 'center' }}>
                    失败的条目保持原状态，可直接重新选中并再次翻译。
                  </span>
                ) : null}
              </div>
            </>
          ) : (
            <div className="pick-foot-note" style={{ marginTop: 0, padding: '14px 0 4px' }}>
              {otherJobRunning ? (
                <>
                  <Spinner size={14} />
                  另一个项目的翻译任务正在运行，请等待完成或先取消后再开始新任务。
                </>
              ) : (
                <>
                  <Bot size={15} />
                  在左侧勾选条目并点击「开始翻译」，这里会显示进度条、成功 / 失败数量、Token 用量与实时日志。
                </>
              )}
            </div>
          )}

          <div className="log-panel">
            <div className="log-head">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Terminal size={13} />
                实时日志
              </span>
              {running ? (
                <span className="log-live">
                  <span className="dot dot-pulse" />
                  实时输出中
                </span>
              ) : (
                <span>{activeJob ? `共 ${activeJob.logs.length} 行` : '等待任务'}</span>
              )}
            </div>
            <div className="log-body" ref={logBodyRef}>
              {activeJob && activeJob.logs.length > 0 ? (
                activeJob.logs.map((line, i) => (
                  <div key={i} className={cx('log-line', `log-${line.level}`)}>
                    <span className="log-time">{formatClock(line.ts)}</span>
                    <span className="log-msg">{line.message}</span>
                  </div>
                ))
              ) : (
                <div className="log-empty">
                  <Terminal size={22} style={{ opacity: 0.6 }} />
                  <div>
                    暂无日志。
                    <br />
                    翻译开始后，批次进度、重试、校验与错误信息都会实时显示在这里。
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="pick-foot-note" style={{ marginTop: 12 }}>
            <CircleSlash size={13} />
            提示：翻译不会修改游戏文件；只有前往补丁中心写回后才会生效。
            <Kbd>Ctrl + Enter</Kbd>
            可在文本库快速保存单条译文。
          </div>
        </div>
      </div>
    </div>
  );
}
