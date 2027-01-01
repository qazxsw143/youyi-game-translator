import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import WebSocket from 'ws';
import type {
  LiveEvent,
  LiveMode,
  LiveStatus,
  Project,
  StringEntry,
} from '../shared/types';
import { AppStore } from './store';
import { buildRpgMakerHookScript } from '../core/live/rpgmakerHookScript';
import {
  buildRenpyBridgeScript,
  RENPY_BRIDGE_FILENAME,
  RENPY_LIVE_DIRNAME,
} from '../core/live/renpyBridgeContent';
import {
  mergeXunityTranslations,
  parseXunityLine,
  parseXunityTranslationFile,
} from '../core/live/xunity';
import { compileRenpyProject } from '../core/patcher';
import { findRpgExe } from '../core/rpgmaker';
import { findRenpyExe } from '../core/renpy';
import { findUnityExe } from '../core/unity';
import { syncUnityRuntimeConfig } from './unityRuntime';

export type LiveLogFn = (level: 'info' | 'success' | 'warn' | 'error', message: string) => void;

export interface LiveDeps {
  store: AppStore;
  broadcast: (channel: string, payload: any) => void;
  /** 随应用附带的运行时资源目录（resources/runtime），用于同步 Unity 配置时补齐 TMP 中文字体 */
  bundledRuntimeDir?: string;
  translateEntries: (
    projectId: string,
    entries: StringEntry[],
    onLog: LiveLogFn,
  ) => Promise<{ done: number; failed: number; error?: string; cancelled?: boolean }>;
}

interface Session {
  projectId: string;
  mode?: LiveMode;
  state: LiveStatus['state'];
  detail?: string;
  port?: number;
  endpoint?: string;
  events: LiveEvent[];
  captured: number;
  translated: number;
  failed: number;
  renpyInstalled?: boolean;
  unityDir?: string;
  unityDetected?: boolean;
  unityFile?: string;
  // internals
  ws?: WebSocket;
  child?: ChildProcess;
  cmdSeq: number;
  pending: Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>;
  readyTimer?: NodeJS.Timeout;
  poll?: NodeJS.Timeout;
  offset: number;
  lastCapture?: { text: string; ts: number };
  unityMap?: Map<string, string>;
  unityWriteFile?: string;
  unityDumpFile?: string;
  unityXunityPresent?: boolean;
  unityPending?: Map<string, Promise<string | undefined>>;
  queue: Promise<void>;
}

interface UnityDetect {
  detected: boolean;
  dir?: string;
  dumpFile?: string;
  xunityPlugin: boolean;
  candidates: string[];
}

function defaultMode(project: Project): LiveMode | undefined {
  switch (project.engine) {
    case 'renpy':
      return 'renpy';
    case 'rpgmaker-mv':
    case 'rpgmaker-mz':
      return 'rpgmaker';
    case 'unity':
      return 'unity';
    default:
      return undefined;
  }
}

async function atomicWrite(file: string, content: string): Promise<void> {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${crypto.randomBytes(3).toString('hex')}`;
  await fsp.writeFile(tmp, content, 'utf8');
  await fsp.rename(tmp, file);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class LiveManager {
  private sessions = new Map<string, Session>();
  private unityBridgeBaseUrl = '';

  constructor(private deps: LiveDeps) {}

  private get store(): AppStore {
    return this.deps.store;
  }

  // ---------------- Unity 运行时组件与本地翻译桥 ----------------

  setUnityBridgeBaseUrl(url: string): void {
    this.unityBridgeBaseUrl = url.replace(/\/+$/, '');
  }

  getUnityBridgeBaseUrl(): string {
    return this.unityBridgeBaseUrl;
  }

  getUnityBridgeUrl(): string {
    return this.unityBridgeBaseUrl ? `${this.unityBridgeBaseUrl}/translate` : '';
  }

  /** 向实时挂钩页的事件流追加一条系统消息（用于展示组件下载/安装进度） */
  pushRuntimeEvent(projectId: string, message: string): void {
    try {
      const project = this.store.getProjectById(projectId);
      if (!project) return;
      this.pushEvent(this.getSession(projectId), { type: 'system', message });
    } catch {
      // ignore
    }
  }

  /** 启动时或端口变化时，同步由游译管理的 Unity 项目的 AutoTranslator 配置 */
  async syncUnityBridgeConfigs(): Promise<void> {
    const bridgeUrl = this.getUnityBridgeUrl();
    if (!bridgeUrl) return;
    let projects: Project[] = [];
    try {
      const boot = await this.store.getBootstrap();
      projects = boot.projects.filter((p) => p.engine === 'unity');
    } catch {
      return;
    }
    for (const p of projects) {
      try {
        await syncUnityRuntimeConfig(p.path, {
          languageFrom: p.languageFrom,
          languageTo: p.languageTo,
          bridgeUrl,
          bundledDir: this.deps.bundledRuntimeDir,
        });
      } catch {
        // 单个项目失败不影响其他项目
      }
    }
  }

  private async pickUnityBridgeProject(): Promise<Project | undefined> {
    // 1) 正在监听的 Unity 会话优先
    for (const [projectId, session] of this.sessions) {
      if (session.mode !== 'unity' || session.state !== 'running') continue;
      const project = this.store.getProjectById(projectId);
      if (project) return project;
    }
    // 2) 当前激活的 Unity 项目
    try {
      const boot = await this.store.getBootstrap();
      const active = boot.projects.find((p) => p.id === boot.activeProjectId && p.engine === 'unity');
      if (active) return active;
      // 3) 其他 Unity 项目中已安装游译运行时的第一个
      const unityProjects = boot.projects.filter((p) => p.engine === 'unity');
      if (unityProjects.length === 1) return unityProjects[0];
      for (const p of unityProjects) {
        for (const rel of [
          ['AutoTranslator', '.yuyi-runtime.json'],
          ['BepInEx', '.yuyi-runtime.json'],
        ]) {
          try {
            const raw = await fsp.readFile(path.join(p.path, ...rel), 'utf8');
            if (JSON.parse(raw)?.schema === 1) return p;
          } catch {
            // 尝试下一个位置
          }
        }
      }
      return unityProjects[0];
    } catch {
      return undefined;
    }
  }

  private async ensureUnitySessionFiles(session: Session, project: Project): Promise<boolean> {
    if (session.unityWriteFile && session.unityMap) return true;
    const info = await this.detectUnity(project);
    if (!info.detected || !info.dir) return false;
    const writeFile = path.join(info.dir, `yuyi_${project.languageTo}.txt`);
    let existing = '';
    try {
      existing = await fsp.readFile(writeFile, 'utf8');
    } catch {
      existing = '';
    }
    session.unityDir = info.dir;
    session.unityDetected = true;
    session.unityXunityPresent = info.xunityPlugin;
    session.unityFile = writeFile;
    session.unityWriteFile = writeFile;
    session.unityDumpFile = session.unityDumpFile ?? info.dumpFile ?? path.join(info.dir, '_AutoGeneratedTranslations.txt');
    session.unityMap = parseXunityTranslationFile(existing);
    return true;
  }

  private async recordUnityTranslation(
    session: Session,
    source: string,
    translation: string,
    live: boolean,
  ): Promise<string> {
    const writeFile = session.unityWriteFile;
    if (!writeFile) return translation;
    let existing = '';
    try {
      existing = await fsp.readFile(writeFile, 'utf8');
    } catch {
      existing = '';
    }
    const merged = mergeXunityTranslations(existing, new Map([[source, translation]]));
    try {
      await atomicWrite(writeFile, merged);
    } catch (err: any) {
      this.pushEvent(session, { type: 'error', message: `写入 XUnity 译文文件失败：${err?.message ?? err}` });
    }
    session.unityMap = parseXunityTranslationFile(merged);
    if (live) {
      this.pushEvent(session, {
        type: 'translated',
        source,
        translation,
        message: '已写入 yuyi 译文文件',
      });
      session.translated += 1;
      this.broadcastStatus(session);
    }
    return translation;
  }

  private async translateUnityCore(
    session: Session,
    project: Project,
    source: string,
    live: boolean,
  ): Promise<string | undefined> {
    if (!source.trim()) return undefined;
    if (!(await this.ensureUnitySessionFiles(session, project))) return undefined;
    const known = session.unityMap?.get(source);
    if (known && known.trim()) return known;
    if (!session.unityPending) session.unityPending = new Map();
    const pending = session.unityPending.get(source);
    if (pending) return pending;
    const task = (async (): Promise<string | undefined> => {
      const stillLive = () => live && session.state === 'running';
      if (stillLive()) {
        this.pushEvent(session, { type: 'captured', source, message: '捕获文本' });
        session.captured += 1;
        this.broadcastStatus(session);
      }
      const map = await this.resolveSources(session, project, [{ source, kind: 'ui' }]);
      const translation = map.get(source);
      if (!translation || !translation.trim()) {
        if (stillLive()) {
          session.failed += 1;
          this.broadcastStatus(session);
        }
        return undefined;
      }
      return this.recordUnityTranslation(session, source, translation, stillLive());
    })();
    session.unityPending.set(source, task);
    try {
      return await task;
    } finally {
      session.unityPending.delete(source);
    }
  }

  /**
   * 处理 XUnity CustomTranslate 发来的单条文本：
   * 选择 Unity 项目 → 复用游译引擎翻译 → 写入 yuyi_<语言>.txt 并更新实时事件流。
   */
  async translateUnityText(source: string): Promise<string | undefined> {
    if (!source.trim()) return undefined;
    const project = await this.pickUnityBridgeProject();
    if (!project) return undefined;
    const session = this.getSession(project.id);
    return this.translateUnityCore(session, project, source, session.state === 'running');
  }

  private newSession(projectId: string, mode?: LiveMode): Session {
    return {
      projectId,
      mode,
      state: 'idle',
      events: [],
      captured: 0,
      translated: 0,
      failed: 0,
      cmdSeq: 0,
      pending: new Map(),
      offset: 0,
      queue: Promise.resolve(),
    };
  }

  private getSession(projectId: string): Session {
    const project = this.store.getProjectById(projectId);
    if (!project) throw new Error('项目不存在或已被移除');
    let s = this.sessions.get(projectId);
    if (!s) {
      s = this.newSession(projectId, defaultMode(project));
      this.sessions.set(projectId, s);
    }
    return s;
  }

  private enqueue(projectId: string, task: () => Promise<void>): void {
    const s = this.sessions.get(projectId);
    if (!s) return;
    s.queue = s.queue.then(task).catch((err) => {
      this.pushEvent(s, { type: 'error', message: `实时任务异常：${err?.message ?? err}` });
    });
  }

  private pushEvent(session: Session, partial: Omit<LiveEvent, 'id' | 'ts'>): LiveEvent {
    const event: LiveEvent = {
      id: crypto.randomUUID().slice(0, 12),
      ts: Date.now(),
      ...partial,
    };
    session.events.push(event);
    if (session.events.length > 300) session.events.splice(0, session.events.length - 300);
    this.deps.broadcast('live:event', { projectId: session.projectId, event });
    return event;
  }

  private statusOf(session: Session): LiveStatus {
    return {
      projectId: session.projectId,
      mode: session.mode,
      state: session.state,
      detail: session.detail,
      port: session.port,
      endpoint: session.endpoint,
      events: session.events.slice(),
      captured: session.captured,
      translated: session.translated,
      failed: session.failed,
      renpyInstalled: session.renpyInstalled,
      unityDir: session.unityDir,
      unityDetected: session.unityDetected,
      unityFile: session.unityFile,
    };
  }

  private broadcastStatus(session: Session): void {
    this.deps.broadcast('live:status', this.statusOf(session));
  }

  // ---------------- 能力检测 ----------------

  private async normalizeUnityDir(dir: string): Promise<string | null> {
    try {
      const stat = await fsp.stat(dir);
      if (!stat.isDirectory()) return null;
    } catch {
      return null;
    }
    const base = path.basename(dir).toLowerCase();
    if (base === 'text') return dir;
    try {
      if ((await fsp.stat(path.join(dir, '_AutoGeneratedTranslations.txt'))).isFile()) return dir;
    } catch {
      // ignore
    }
    const textSub = path.join(dir, 'Text');
    try {
      if ((await fsp.stat(textSub)).isDirectory()) return textSub;
    } catch {
      // ignore
    }
    return dir;
  }

  private async detectUnity(project: Project): Promise<UnityDetect> {
    const candidates: string[] = [];
    const bases = [
      path.join(project.path, 'BepInEx', 'Translation'),
      path.join(project.path, 'AutoTranslator', 'Translation'),
      path.join(project.path, 'Translation'),
    ];
    for (const base of bases) {
      try {
        const subs = await fsp.readdir(base, { withFileTypes: true });
        for (const sub of subs) {
          if (!sub.isDirectory()) continue;
          const textDir = path.join(base, sub.name, 'Text');
          try {
            if ((await fsp.stat(textDir)).isDirectory()) candidates.push(textDir);
          } catch {
            // 忽略非标准结构
          }
        }
      } catch {
        // 目录不存在
      }
    }
    let xunityPlugin = false;
    const pluginDirs = [
      path.join(project.path, 'BepInEx', 'plugins'),
      path.join(project.path, 'Mods'),
      path.join(project.path, 'UserLibs'),
    ];
    for (const pluginDir of pluginDirs) {
      if (xunityPlugin) break;
      try {
        const entries = await fsp.readdir(pluginDir, { withFileTypes: true });
        for (const e of entries) {
          if (/xunity/i.test(e.name)) {
            xunityPlugin = true;
            break;
          }
        }
      } catch {
        // 目录不存在
      }
    }
    let dir: string | undefined;
    let manualNormalized: string | null = null;
    if (project.liveDir && project.liveDir.trim()) {
      manualNormalized = await this.normalizeUnityDir(project.liveDir.trim());
    }
    if (manualNormalized) {
      dir = manualNormalized;
      if (!candidates.includes(dir)) candidates.unshift(dir);
    } else if (candidates.length > 0) {
      // 优先选择已有 _AutoGeneratedTranslations.txt 的目录
      let best: { dir: string; mtime: number } | null = null;
      for (const c of candidates) {
        try {
          const st = await fsp.stat(path.join(c, '_AutoGeneratedTranslations.txt'));
          if (!best || st.mtimeMs > best.mtime) best = { dir: c, mtime: st.mtimeMs };
        } catch {
          // ignore
        }
      }
      dir = best?.dir ?? candidates[0];
    }
    return {
      detected: !!dir,
      dir,
      dumpFile: dir ? path.join(dir, '_AutoGeneratedTranslations.txt') : undefined,
      xunityPlugin,
      candidates,
    };
  }

  private async refreshCapabilities(project: Project, session: Session): Promise<void> {
    const active = session.state === 'running' || session.state === 'starting';
    if (session.mode === 'renpy') {
      session.renpyInstalled = await fsp
        .access(path.join(project.path, 'game', RENPY_BRIDGE_FILENAME))
        .then(() => true)
        .catch(() => false);
      if (!active) {
        session.detail = session.renpyInstalled ? '实时桥已安装' : '尚未安装 Ren\u2019Py 实时桥';
      }
    } else if (session.mode === 'unity') {
      const info = await this.detectUnity(project);
      if (!active) {
        if (info.detected && info.dir) {
          session.unityDir = info.dir;
          session.unityDetected = true;
          session.unityFile = path.join(info.dir, `yuyi_${project.languageTo}.txt`);
          session.detail = info.xunityPlugin ? '已发现 XUnity 译文目录' : '已发现译文目录';
        } else {
          session.unityDir = project.liveDir;
          session.unityDetected = false;
          session.unityFile = undefined;
          session.detail = '未检测到 XUnity 译文目录，请按引导安装，或手动选择目录';
        }
      }
    } else if (!active && session.mode === 'rpgmaker') {
      if (!session.detail) session.detail = '准备就绪：启动游戏并挂钩，或附加到已开启调试端口的游戏';
    }
  }

  async getStatus(projectId: string): Promise<LiveStatus> {
    const project = this.store.getProjectById(projectId);
    if (!project) throw new Error('项目不存在或已被移除');
    const session = this.getSession(projectId);
    await this.refreshCapabilities(project, session);
    return this.statusOf(session);
  }

  // ---------------- 统一翻译 ----------------

  private async resolveSources(
    session: Session,
    project: Project,
    items: Array<{ source: string; kind: StringEntry['kind']; speaker?: string }>,
  ): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (items.length === 0) return out;
    const ensured = await this.store.ensureLiveEntries(project.id, items);
    const needed = new Map<string, StringEntry>();
    for (const entry of ensured) {
      if (entry && !entry.translation.trim()) needed.set(entry.id, entry);
    }
    const settings = this.store.getSettings();
    if (needed.size > 0 && settings.liveAutoTranslate) {
      try {
        await this.deps.translateEntries(project.id, [...needed.values()], (level, message) => {
          if (level === 'warn' || level === 'error') {
            this.pushEvent(session, { type: level === 'error' ? 'error' : 'system', message });
          }
        });
      } catch (err: any) {
        this.pushEvent(session, { type: 'error', message: `实时翻译失败：${err?.message ?? err}` });
      }
    }
    const ids = [...new Set(ensured.filter(Boolean).map((e) => e!.id))];
    const fresh = this.store.getEntriesByIds(project.id, ids);
    const byId = new Map(fresh.map((e) => [e.id, e]));
    items.forEach((item, idx) => {
      const entry = ensured[idx];
      if (!entry) return;
      const latest = byId.get(entry.id) ?? entry;
      if (latest.translation.trim()) out.set(item.source, latest.translation);
    });
    return out;
  }

  // ---------------- 启动 / 停止 ----------------

  async start(
    projectId: string,
    args: { mode: LiveMode; port?: number; exePath?: string; attachOnly?: boolean },
  ): Promise<LiveStatus> {
    const project = this.store.getProjectById(projectId);
    if (!project) throw new Error('项目不存在或已被移除');
    const expected = defaultMode(project);
    if (!expected) throw new Error('当前引擎不支持实时挂钩，请使用离线提取与写回流程。');
    if (args.mode !== expected) throw new Error('实时挂钩模式与项目引擎不匹配');
    await this.hardStop(projectId);
    const session = this.newSession(projectId, args.mode);
    session.state = 'starting';
    session.detail = '正在准备实时挂钩…';
    this.sessions.set(projectId, session);
    this.broadcastStatus(session);
    try {
      if (args.mode === 'rpgmaker') {
        await this.startRpgMaker(session, project, args);
      } else if (args.mode === 'renpy') {
        await this.startRenpy(session, project);
      } else if (args.mode === 'unity') {
        await this.startUnity(session, project);
      }
    } catch (err: any) {
      const message = err?.message ?? String(err);
      await this.cleanup(session);
      session.state = 'error';
      session.detail = message;
      this.pushEvent(session, { type: 'error', message });
      this.broadcastStatus(session);
      throw new Error(message);
    }
    return this.statusOf(session);
  }

  private async cleanup(session: Session): Promise<void> {
    if (session.readyTimer) {
      clearTimeout(session.readyTimer);
      session.readyTimer = undefined;
    }
    if (session.poll) {
      clearInterval(session.poll);
      session.poll = undefined;
    }
    const ws = session.ws;
    session.ws = undefined;
    if (ws) {
      for (const p of session.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error('连接已关闭'));
      }
      session.pending.clear();
      ws.removeAllListeners();
      ws.on('error', () => undefined);
      try {
        ws.terminate();
      } catch {
        // ignore
      }
    }
    session.child = undefined;
  }

  private async hardStop(projectId: string): Promise<void> {
    const existing = this.sessions.get(projectId);
    if (existing) await this.cleanup(existing);
  }

  async stop(projectId: string): Promise<LiveStatus> {
    const session = this.getSession(projectId);
    await this.cleanup(session);
    session.state = 'stopped';
    session.detail = '已停止挂钩';
    session.port = undefined;
    session.endpoint = undefined;
    this.pushEvent(session, { type: 'system', message: '已停止挂钩，游戏进程保持运行。' });
    this.broadcastStatus(session);
    return this.statusOf(session);
  }

  async stopAll(): Promise<void> {
    for (const id of [...this.sessions.keys()]) {
      await this.hardStop(id);
    }
  }

  // ---------------- RPG Maker MV / MZ ----------------

  private async isDebugEndpointUp(port: number, timeoutMs = 900): Promise<boolean> {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`, {
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return false;
      const list: any = await res.json();
      return Array.isArray(list) && list.some((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    } catch {
      return false;
    }
  }

  private async waitForPageTarget(
    port: number,
    timeoutMs: number,
    child?: ChildProcess,
  ): Promise<{ wsUrl: string; title?: string; url?: string }> {
    const deadline = Date.now() + timeoutMs;
    let lastErr = '';
    while (Date.now() < deadline) {
      if (child && child.exitCode !== null) {
        throw new Error(`游戏进程在挂钩前退出（退出码 ${child.exitCode}）。请确认可执行文件能正常启动。`);
      }
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/list`, {
          signal: AbortSignal.timeout(1200),
        });
        if (res.ok) {
          const list: any = await res.json();
          if (Array.isArray(list)) {
            const page = list.find(
              (t) => t && t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string',
            );
            if (page) return { wsUrl: page.webSocketDebuggerUrl, title: page.title, url: page.url };
          }
        }
      } catch (err: any) {
        lastErr = err?.message ?? String(err);
      }
      await delay(450);
    }
    throw new Error(
      `等待游戏调试端口 ${port} 超时（${Math.round(timeoutMs / 1000)} 秒）${lastErr ? `：${lastErr}` : ''}。请确认游戏为 RPG Maker MV/MZ（NW.js），且未被其它调试器占用。`,
    );
  }

  private async findRpgExePath(project: Project, override?: string): Promise<string | undefined> {
    if (override && override.trim()) return override.trim();
    if (project.exePath) {
      try {
        await fsp.access(project.exePath);
        return project.exePath;
      } catch {
        // 回退到自动查找
      }
    }
    if (project.engine === 'rpgmaker-mv' || project.engine === 'rpgmaker-mz') {
      return findRpgExe(project.path);
    }
    return undefined;
  }

  private async startRpgMaker(
    session: Session,
    project: Project,
    args: { port?: number; exePath?: string; attachOnly?: boolean },
  ): Promise<void> {
    const port = Math.min(65535, Math.max(1024, Math.round(Number(args.port) || 9222)));
    session.port = port;
    session.endpoint = `http://127.0.0.1:${port}`;
    const endpointUp = await this.isDebugEndpointUp(port);
    let child: ChildProcess | undefined;

    if (!endpointUp) {
      if (args.attachOnly) {
        throw new Error(
          `未发现运行中的调试端口 ${port}。请先以 --remote-debugging-port=${port} --remote-allow-origins=* 启动游戏，再点击“附加”。`,
        );
      }
      const exe = await this.findRpgExePath(project, args.exePath);
      if (!exe) {
        throw new Error('未找到游戏可执行文件。请在项目设置或本页填写 Game.exe 路径。');
      }
      try {
        await fsp.access(exe);
      } catch {
        throw new Error(`可执行文件不存在：${exe}`);
      }
      const cwd = path.dirname(exe);
      this.pushEvent(session, {
        type: 'system',
        message: `正在启动游戏并开启 Chromium 调试端口 ${port}：${path.basename(exe)}`,
      });
      child = spawn(exe, [`--remote-debugging-port=${port}`, '--remote-allow-origins=*'], {
        cwd,
        stdio: 'ignore',
        windowsHide: false,
      });
      session.child = child;
      child.on('error', (err) => {
        this.pushEvent(session, { type: 'error', message: `启动游戏失败：${err.message}` });
      });
      await this.waitForPageTarget(port, 30000, child);
    } else {
      this.pushEvent(session, {
        type: 'system',
        message: `检测到端口 ${port} 已有可调试的游戏页面，直接附加。`,
      });
    }

    const target = await this.waitForPageTarget(port, 8000, child);
    const ws = new WebSocket(target.wsUrl, {
      perMessageDeflate: false,
      maxPayload: 32 * 1024 * 1024,
      handshakeTimeout: 8000,
    });
    session.ws = ws;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('连接游戏调试端口超时')), 9000);
      ws.once('open', () => {
        clearTimeout(timer);
        resolve();
      });
      ws.once('error', (err) => {
        clearTimeout(timer);
        reject(
          new Error(
            `无法连接游戏调试端口：${err.message}。若为附加模式，请确认启动参数包含 --remote-allow-origins=*。`,
          ),
        );
      });
    });

    ws.on('message', (data) => {
      let msg: any;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (typeof msg.id === 'number') {
        const pending = session.pending.get(msg.id);
        if (pending) {
          clearTimeout(pending.timer);
          session.pending.delete(msg.id);
          if (msg.error) pending.reject(new Error(msg.error.message ?? 'DevTools 命令失败'));
          else pending.resolve(msg.result);
        }
        return;
      }
      if (msg.method === 'Runtime.bindingCalled' && msg.params?.name === '__yuyiSend') {
        this.onRpgBinding(session, msg.params.payload);
      }
    });
    ws.on('close', () => {
      if (session.ws !== ws) return;
      session.ws = undefined;
      if (session.readyTimer) clearTimeout(session.readyTimer);
      if (session.state === 'running' || session.state === 'starting') {
        session.state = 'stopped';
        session.detail = '游戏已退出或调试连接已断开';
        this.pushEvent(session, { type: 'system', message: '与游戏的调试连接已断开（游戏可能已退出）。' });
        if (session.poll) {
          clearInterval(session.poll);
          session.poll = undefined;
        }
        this.broadcastStatus(session);
      }
    });

    await this.cdpSend(session, 'Runtime.enable');
    await this.cdpSend(session, 'Page.enable');
    await this.cdpSend(session, 'Runtime.addBinding', { name: '__yuyiSend' });
    const hookScript = buildRpgMakerHookScript();
    await this.cdpSend(session, 'Page.addScriptToEvaluateOnNewDocument', { source: hookScript });
    await this.cdpEval(session, hookScript);
    session.detail = '已注入挂钩，等待游戏脚本加载…';
    this.pushEvent(session, {
      type: 'system',
      message: '挂钩脚本已注入。等待 RPG Maker 场景加载；首次出现的对话会短暂等待译文（最多约 4 秒）。',
    });
    this.broadcastStatus(session);

    session.readyTimer = setTimeout(() => {
      if (session.state !== 'starting') return;
      session.state = 'error';
      session.detail = '等待游戏就绪超时';
      this.pushEvent(session, {
        type: 'error',
        message:
          '注入成功，但 20 秒内没有收到 RPG Maker 的就绪信号。请确认游戏为 RPG Maker MV/MZ，并且已经进入标题或地图场景；也可以尝试重启游戏。',
      });
      this.broadcastStatus(session);
    }, 20000);
  }

  private async cdpSend(session: Session, method: string, params: Record<string, any> = {}): Promise<any> {
    const ws = session.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) throw new Error('调试连接尚未建立');
    return new Promise((resolve, reject) => {
      const id = ++session.cmdSeq;
      const timer = setTimeout(() => {
        session.pending.delete(id);
        reject(new Error(`DevTools 命令超时：${method}`));
      }, 12000);
      session.pending.set(id, { resolve, reject, timer });
      try {
        ws.send(JSON.stringify({ id, method, params }));
      } catch (err: any) {
        clearTimeout(timer);
        session.pending.delete(id);
        reject(new Error(err?.message ?? '发送 DevTools 命令失败'));
      }
    });
  }

  private async cdpEval(session: Session, expression: string): Promise<any> {
    const res = await this.cdpSend(session, 'Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: false,
    });
    if (res?.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || '页面脚本执行失败');
    }
    return res?.result?.value;
  }

  private onRpgBinding(session: Session, payload: string): void {
    let msg: any;
    try {
      msg = JSON.parse(payload);
    } catch {
      return;
    }
    if (msg.type === 'ready') {
      if (session.readyTimer) {
        clearTimeout(session.readyTimer);
        session.readyTimer = undefined;
      }
      session.state = 'running';
      session.detail = `${msg.engine || 'RPG Maker'} · 实时挂钩已就绪`;
      this.pushEvent(session, {
        type: 'ready',
        message: `挂钩就绪：${msg.engine || 'RPG Maker'}。进入游戏对话后将自动捕获并翻译。`,
        engine: msg.engine,
      });
      this.broadcastStatus(session);
      return;
    }
    if (msg.type === 'error') {
      this.pushEvent(session, { type: 'error', message: `游戏内挂钩异常：${msg.message ?? '未知错误'}` });
      return;
    }
    if (msg.type === 'dialogue') {
      this.enqueue(session.projectId, () => this.handleRpgDialogue(session, msg));
    }
  }

  private async handleRpgDialogue(session: Session, msg: any): Promise<void> {
    if (session.ws === undefined) return; // 会话已停止
    const project = this.store.getProjectById(session.projectId);
    if (!project) return;
    const lines: string[] = Array.isArray(msg.lines) && msg.lines.length > 0
      ? msg.lines.map(String)
      : String(msg.text ?? '').split('\n');
    const choices: string[] = Array.isArray(msg.choices) ? msg.choices.map(String) : [];
    const speaker: string = typeof msg.speaker === 'string' ? msg.speaker : '';
    const fullText = lines.join('\n');
    const id = String(msg.id ?? '');
    if (!id || !fullText.trim()) return;

    this.pushEvent(session, {
      type: 'captured',
      source: fullText,
      speaker: speaker || undefined,
      choices: choices.length > 0 ? choices : undefined,
      message: '捕获对话',
    });
    session.captured += 1;
    this.broadcastStatus(session);

    const items: Array<{ source: string; kind: StringEntry['kind']; speaker?: string }> = [];
    for (const line of lines) if (line.trim()) items.push({ source: line, kind: 'dialogue', speaker: speaker || undefined });
    for (const c of choices) if (c.trim()) items.push({ source: c, kind: 'choice', speaker: speaker || undefined });
    if (speaker.trim()) items.push({ source: speaker, kind: 'name' });

    const map = await this.resolveSources(session, project, items);
    if (session.ws === undefined) return;

    const outLines = lines.map((line) => map.get(line) ?? line);
    const outChoices = choices.map((c) => map.get(c) ?? c);
    const outSpeaker = speaker ? map.get(speaker) ?? speaker : '';
    const hasAny = items.some((it) => map.has(it.source));
    if (hasAny) {
      const payload = {
        text: outLines.join('\n'),
        lines: outLines,
        choices: outChoices,
        ...(speaker ? { speaker: outSpeaker } : {}),
      };
      try {
        await this.cdpEval(
          session,
          `window.__yuyiDeliver && window.__yuyiDeliver(${JSON.stringify(id)}, ${JSON.stringify(JSON.stringify(payload))})`,
        );
      } catch {
        // 游戏在等待期间关闭，缓存仍会在下次注入时失效（页面已销毁），无需处理
      }
      this.pushEvent(session, {
        type: 'translated',
        source: fullText,
        translation: outLines.join('\n'),
        speaker: outSpeaker || undefined,
        choices: outChoices.length > 0 ? outChoices : undefined,
        message: '已回填译文',
      });
      session.translated += 1;
    } else {
      try {
        await this.cdpEval(session, `window.__yuyiRelease && window.__yuyiRelease(${JSON.stringify(id)})`);
      } catch {
        // ignore
      }
      session.failed += 1;
    }
    this.broadcastStatus(session);
  }

  // ---------------- Ren'Py ----------------

  private async startRenpy(session: Session, project: Project): Promise<void> {
    const gameDir = path.join(project.path, 'game');
    const bridge = path.join(gameDir, RENPY_BRIDGE_FILENAME);
    try {
      await fsp.access(bridge);
    } catch {
      throw new Error('尚未安装 Ren\u2019Py 实时桥。请先点击“安装实时桥”，再开始监听并重启游戏。');
    }
    session.renpyInstalled = true;
    const liveDir = path.join(gameDir, RENPY_LIVE_DIRNAME);
    await fsp.mkdir(liveDir, { recursive: true });
    const captured = path.join(liveDir, 'captured.jsonl');
    try {
      session.offset = (await fsp.stat(captured)).size;
    } catch {
      session.offset = 0;
    }
    session.state = 'running';
    session.detail = '监听中 · Ren\u2019Py 实时桥';
    this.pushEvent(session, {
      type: 'system',
      message:
        '已连接 Ren\u2019Py 实时桥。启动（或重启）游戏后，新出现的对话会发到这里翻译；译文写入缓存，下次出现同一句时直接显示中文。',
    });
    session.poll = setInterval(() => {
      void this.tickRenpy(session, project.id, captured, liveDir);
    }, 500);
    this.broadcastStatus(session);
  }

  private async tickRenpy(session: Session, projectId: string, capturedFile: string, liveDir: string): Promise<void> {
    if (session.poll === undefined) return;
    let size = 0;
    try {
      size = (await fsp.stat(capturedFile)).size;
    } catch {
      return;
    }
    if (size < session.offset) session.offset = 0;
    if (size <= session.offset) return;
    let handle: fsp.FileHandle | undefined;
    try {
      handle = await fsp.open(capturedFile, 'r');
      const length = size - session.offset;
      const buf = Buffer.alloc(length);
      await handle.read(buf, 0, length, session.offset);
      const lastNewline = buf.lastIndexOf(0x0a);
      if (lastNewline < 0) return;
      const chunk = buf.subarray(0, lastNewline + 1).toString('utf8');
      session.offset += lastNewline + 1;
      for (const line of chunk.split('\n')) {
        if (!line.trim()) continue;
        let obj: any;
        try {
          obj = JSON.parse(line);
        } catch {
          continue;
        }
        const text = typeof obj?.text === 'string' ? obj.text : '';
        if (!text.trim()) continue;
        const now = Date.now();
        if (session.lastCapture && session.lastCapture.text === text && now - session.lastCapture.ts < 1300) continue;
        session.lastCapture = { text, ts: now };
        this.enqueue(projectId, () => this.handleRenpyText(session, projectId, text, liveDir));
      }
    } catch (err: any) {
      this.pushEvent(session, { type: 'error', message: `读取 Ren\u2019Py 捕获文件失败：${err?.message ?? err}` });
    } finally {
      await handle?.close().catch(() => undefined);
    }
  }

  private async handleRenpyText(session: Session, projectId: string, text: string, liveDir: string): Promise<void> {
    if (session.poll === undefined) return;
    const project = this.store.getProjectById(projectId);
    if (!project) return;
    this.pushEvent(session, { type: 'captured', source: text, message: '捕获文本' });
    session.captured += 1;
    this.broadcastStatus(session);
    const map = await this.resolveSources(session, project, [{ source: text, kind: 'dialogue' }]);
    const translation = map.get(text);
    if (!translation) {
      session.failed += 1;
      this.broadcastStatus(session);
      return;
    }
    if (session.poll === undefined) return;
    const cachePath = path.join(liveDir, 'cache.json');
    let cache: Record<string, string> = {};
    try {
      const raw = JSON.parse(await fsp.readFile(cachePath, 'utf8'));
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) cache = raw;
    } catch {
      cache = {};
    }
    cache[text] = translation;
    try {
      await atomicWrite(cachePath, JSON.stringify(cache, null, 2));
    } catch (err: any) {
      this.pushEvent(session, { type: 'error', message: `写入 Ren\u2019Py 译文缓存失败：${err?.message ?? err}` });
    }
    this.pushEvent(session, {
      type: 'translated',
      source: text,
      translation,
      message: '已写入缓存（下次显示生效）',
    });
    session.translated += 1;
    this.broadcastStatus(session);
  }

  async installRenpyBridge(projectId: string): Promise<{ ok: boolean; message: string; installed: boolean }> {
    const project = this.store.getProjectById(projectId);
    if (!project) throw new Error('项目不存在或已被移除');
    if (project.engine !== 'renpy') throw new Error('只有 Ren\u2019Py 项目可以安装实时桥');
    const gameDir = path.join(project.path, 'game');
    try {
      if (!(await fsp.stat(gameDir)).isDirectory()) throw new Error('not dir');
    } catch {
      throw new Error('未找到游戏的 game 目录，无法安装实时桥');
    }
    await atomicWrite(path.join(gameDir, RENPY_BRIDGE_FILENAME), buildRenpyBridgeScript());
    try {
      await fsp.rm(path.join(gameDir, 'yuyi_live_bridge.rpyc'), { force: true });
    } catch {
      // ignore
    }
    let message = '实时桥已安装到 game/yuyi_live_bridge.rpy。启动或重启游戏后生效；若游戏仅加载 .rpyc，请重新编译脚本。';
    const sdk = (this.store.getSettings().renpySdkPath ?? '').trim();
    if (sdk) {
      const compile = await compileRenpyProject(project.path, sdk);
      if (compile) message = compile.includes('失败') ? `已安装实时桥；${compile}` : '实时桥已安装，并已用 Ren\u2019Py SDK 重新编译，重启游戏即可生效。';
    }
    const session = this.getSession(projectId);
    session.renpyInstalled = true;
    if (session.mode === 'renpy' && session.poll === undefined) session.detail = '实时桥已安装';
    this.broadcastStatus(session);
    return { ok: true, message, installed: true };
  }

  async uninstallRenpyBridge(projectId: string): Promise<{ ok: boolean; message: string; installed: boolean }> {
    const project = this.store.getProjectById(projectId);
    if (!project) throw new Error('项目不存在或已被移除');
    if (project.engine !== 'renpy') throw new Error('当前项目不是 Ren\u2019Py 项目');
    const session = this.getSession(projectId);
    if (session.mode === 'renpy' && session.poll !== undefined) {
      await this.cleanup(session);
      session.state = 'stopped';
      session.detail = '已停止挂钩';
    }
    const gameDir = path.join(project.path, 'game');
    try {
      await fsp.rm(path.join(gameDir, RENPY_BRIDGE_FILENAME), { force: true });
      await fsp.rm(path.join(gameDir, 'yuyi_live_bridge.rpyc'), { force: true });
      await fsp.rm(path.join(gameDir, RENPY_LIVE_DIRNAME), { recursive: true, force: true });
    } catch (err: any) {
      throw new Error(`卸载实时桥失败：${err?.message ?? err}`);
    }
    session.renpyInstalled = false;
    if (session.mode === 'renpy') session.detail = '尚未安装 Ren\u2019Py 实时桥';
    this.pushEvent(session, { type: 'system', message: '已卸载 Ren\u2019Py 实时桥并清除缓存，重启游戏后恢复原文。' });
    this.broadcastStatus(session);
    return { ok: true, message: '已卸载实时桥并清除缓存，重启游戏后恢复原文。', installed: false };
  }

  // ---------------- Unity / XUnity.AutoTranslator ----------------

  private async startUnity(session: Session, project: Project): Promise<void> {
    const info = await this.detectUnity(project);
    if (!info.detected || !info.dir) {
      throw new Error(
        '未检测到 XUnity.AutoTranslator 的译文目录。请在「运行时组件」点击“一键安装运行时组件”（自动部署加载器与 XUnity.AutoTranslator 并写入配置），或手动选择译文目录。',
      );
    }
    const dir = info.dir;
    session.unityDir = dir;
    session.unityDetected = true;
    session.unityXunityPresent = info.xunityPlugin;
    const writeFile = path.join(dir, `yuyi_${project.languageTo}.txt`);
    session.unityFile = writeFile;
    session.unityWriteFile = writeFile;
    session.unityDumpFile = info.dumpFile ?? path.join(dir, '_AutoGeneratedTranslations.txt');
    let existing = '';
    try {
      existing = await fsp.readFile(writeFile, 'utf8');
    } catch {
      existing = '';
    }
    session.unityMap = parseXunityTranslationFile(existing);
    let dumpSize = 0;
    try {
      dumpSize = (await fsp.stat(session.unityDumpFile)).size;
    } catch {
      dumpSize = 0;
    }
    session.offset = dumpSize;
    session.state = 'running';
    session.detail = '监听中 · XUnity.AutoTranslator';
    this.pushEvent(session, {
      type: 'system',
      message: `已连接 XUnity 译文目录：${dir}`,
    });
    this.pushEvent(session, {
      type: 'system',
      message: dumpSize > 0
        ? `发现已有捕获文件（${(dumpSize / 1024).toFixed(1)} KB）。将只处理开始监听后新捕获的文本，译文写入 ${path.basename(writeFile)}；重启游戏或重载译文后生效。`
        : `等待游戏写入 _AutoGeneratedTranslations.txt。请启动游戏并浏览对话，使 XUnity 自动捕获文本；译文将写入 ${path.basename(writeFile)}。`,
    });
    session.poll = setInterval(() => {
      void this.tickUnity(session);
    }, 650);
    this.broadcastStatus(session);
  }

  private async tickUnity(session: Session): Promise<void> {
    if (session.poll === undefined) return;
    const dump = session.unityDumpFile;
    const projectId = session.projectId;
    if (!dump) return;
    let size = 0;
    try {
      size = (await fsp.stat(dump)).size;
    } catch {
      return;
    }
    if (size < session.offset) session.offset = 0;
    if (size <= session.offset) return;
    let handle: fsp.FileHandle | undefined;
    try {
      handle = await fsp.open(dump, 'r');
      const length = size - session.offset;
      const buf = Buffer.alloc(length);
      await handle.read(buf, 0, length, session.offset);
      const lastNewline = buf.lastIndexOf(0x0a);
      if (lastNewline < 0) return;
      const chunk = buf.subarray(0, lastNewline + 1).toString('utf8');
      session.offset += lastNewline + 1;
      for (const line of chunk.split('\n')) {
        const parsed = parseXunityLine(line);
        if (!parsed || !parsed.source.trim()) continue;
        const source = parsed.source;
        this.enqueue(projectId, () => this.handleUnityLine(session, projectId, source));
      }
    } catch (err: any) {
      this.pushEvent(session, { type: 'error', message: `读取 XUnity 捕获文件失败：${err?.message ?? err}` });
    } finally {
      await handle?.close().catch(() => undefined);
    }
  }

  private async handleUnityLine(session: Session, projectId: string, source: string): Promise<void> {
    if (session.poll === undefined) return;
    if (session.unityMap?.has(source) && session.unityMap.get(source)?.trim()) {
      return; // 已有译文（含翻译桥刚写入的缓存），XUnity 再次写入时无需重复处理
    }
    const project = this.store.getProjectById(projectId);
    if (!project) return;
    await this.translateUnityCore(session, project, source, true);
  }

  async updateUnityDir(projectId: string, dir: string): Promise<LiveStatus> {
    const project = this.store.getProjectById(projectId);
    if (!project) throw new Error('项目不存在或已被移除');
    await this.store.updateProject(projectId, { liveDir: dir });
    const session = this.getSession(projectId);
    if (session.state !== 'running') {
      const updated = this.store.getProjectById(projectId)!;
      await this.refreshCapabilities(updated, session);
      this.broadcastStatus(session);
    }
    return this.statusOf(session);
  }
}
