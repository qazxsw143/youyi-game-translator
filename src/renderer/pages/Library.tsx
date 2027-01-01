import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpenCheck,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Eraser,
  EyeOff,
  Info,
  Languages,
  Lock,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  SearchX,
  Sparkles,
  X,
} from 'lucide-react';
import type { EngineId, EntryKind, EntryStatus, StringEntry } from '../../shared/types';
import { KIND_LABELS, STATUS_LABELS } from '../../shared/types';
import { validateTranslation } from '../../shared/validate';
import { useApp, type AppContextValue, type LibraryFocusStatus } from '../context';
import { cx, relativeTime, snippet, truncateMiddle } from '../lib';
import { EmptyState, PageHeader } from '../components/shell';
import { ConfirmDialog, EngineBadge, Spinner } from '../components/ui';

const PAGE_SIZE = 40;

const STATUS_TABS: Array<{ id: LibraryFocusStatus; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'untranslated', label: '未翻译' },
  { id: 'translated', label: '已翻译' },
  { id: 'reviewed', label: '已审校' },
  { id: 'ignored', label: '已忽略' },
  { id: 'live', label: '实时捕获' },
  { id: 'applied', label: '已写回' },
];

const KIND_ORDER: EntryKind[] = ['dialogue', 'choice', 'menu', 'name', 'description', 'item', 'system', 'ui', 'map', 'other', 'live'];

function fileLabel(file: string): string {
  const parts = file.split('/');
  return parts[parts.length - 1] || file;
}

function locatorHint(e: StringEntry): string {
  const loc = e.locator;
  if (loc.type === 'renpy-line') return `第 ${loc.line} 行`;
  if (loc.type === 'text-line') return `第 ${loc.line} 行`;
  if (loc.type === 'json-pointer') return loc.pointer;
  if (loc.type === 'csv-cell') return `第 ${loc.row} 行`;
  return '';
}

function EntryRow({
  entry,
  engine,
  selected,
  onToggle,
  app,
}: {
  entry: StringEntry;
  engine: EngineId;
  selected: boolean;
  onToggle: (id: string, next: boolean) => void;
  app: AppContextValue;
}) {
  const [draft, setDraft] = useState(entry.translation);
  const [saving, setSaving] = useState(false);
  const [rowBusy, setRowBusy] = useState(false);
  const lastSynced = useRef(entry.translation);

  useEffect(() => {
    // 外部译文变化（翻译回填、批量清空、审校重置）时同步草稿；用户正在输入且未保存时仅在条目 ID 变化时强制同步
    if (entry.translation !== lastSynced.current) {
      lastSynced.current = entry.translation;
      setDraft(entry.translation);
    }
  }, [entry.translation]);

  useEffect(() => {
    lastSynced.current = entry.translation;
    setDraft(entry.translation);
    setSaving(false);
    setRowBusy(false);
  }, [entry.id]);

  const dirty = draft !== entry.translation;
  const locked = !!entry.applied;
  const messages = useMemo(() => {
    if (!draft.trim()) return [];
    return validateTranslation(entry.source, draft, engine);
  }, [draft, entry.source, engine]);
  const hasError = messages.some((m) => m.level === 'error');
  const hint = locatorHint(entry);

  const doSave = async (text: string): Promise<boolean> => {
    if (locked) return false;
    if (text === entry.translation) return true;
    setSaving(true);
    const updated = await app.updateEntry(entry.id, { translation: text });
    setSaving(false);
    if (updated) {
      lastSynced.current = updated.translation;
      setDraft(updated.translation);
      return true;
    }
    return false;
  };

  const handleBlur = () => {
    if (locked || !dirty || saving) return;
    if (!draft.trim() && !entry.translation.trim()) {
      setDraft(entry.translation);
      return;
    }
    if (hasError) return; // 校验错误时不自动保存，等待用户确认
    void doSave(draft);
  };

  const quickStatus = async (patch: { status?: EntryStatus }) => {
    if (rowBusy || locked) return;
    setRowBusy(true);
    const updated = await app.updateEntry(entry.id, patch);
    setRowBusy(false);
    if (updated && updated.status === 'untranslated') {
      lastSynced.current = '';
      setDraft('');
    }
  };

  return (
    <div className={cx('entry-row', selected && 'is-selected', locked && 'is-applied')}>
      <div className="entry-check">
        <input
          type="checkbox"
          checked={selected}
          disabled={locked}
          onChange={(e) => onToggle(entry.id, e.target.checked)}
          title={locked ? '已写回的条目已锁定，需先在补丁中心还原' : '选择此条'}
          aria-label={`选择条目：${snippet(entry.source, 20)}`}
        />
      </div>
      <div className="entry-main">
        <div className="entry-meta">
          <span className="kind-badge">{KIND_LABELS[entry.kind] ?? entry.kind}</span>
          {entry.speaker ? <span className="entry-speaker">{entry.speaker}</span> : null}
          <span className={cx('status-badge', `status-${entry.status}`)}>{STATUS_LABELS[entry.status]}</span>
          {locked ? (
            <span className="applied-badge">
              <Lock size={11} />
              已写回
            </span>
          ) : null}
          {entry.origin === 'live' ? (
            <span className="applied-badge" style={{ color: '#9cc9ff', background: 'var(--blue-soft)', borderColor: 'rgba(109,168,255,.28)' }} title="实时挂钩捕获的文本：可修改译文，不会写入游戏文件">
              <Radio size={11} />
              实时捕获
            </span>
          ) : null}
          <span className="entry-file" title={entry.file || '实时挂钩捕获'}>
            {entry.origin === 'live' ? '运行时文本 · 不参与写回' : `${fileLabel(entry.file)}${hint ? ` · ${hint}` : ''}`}
          </span>
        </div>
        <div className="entry-source">{entry.source}</div>
        {entry.context ? (
          <div className="entry-context">
            <Info size={12} />
            <span>{entry.context}</span>
          </div>
        ) : null}
        <div className="entry-trans">
          <textarea
            className={cx('textarea entry-textarea', dirty && 'is-dirty', hasError && dirty && 'has-error')}
            value={draft}
            rows={1}
            disabled={locked || saving}
            placeholder={locked ? '（已写回游戏文件的译文）' : '填写译文…（失焦自动保存，Ctrl + Enter 立即保存）'}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={handleBlur}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                void doSave(draft);
              } else if (e.key === 'Escape' && dirty) {
                setDraft(entry.translation);
              }
            }}
            style={{ minHeight: 38, resize: 'vertical', overflow: 'hidden' }}
            onInput={(e) => {
              const el = e.currentTarget;
              el.style.height = 'auto';
              el.style.height = `${Math.min(220, el.scrollHeight + 2)}px`;
            }}
          />
          {!locked && messages.length > 0 ? (
            <div className="entry-issues">
              {messages.map((m, i) => (
                <span key={i} className={cx('issue-chip', m.level === 'warning' && 'issue-chip-warn')}>
                  <CircleAlert size={12} />
                  {m.message}
                </span>
              ))}
            </div>
          ) : null}
          {dirty && !locked ? (
            <div className="entry-edit-actions">
              {hasError ? (
                <>
                  <button
                    className="btn btn-sm btn-danger-ghost"
                    disabled={saving}
                    onClick={() => void doSave(draft)}
                    title="忽略占位符校验并保存；补丁计划中仍会提示错误"
                  >
                    仍然保存
                  </button>
                  <span style={{ fontSize: 11.5, color: 'var(--text-3)' }}>建议补全受保护片段后再保存</span>
                </>
              ) : (
                <button className="btn btn-sm btn-primary" disabled={saving} onMouseDown={(e) => e.preventDefault()} onClick={() => void doSave(draft)}>
                  {saving ? <Spinner size={12} /> : <Check size={13} />}
                  保存译文
                </button>
              )}
              <button className="btn btn-sm btn-ghost" disabled={saving} onMouseDown={(e) => e.preventDefault()} onClick={() => setDraft(entry.translation)}>
                放弃更改
              </button>
              {saving ? <span style={{ fontSize: 11.5, color: 'var(--text-3)' }}>保存中…</span> : null}
            </div>
          ) : null}
        </div>
      </div>
      <div className="entry-side">
        <div className="entry-side-row">
          {!locked && entry.status !== 'reviewed' && !!entry.translation.trim() ? (
            <button className="icon-btn" title="标记为已审校" disabled={rowBusy} onClick={() => void quickStatus({ status: 'reviewed' })}>
              <CheckCheck size={16} />
            </button>
          ) : null}
          {!locked ? (
            entry.status === 'ignored' ? (
              <button
                className="icon-btn"
                title="取消忽略，恢复为待处理状态"
                disabled={rowBusy}
                onClick={() => void quickStatus({ status: entry.translation.trim() ? 'translated' : 'untranslated' })}
              >
                <RotateCcw size={15} />
              </button>
            ) : (
              <button className="icon-btn" title="忽略此条（不参与翻译与写回）" disabled={rowBusy} onClick={() => void quickStatus({ status: 'ignored' })}>
                <EyeOff size={15} />
              </button>
            )
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function LibraryPage() {
  const app = useApp();
  const { project, entries, libraryFocus } = app;

  const [statusFilter, setStatusFilter] = useState<LibraryFocusStatus>(libraryFocus?.status ?? 'all');
  const [kindFilter, setKindFilter] = useState<string>('all');
  const [fileFilter, setFileFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [pageNum, setPageNum] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmClear, setConfirmClear] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [rescanBusy, setRescanBusy] = useState(false);

  const pid = project?.id ?? null;

  // 外部跳转（例如从补丁中心“去修正”）带来的筛选
  useEffect(() => {
    if (!libraryFocus) return;
    setStatusFilter(libraryFocus.status);
    setPageNum(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [libraryFocus?.nonce]);

  // 切换项目时重置筛选与选择
  const prevPid = useRef<string | null>(pid);
  useEffect(() => {
    if (prevPid.current !== pid) {
      prevPid.current = pid;
      setStatusFilter('all');
      setKindFilter('all');
      setFileFilter('all');
      setQuery('');
      setPageNum(1);
      setSelected(new Set());
    }
  }, [pid]);

  const base = entries;

  // 选择集合随条目变化裁剪（移除已不存在或已写回的条目）
  useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      const byId = new Map(base.map((e) => [e.id, e]));
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        const e = byId.get(id);
        if (e && !e.applied) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [base]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: base.length, untranslated: 0, translated: 0, reviewed: 0, ignored: 0, applied: 0, live: 0 };
    for (const e of base) {
      c[e.status] = (c[e.status] ?? 0) + 1;
      if (e.applied) c.applied += 1;
      if (e.origin === 'live') c.live += 1;
    }
    return c;
  }, [base]);

  const kindCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of base) m.set(e.kind, (m.get(e.kind) ?? 0) + 1);
    return m;
  }, [base]);

  const files = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of base) m.set(e.file, (m.get(e.file) ?? 0) + 1);
    return Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [base]);

  const kinds = useMemo(() => {
    const present = new Set(base.map((e) => e.kind));
    return KIND_ORDER.filter((k) => present.has(k));
  }, [base]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return base.filter((e) => {
      if (statusFilter === 'live') {
        if (e.origin !== 'live') return false;
      } else if (statusFilter === 'applied') {
        if (!e.applied) return false;
      } else if (statusFilter !== 'all') {
        if (e.status !== statusFilter) return false;
      }
      if (kindFilter !== 'all' && e.kind !== kindFilter) return false;
      if (fileFilter !== 'all' && e.file !== fileFilter) return false;
      if (q) {
        const hay = `${e.source}\n${e.translation}\n${e.speaker ?? ''}\n${e.context ?? ''}\n${e.file}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [base, statusFilter, kindFilter, fileFilter, query]);

  useEffect(() => {
    setPageNum(1);
  }, [statusFilter, kindFilter, fileFilter, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(pageNum, totalPages);
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const selectableFiltered = useMemo(() => filtered.filter((e) => !e.applied).map((e) => e.id), [filtered]);
  const allFilteredSelected = selectableFiltered.length > 0 && selectableFiltered.every((id) => selected.has(id));

  const toggleOne = (id: string, next: boolean) => {
    setSelected((prev) => {
      const s = new Set(prev);
      if (next) s.add(id);
      else s.delete(id);
      return s;
    });
  };

  const toggleSelectFiltered = () => {
    setSelected((prev) => {
      if (allFilteredSelected) return new Set();
      return new Set(selectableFiltered);
    });
  };

  const clearFilters = () => {
    setStatusFilter('all');
    setKindFilter('all');
    setFileFilter('all');
    setQuery('');
  };

  const doBulk = async (patch: { status?: EntryStatus; clearTranslation?: boolean }, successText: string) => {
    const ids = Array.from(selected);
    if (ids.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    const res = await app.bulkUpdate(ids, patch);
    setBulkBusy(false);
    if (!res) return;
    if (res.updated === 0) {
      app.notify('warn', '没有条目被更新', res.skipped > 0 ? '所选条目可能已写回、已忽略或没有译文。' : undefined);
    } else {
      app.notify('success', `${successText}：${res.updated} 条`, res.skipped > 0 ? `另有 ${res.skipped} 条已写回或不满足条件，已跳过。` : undefined);
    }
    if (patch.clearTranslation || patch.status === 'untranslated') {
      setSelected(new Set());
    }
  };

  const startTranslateSelected = () => {
    const ids = Array.from(selected);
    if (ids.length === 0) return;
    setSelected(new Set());
    void app.startTranslate(ids);
  };

  const doRescan = async () => {
    if (rescanBusy) return;
    if (stats.applied > 0) {
      app.notify('warn', '存在已写回的补丁', '请先在补丁中心还原全部补丁，再重新扫描。');
      return;
    }
    setRescanBusy(true);
    await app.rescan();
    setRescanBusy(false);
  };

  if (!project) {
    return (
      <div className="page">
        <PageHeader eyebrow="文本库" title="文本库" subtitle="逐条审校、修改译文，确认无误后再写回游戏文件。" />
        <div className="card">
          <EmptyState
            icon={<BookOpenCheck size={24} />}
            title="尚未选择项目"
            desc="请先创建或选择一个游戏项目。游译会自动识别引擎并提取全部可翻译文本。"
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

  const stats = { ignored: counts.ignored, applied: counts.applied };
  const selectedCount = selected.size;
  const selectedEntries = base.filter((e) => selected.has(e.id));
  const selectedCharCount = selectedEntries.reduce((sum, e) => sum + e.source.length, 0);

  return (
    <div className="page">
      <PageHeader
        eyebrow="文本库"
        title="文本库"
        subtitle="逐条审校原文与译文。修改译文后失焦自动保存；占位符、控制符等受保护片段缺失时会即时提醒。"
        actions={
          <>
            <button className="btn btn-ghost" onClick={() => void doRescan()} disabled={rescanBusy} title="重新扫描游戏目录并继承已有译文">
              {rescanBusy ? <Spinner size={14} /> : <RefreshCw size={15} />}
              重新扫描
            </button>
            <button className="btn btn-primary" onClick={() => app.goto('translate')}>
              <Languages size={15} />
              翻译工作台
            </button>
          </>
        }
      />

      {base.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<SearchX size={24} />}
            title="还没有提取到文本"
            desc="可能是游戏目录选择有误，或当前引擎的文本资源不在受支持的位置。你可以重新扫描，或回到项目页检查项目路径与引擎。"
            actions={
              <>
                <button className="btn btn-primary" onClick={() => void doRescan()} disabled={rescanBusy}>
                  {rescanBusy ? <Spinner size={14} /> : <RefreshCw size={15} />}
                  重新扫描
                </button>
                <button className="btn btn-ghost" onClick={() => app.goto('projects')}>
                  查看项目设置
                </button>
              </>
            }
          />
        </div>
      ) : (
        <>
          <div className="lib-toolbar">
            <div className="filter-tabs" role="tablist" aria-label="按状态筛选">
              {STATUS_TABS.map((t) => (
                <button
                  key={t.id}
                  role="tab"
                  aria-selected={statusFilter === t.id}
                  className={cx('filter-tab', statusFilter === t.id && 'is-active')}
                  onClick={() => setStatusFilter(t.id)}
                >
                  {t.label}
                  <span className="filter-count">{counts[t.id] ?? 0}</span>
                </button>
              ))}
            </div>
            <div className="lib-filters">
              <div className="search-box">
                <Search size={14} />
                <input
                  className="input"
                  placeholder="搜索原文、译文、说话人…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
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
              <select className="select" value={kindFilter} onChange={(e) => setKindFilter(e.target.value)} aria-label="按类型筛选">
                <option value="all">全部类型</option>
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABELS[k]}（{kindCounts.get(k) ?? 0}）
                  </option>
                ))}
              </select>
              <select className="select" value={fileFilter} onChange={(e) => setFileFilter(e.target.value)} aria-label="按文件筛选" style={{ maxWidth: 220 }}>
                <option value="all">全部文件（{files.length}）</option>
                {files.map(([f, n]) => (
                  <option key={f || '__live__'} value={f}>
                    {f ? fileLabel(f) : '实时捕获文本'}（{n}）
                  </option>
                ))}
              </select>
            </div>
          </div>

          {selectedCount > 0 ? (
            <div className="bulk-bar">
              <div className="bulk-info">
                <Check size={15} />
                已选 {selectedCount} 条
                <span style={{ fontWeight: 400, color: 'var(--text-3)', fontSize: 12 }}>· 约 {selectedCharCount} 字符</span>
              </div>
              <div className="bulk-actions">
                <button className="btn btn-sm btn-primary" onClick={startTranslateSelected} disabled={!!app.job?.running} title="使用当前引擎翻译所选条目">
                  <Sparkles size={14} />
                  翻译所选
                </button>
                <button className="btn btn-sm btn-ghost" onClick={() => void doBulk({ status: 'reviewed' }, '已标记为已审校')} disabled={bulkBusy}>
                  <CheckCheck size={14} />
                  标记已审校
                </button>
                <button className="btn btn-sm btn-ghost" onClick={() => void doBulk({ status: 'ignored' }, '已忽略')} disabled={bulkBusy}>
                  <EyeOff size={14} />
                  忽略
                </button>
                <button className="btn btn-sm btn-danger-ghost" onClick={() => setConfirmClear(true)} disabled={bulkBusy}>
                  <Eraser size={14} />
                  清空译文
                </button>
                <button className="btn btn-sm btn-ghost" onClick={() => setSelected(new Set())}>
                  取消选择
                </button>
              </div>
            </div>
          ) : null}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 10, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--text-3)' }}>
              <EngineBadge engine={project.engine} subtle />
              <span>
                筛选结果 <b style={{ color: 'var(--text-2)' }}>{filtered.length}</b> 条 · 已写回 <b style={{ color: 'var(--green)' }}>{stats.applied}</b> 条 · 最近扫描 {relativeTime(project.lastScanAt)}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button className="btn btn-sm btn-ghost" onClick={toggleSelectFiltered} disabled={selectableFiltered.length === 0}>
                <Check size={13} />
                {allFilteredSelected ? '取消全选筛选结果' : `全选筛选结果（${selectableFiltered.length}）`}
              </button>
            </div>
          </div>

          {paged.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={<SearchX size={24} />}
                title="没有符合条件的条目"
                desc="尝试切换状态标签、更换类型或文件筛选，或清空搜索关键词。"
                actions={
                  <button className="btn btn-ghost" onClick={clearFilters}>
                    清除全部筛选
                  </button>
                }
              />
            </div>
          ) : (
            <div className="entry-list">
              {paged.map((e) => (
                <EntryRow
                  key={e.id}
                  entry={e}
                  engine={project.engine}
                  selected={selected.has(e.id)}
                  onToggle={toggleOne}
                  app={app}
                />
              ))}
            </div>
          )}

          <div className="pager">
            <div className="pager-info">
              {filtered.length === 0
                ? '共 0 条'
                : `显示第 ${(page - 1) * PAGE_SIZE + 1}–${Math.min(filtered.length, page * PAGE_SIZE)} 条，共 ${filtered.length} 条 · 第 ${page} / ${totalPages} 页`}
            </div>
            <div className="pager-btns">
              <button className="btn btn-sm btn-ghost" disabled={page <= 1} onClick={() => setPageNum((p) => Math.max(1, p - 1))}>
                <ChevronLeft size={14} />
                上一页
              </button>
              <button className="btn btn-sm btn-ghost" disabled={page >= totalPages} onClick={() => setPageNum((p) => Math.min(totalPages, p + 1))}>
                下一页
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirmClear}
        title={`清空 ${selectedCount} 条译文？`}
        tone="danger"
        confirmLabel="清空译文"
        busy={bulkBusy}
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => {
          setConfirmClear(false);
          void doBulk({ clearTranslation: true }, '已清空译文并重置为未翻译');
        }}
        message={
          <>
            所选条目的译文将被清空，状态重置为 <b>未翻译</b>。已写回的条目会被自动跳过，不受影响。
            <br />
            此操作不会立即影响游戏文件，需要重新翻译并写回补丁才会生效。
          </>
        }
      />

    </div>
  );
}
