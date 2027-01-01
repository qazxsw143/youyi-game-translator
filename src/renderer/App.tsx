import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  type AppInfo,
  type BootstrapData,
  type EntryStatus,
  type GlossaryTerm,
  type LiveStatus,
  type Settings,
  type StringEntry,
} from '../shared/types';
import type { AppContextValue, JobLog, JobState, LibraryFocus, LibraryFocusStatus, ToastItem, ToastTone } from './context';
import { AppContext } from './context';
import { computeStats, errorText, type PageId } from './lib';
import { Sidebar, TitleBar, Toasts } from './components/shell';
import { LogoMark } from './components/ui';
import DashboardPage from './pages/Dashboard';
import ProjectsPage from './pages/Projects';
import LibraryPage from './pages/Library';
import TranslatePage from './pages/Translate';
import PatchesPage from './pages/Patches';
import LivePage from './pages/Live';
import GlossaryPage from './pages/Glossary';
import SettingsPage from './pages/Settings';

let toastSeq = 0;

function newJobId(): string {
  return `job-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function App() {
  const [boot, setBoot] = useState<BootstrapData | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [page, setPage] = useState<PageId>('dashboard');
  const [glossary, setGlossary] = useState<GlossaryTerm[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [job, setJob] = useState<JobState | null>(null);
  const [liveStatus, setLiveStatusState] = useState<LiveStatus | null>(null);
  const [planVersion, setPlanVersion] = useState(0);
  const [createRequest, setCreateRequest] = useState(0);
  const [libraryFocus, setLibraryFocus] = useState<LibraryFocus | null>(null);
  const [maximized, setMaximized] = useState(false);

  const bootRef = useRef<BootstrapData | null>(null);
  const settingsRef = useRef<Settings>(DEFAULT_SETTINGS);
  const activeIdRef = useRef<string | null>(null);
  const jobRef = useRef<JobState | null>(null);
  const finishRef = useRef<((jobId: string, patch: Partial<JobState>, log?: JobLog) => void) | null>(null);
  const reloadRef = useRef<(() => Promise<void>) | null>(null);

  bootRef.current = boot;
  settingsRef.current = settings;

  const notify = useCallback((tone: ToastTone, message: string, detail?: string) => {
    const id = ++toastSeq;
    setToasts((list) => [...list.slice(-3), { id, tone, message, detail }]);
    window.setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), tone === 'error' ? 8000 : 4500);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  /** 将服务端返回的条目合并进当前项目的条目表，并同步项目统计 */
  const applyEntryUpdates = useCallback((updates: StringEntry[]) => {
    if (updates.length === 0) return;
    setBoot((prev) => {
      if (!prev || !prev.activeProjectId) return prev;
      const active = prev.activeProjectId;
      const map = new Map<string, StringEntry>();
      for (const e of updates) {
        if (e.projectId === active) map.set(e.id, e);
      }
      if (map.size === 0) return prev;
      let changed = false;
      const nextEntries = prev.activeEntries.map((e) => {
        const upd = map.get(e.id);
        if (!upd) return e;
        changed = true;
        return upd;
      });
      if (!changed) return prev;
      const stats = computeStats(nextEntries);
      return {
        ...prev,
        activeEntries: nextEntries,
        projects: prev.projects.map((p) => (p.id === active ? { ...p, stats } : p)),
      };
    });
  }, []);

  const fetchLive = useCallback(async (projectId: string): Promise<LiveStatus | null> => {
    try {
      const st = await window.yuyi.liveGetStatus(projectId);
      if (activeIdRef.current === projectId) setLiveStatusState(st);
      return st;
    } catch {
      return null;
    }
  }, []);

  const reload = useCallback(async () => {
    const b = await window.yuyi.getBootstrap();
    bootRef.current = b;
    activeIdRef.current = b.activeProjectId;
    setBoot(b);
    setGlossary(b.glossary);
    setSettings(b.settings);
    setPlanVersion((v) => v + 1);
    if (b.activeProjectId) {
      await fetchLive(b.activeProjectId);
    } else {
      setLiveStatusState(null);
    }
  }, [fetchLive]);
  reloadRef.current = reload;

  // ---------------- 启动加载 ----------------
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [b, appInfo] = await Promise.all([window.yuyi.getBootstrap(), window.yuyi.getAppInfo()]);
        if (!alive) return;
        bootRef.current = b;
        activeIdRef.current = b.activeProjectId;
        setBoot(b);
        setGlossary(b.glossary);
        setSettings(b.settings);
        setInfo(appInfo);
        if (b.activeProjectId) {
          try {
            const st = await window.yuyi.liveGetStatus(b.activeProjectId);
            if (alive && activeIdRef.current === b.activeProjectId) setLiveStatusState(st);
          } catch {
            // 忽略实时状态读取失败
          }
        }
      } catch (err) {
        if (alive) setFatal(errorText(err));
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // ---------------- 窗口状态 ----------------
  useEffect(() => {
    const off = window.yuyi.onWindowMaximized((m) => setMaximized(m));
    void window.yuyi.isMaximized().then((m) => setMaximized(m)).catch(() => undefined);
    return off;
  }, []);

  // ---------------- 实时挂钩事件订阅 ----------------
  useEffect(() => {
    const offStatus = window.yuyi.onLiveStatus((status) => {
      if (status.projectId === activeIdRef.current) setLiveStatusState(status);
    });
    const offEvent = window.yuyi.onLiveEvent(({ projectId, event }) => {
      if (projectId !== activeIdRef.current) return;
      setLiveStatusState((prev) => {
        if (!prev || prev.projectId !== projectId) return prev;
        if (prev.events.some((e) => e.id === event.id)) return prev;
        const events = [...prev.events, event];
        if (events.length > 300) events.splice(0, events.length - 300);
        return {
          ...prev,
          events,
          captured: prev.captured + (event.type === 'captured' ? 1 : 0),
          translated: prev.translated + (event.type === 'translated' ? 1 : 0),
          failed: prev.failed + (event.type === 'error' ? 1 : 0),
        };
      });
    });
    return () => {
      offStatus();
      offEvent();
    };
  }, []);

  // ---------------- 翻译任务收尾 ----------------
  const finishJob = useCallback(
    (jobId: string, patch: Partial<JobState>, log?: JobLog) => {
      const cur = jobRef.current;
      if (!cur || cur.jobId !== jobId || !cur.running) return;
      const logs = log ? [...cur.logs, log] : cur.logs.slice();
      if (logs.length > 300) logs.splice(0, logs.length - 300);
      const next: JobState = { ...cur, ...patch, running: false, logs, finishedAt: Date.now() };
      jobRef.current = next;
      setJob(next);
      setPlanVersion((v) => v + 1);
      void reloadRef.current?.();
      if (next.cancelled) {
        notify('warn', `翻译已取消，已完成 ${next.done} 条`, next.error || '已完成的译文已保留在文本库。');
      } else if (next.error && next.done === 0) {
        notify('error', '翻译失败', next.error);
      } else if (next.failed > 0) {
        notify('warn', `翻译结束：成功 ${next.done} 条，失败 ${next.failed} 条`, next.error || '请检查失败原因与引擎配置后重试。');
      } else if (next.done > 0) {
        notify('success', `翻译完成，共 ${next.done} 条`, '译文已回填到文本库，可前往审校或写回补丁。');
      } else {
        notify('info', '翻译任务已结束', next.error || '没有产生新的译文。');
      }
    },
    [notify],
  );
  finishRef.current = finishJob;

  // ---------------- 翻译事件订阅 ----------------
  useEffect(() => {
    const off = window.yuyi.onTranslateEvent((ev) => {
      const cur = jobRef.current;
      if (!cur || cur.jobId !== ev.jobId) return;
      if (ev.type === 'log') {
        const logs = [...cur.logs, { ts: Date.now(), level: ev.level ?? 'info', message: ev.message ?? '' }];
        if (logs.length > 300) logs.splice(0, logs.length - 300);
        const next = { ...cur, logs };
        jobRef.current = next;
        setJob(next);
      } else if (ev.type === 'updates') {
        if (ev.updates && ev.updates.length > 0) {
          applyEntryUpdates(ev.updates);
          const next = { ...cur, done: Math.min(cur.total, cur.done + ev.updates.length) };
          jobRef.current = next;
          setJob(next);
        }
      } else if (ev.type === 'done') {
        const failed = ev.failed ?? cur.failed;
        const done = ev.done ?? cur.done;
        const cancelled = !!ev.cancelled;
        let summary: string;
        if (cancelled) summary = `任务已取消：完成 ${done} / ${ev.total ?? cur.total} 条，失败 ${failed} 条。`;
        else if (ev.error && done === 0) summary = `任务失败：${ev.error}`;
        else summary = `任务结束：成功 ${done} 条，失败 ${failed} 条${ev.error ? `（${ev.error}）` : ''}。`;
        finishRef.current?.(cur.jobId, {
          done,
          total: ev.total ?? cur.total,
          failed,
          usage: ev.usage ?? cur.usage,
          error: ev.error,
          cancelled,
        }, {
          ts: Date.now(),
          level: cancelled ? 'warn' : ev.error && done === 0 ? 'error' : failed > 0 || ev.error ? 'warn' : 'success',
          message: summary,
        });
      }
    });
    return off;
  }, [applyEntryUpdates]);

  // ---------------- 上下文动作 ----------------
  const goto = useCallback((next: PageId) => {
    setPage(next);
    const main = document.querySelector('.main');
    if (main) main.scrollTo({ top: 0 });
  }, []);

  const selectProject = useCallback(
    async (id: string) => {
      if (jobRef.current?.running) {
        notify('warn', '翻译任务进行中', '请先等待当前任务完成或取消，再切换项目。');
        return;
      }
      const cur = bootRef.current;
      if (cur && cur.activeProjectId === id) {
        goto('dashboard');
        return;
      }
      activeIdRef.current = id;
      setLiveStatusState(null);
      try {
        await window.yuyi.activateProject(id);
        await reloadRef.current?.();
        const project = bootRef.current?.projects.find((p) => p.id === id);
        if (project) notify('info', `已切换到「${project.name}」`);
      } catch (err) {
        notify('error', '切换项目失败', errorText(err));
      }
    },
    [goto, notify],
  );

  const updateEntry = useCallback(
    async (entryId: string, patch: { translation?: string; status?: EntryStatus }): Promise<StringEntry | null> => {
      const projectId = activeIdRef.current;
      if (!projectId) return null;
      try {
        const updated = await window.yuyi.updateEntry(projectId, entryId, patch);
        applyEntryUpdates([updated]);
        setPlanVersion((v) => v + 1);
        return updated;
      } catch (err) {
        notify('error', '保存条目失败', errorText(err));
        return null;
      }
    },
    [applyEntryUpdates, notify],
  );

  const bulkUpdate = useCallback(
    async (
      ids: string[],
      patch: { status?: EntryStatus; clearTranslation?: boolean },
    ): Promise<{ updated: number; skipped: number } | null> => {
      const projectId = activeIdRef.current;
      if (!projectId || ids.length === 0) return null;
      try {
        const res = await window.yuyi.bulkUpdateEntries(projectId, ids, patch);
        applyEntryUpdates(res.updated);
        setPlanVersion((v) => v + 1);
        return { updated: res.updated.length, skipped: ids.length - res.updated.length };
      } catch (err) {
        notify('error', '批量操作失败', errorText(err));
        return null;
      }
    },
    [applyEntryUpdates, notify],
  );

  const rescan = useCallback(async () => {
    const projectId = activeIdRef.current;
    if (!projectId) return;
    try {
      const res = await window.yuyi.rescanProject(projectId);
      await reloadRef.current?.();
      notify('success', '重新扫描完成', `当前共 ${res.entries.length} 条文本，已保留原有译文。`);
    } catch (err) {
      notify('error', '重新扫描失败', errorText(err));
    }
  }, [notify]);

  const saveSettings = useCallback(
    async (next: Settings): Promise<Settings | null> => {
      try {
        const saved = await window.yuyi.saveSettings(next);
        setSettings(saved);
        settingsRef.current = saved;
        return saved;
      } catch (err) {
        notify('error', '保存设置失败', errorText(err));
        return null;
      }
    },
    [notify],
  );

  const importDemos = useCallback(
    async (kind?: 'starlight' | 'mist-harbor' | 'neon-drift') => {
      try {
        const res = await window.yuyi.importDemos(kind);
        activeIdRef.current = res.activeProjectId;
        await reloadRef.current?.();
        const active = res.projects.find((p) => p.id === res.activeProjectId);
        notify('success', kind ? `已导入示例「${active?.name ?? ''}」` : '示例工程已就绪', active ? `当前项目：${active.name} · ${active.engineDetail}` : undefined);
      } catch (err) {
        notify('error', '导入示例工程失败', errorText(err));
      }
    },
    [notify],
  );

  const startTranslate = useCallback(
    async (ids: string[]) => {
      if (jobRef.current?.running) {
        notify('warn', '已有翻译任务正在进行', '请等待当前任务完成，或先在翻译工作台取消它。');
        goto('translate');
        return;
      }
      const projectId = activeIdRef.current;
      const bootData = bootRef.current;
      if (!projectId || !bootData) {
        notify('warn', '请先选择或创建一个项目');
        return;
      }
      const entryIds = Array.from(new Set(ids));
      if (entryIds.length === 0) {
        notify('warn', '没有选中可翻译的条目', '请先勾选要翻译的文本。');
        return;
      }
      const state: JobState = {
        jobId: newJobId(),
        projectId,
        engine: settingsRef.current.engine,
        running: true,
        total: entryIds.length,
        done: 0,
        failed: 0,
        logs: [{ ts: Date.now(), level: 'info', message: `已提交 ${entryIds.length} 条文本，等待引擎响应…` }],
        usage: { promptTokens: 0, completionTokens: 0, requests: 0 },
        startedAt: Date.now(),
      };
      jobRef.current = state;
      setJob(state);
      setPage('translate');
      const main = document.querySelector('.main');
      if (main) main.scrollTo({ top: 0 });
      try {
        const res = await window.yuyi.startTranslation({ jobId: state.jobId, projectId, entryIds });
        // 正常情况下 done 事件已先到达；这里兜底，防止事件遗漏导致任务一直显示运行中。
        if (jobRef.current?.jobId === state.jobId && jobRef.current.running) {
          finishRef.current?.(state.jobId, {
            done: res.done,
            total: res.total,
            failed: res.failed,
            usage: res.usage,
            error: res.error,
            cancelled: res.cancelled,
          });
        }
      } catch (err) {
        const message = errorText(err);
        finishRef.current?.(state.jobId, { failed: state.total, error: message }, {
          ts: Date.now(),
          level: 'error',
          message: `任务异常：${message}`,
        });
      }
    },
    [goto, notify],
  );

  const cancelTranslate = useCallback(() => {
    const cur = jobRef.current;
    if (!cur || !cur.running) return;
    const logLine: JobLog = { ts: Date.now(), level: 'warn', message: '正在请求取消任务，等待当前批次结束…' };
    const logs: JobLog[] = [...cur.logs, logLine];
    const next: JobState = { ...cur, logs: logs.slice(-300) };
    jobRef.current = next;
    setJob(next);
    void window.yuyi.cancelTranslation(cur.jobId).catch((err) => notify('error', '取消任务失败', errorText(err)));
  }, [notify]);

  const setLiveStatus = useCallback((status: LiveStatus | null) => {
    setLiveStatusState(status);
  }, []);

  const refreshLive = useCallback(async () => {
    const id = activeIdRef.current;
    if (!id) {
      setLiveStatusState(null);
      return;
    }
    await fetchLive(id);
  }, [fetchLive]);

  const bumpPlan = useCallback(() => setPlanVersion((v) => v + 1), []);
  const requestCreateProject = useCallback(() => {
    setPage('projects');
    setCreateRequest((n) => n + 1);
  }, []);

  const gotoLibrary = useCallback(
    (status: LibraryFocusStatus = 'all') => {
      setLibraryFocus({ status, nonce: Date.now() });
      setPage('library');
      const main = document.querySelector('.main');
      if (main) main.scrollTo({ top: 0 });
    },
    [],
  );

  const refreshGlossary = useCallback(async () => {
    try {
      const b = await window.yuyi.getBootstrap();
      setGlossary(b.glossary);
    } catch {
      // 忽略
    }
  }, []);

  const liveStatusFor = useCallback(
    (projectId: string): LiveStatus | null => (liveStatus && liveStatus.projectId === projectId ? liveStatus : null),
    [liveStatus],
  );

  const project = useMemo(() => {
    if (!boot || !boot.activeProjectId) return null;
    return boot.projects.find((p) => p.id === boot.activeProjectId) ?? null;
  }, [boot]);

  const entries = boot?.activeEntries ?? [];
  const pendingCount = useMemo(
    () => entries.filter((e) => e.origin !== 'live' && !e.applied && e.status === 'untranslated').length,
    [entries],
  );
  const appliedCount = useMemo(() => entries.filter((e) => e.applied).length, [entries]);

  const ctx: AppContextValue = {
    ready: !!boot,
    projects: boot?.projects ?? [],
    activeProjectId: boot?.activeProjectId ?? null,
    project,
    entries,
    glossary,
    settings,
    info,
    liveStatus,
    page,
    goto,
    notify,
    reload,
    selectProject,
    updateEntry,
    bulkUpdate,
    rescan,
    saveSettings,
    importDemos,
    job,
    startTranslate,
    cancelTranslate,
    liveStatusFor,
    setLiveStatus,
    refreshLive,
    planVersion,
    bumpPlan,
    createRequest,
    requestCreateProject,
    libraryFocus,
    gotoLibrary,
    refreshGlossary,
  };

  const onWindowControl = useCallback((action: 'minimize' | 'maximize' | 'close') => {
    window.yuyi.windowControl(action);
  }, []);

  if (fatal) {
    return (
      <div className="fatal-screen">
        <div className="fatal-card">
          <h2>启动失败</h2>
          <p>{fatal}</p>
          <p style={{ marginTop: 10, color: 'var(--text-3)' }}>请尝试重启应用；若问题持续，可删除数据目录后重新打开。</p>
        </div>
      </div>
    );
  }

  if (!boot) {
    return (
      <div className="boot-screen">
        <div className="boot-mark">
          <LogoMark size={40} />
          游译
        </div>
        <span className="spinner" style={{ width: 18, height: 18 }} />
        <div>正在载入工作区…</div>
      </div>
    );
  }

  const renderPage = () => {
    switch (page) {
      case 'dashboard':
        return <DashboardPage />;
      case 'projects':
        return <ProjectsPage />;
      case 'library':
        return <LibraryPage />;
      case 'translate':
        return <TranslatePage />;
      case 'patches':
        return <PatchesPage />;
      case 'live':
        return <LivePage />;
      case 'glossary':
        return <GlossaryPage />;
      case 'settings':
        return <SettingsPage />;
      default:
        return <DashboardPage />;
    }
  };

  const liveRunning = !!project && liveStatus?.projectId === project.id && (liveStatus.state === 'running' || liveStatus.state === 'starting');

  return (
    <AppContext.Provider value={ctx}>
      <div className="app-shell">
        <TitleBar version={info?.version ?? '1.0.0'} project={project} maximized={maximized} onControl={onWindowControl} />
        <div className="app-body">
          <Sidebar
            projects={boot.projects}
            project={project}
            page={page}
            entriesCount={entries.length}
            pendingCount={pendingCount}
            appliedCount={appliedCount}
            glossaryCount={glossary.length}
            liveRunning={liveRunning}
            onNavigate={goto}
            onSelectProject={(id) => void selectProject(id)}
          />
          <main className="main">
            <div className="main-inner" key={page}>
              {renderPage()}
            </div>
          </main>
        </div>
        <Toasts items={toasts} onDismiss={dismissToast} />
      </div>
    </AppContext.Provider>
  );
}
