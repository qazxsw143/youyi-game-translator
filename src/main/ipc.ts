import { app, dialog, ipcMain, shell, type BrowserWindow } from 'electron';
import path from 'node:path';
import {
  DEFAULT_SETTINGS,
  type AppInfo,
  type ApplyResult,
  type BootstrapData,
  type EntryStatus,
  type GlossaryTerm,
  type LiveMode,
  type LiveStatus,
  type PatchPlanData,
  type PreviewResult,
  type Project,
  type Settings,
  type StringEntry,
  type TranslateEvent,
  type TranslateResult,
  type UnityBridgeInfo,
  type UnityRuntimeStatus,
} from '../shared/types';
import type { EngineTestResult } from '../shared/api';
import { AppStore } from './store';
import { LiveManager } from './live';
import { UnityBridgeServer } from './unityBridgeServer';
import { detectUnityRuntime, installUnityRuntime, uninstallUnityRuntime } from './unityRuntime';
import { detectGame } from '../core/detect';
import { demoTranslateText, type DemoKind } from '../core/demo';
import { runTranslation } from '../core/translate/service';
import {
  translateDeepLBatch,
  translateDemoBatch,
  translateGoogleItem,
  translateLibreItem,
  translateOpenAIBatch,
} from '../core/translate/engines';
import { translateBaiduBatch } from '../core/translate/baidu';
import { translateOfflineBatch } from '../core/translate/offline';
import type { BatchOptions } from '../core/translate/types';

export interface IpcRuntime {
  liveManager: LiveManager;
  stopAll(): Promise<void>;
}

async function toPreview(inputPath: string): Promise<PreviewResult> {
  const det = await detectGame(inputPath);
  return {
    path: det.path,
    suggestedName: det.suggestedName,
    engine: det.engine,
    engineDetail: det.engineDetail,
    exePath: det.exePath,
    hint: det.hint,
  };
}

/** 随应用附带的运行时资源目录（兼容版 XUnity 压缩包、TMP 中文字体等） */
function bundledRuntimeDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'runtime')
    : path.join(app.getAppPath(), 'resources', 'runtime');
}

/** 随应用附带的离线神经翻译模型目录（OPUS-MT 量化 ONNX 模型） */
function offlineModelsDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'models')
    : path.join(app.getAppPath(), 'resources', 'models');
}

export function registerIpcHandlers(store: AppStore, getWindow: () => BrowserWindow | null): IpcRuntime {
  const broadcast = (channel: string, payload: any) => {
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  };

  const liveManager = new LiveManager({
    store,
    broadcast,
    bundledRuntimeDir: bundledRuntimeDir(),
    translateEntries: async (projectId, entries, onLog) => {
      const project = store.getProjectById(projectId);
      if (!project) throw new Error('项目不存在或已被移除');
      const result = await runTranslation({
        project,
        entries,
        settings: store.getSettings(),
        glossary: store.getGlossary(),
        offlineModelDir: offlineModelsDir(),
        includeLive: true,
        onLog,
        onUpdates: async (updates) => {
          await store.applyTranslationUpdates(projectId, updates, { includeLive: true });
        },
      });
      return { done: result.done, failed: result.failed, error: result.error, cancelled: result.cancelled };
    },
  });

  // Unity 本地翻译桥：XUnity 的 CustomTranslate 端点会请求这里，由游译引擎翻译
  const unityBridge = new UnityBridgeServer({
    translate: (text) => liveManager.translateUnityText(text),
    log: (message) => console.warn('[yuyi]', message),
  });
  const unityBridgeReady: Promise<string> = unityBridge
    .start(26588)
    .then(async (port) => {
      const base = `http://127.0.0.1:${port}`;
      liveManager.setUnityBridgeBaseUrl(base);
      await liveManager.syncUnityBridgeConfigs().catch(() => undefined);
      return base;
    })
    .catch((err) => {
      console.warn('[yuyi] Unity 翻译桥启动失败：', err?.message ?? err);
      return '';
    });

  const ensureUnityBridgeBase = async (): Promise<string> => {
    let base = await unityBridgeReady;
    if (!base) {
      try {
        const port = await unityBridge.start(26588);
        base = `http://127.0.0.1:${port}`;
        liveManager.setUnityBridgeBaseUrl(base);
      } catch {
        base = '';
      }
    }
    return base;
  };

  const requireUnityProject = (projectId: string) => {
    const project = store.getProjectById(projectId);
    if (!project) throw new Error('项目不存在或已被移除');
    if (project.engine !== 'unity') throw new Error('仅 Unity 项目支持安装运行时组件');
    return project;
  };

  const jobs = new Map<string, AbortController>();

  ipcMain.handle('app:bootstrap', async (): Promise<BootstrapData> => store.getBootstrap());
  ipcMain.handle('app:info', async (): Promise<AppInfo> => {
    return {
      dataDir: store.dataDir,
      version: store.version,
      examplesDir: store.examplesDir,
      platform: process.platform,
    };
  });

  ipcMain.handle('dialog:gameFolder', async (): Promise<PreviewResult | null> => {
    const win = getWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      title: '选择游戏文件夹',
      properties: ['openDirectory'],
      buttonLabel: '选择此文件夹',
    } as any);
    if (res.canceled || res.filePaths.length === 0) return null;
    return toPreview(res.filePaths[0]);
  });

  ipcMain.handle('dialog:gameExe', async (): Promise<PreviewResult | null> => {
    const win = getWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      title: '选择游戏可执行文件（.exe）',
      properties: ['openFile'],
      filters: [{ name: '游戏程序', extensions: ['exe'] }],
      buttonLabel: '选择',
    } as any);
    if (res.canceled || res.filePaths.length === 0) return null;
    return toPreview(res.filePaths[0]);
  });

  ipcMain.handle('dialog:directory', async (_e, title?: string): Promise<string | null> => {
    const win = getWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      title: title || '选择文件夹',
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: '选择',
    } as any);
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('dialog:file', async (_e, title?: string, extensions?: string[]): Promise<string | null> => {
    const win = getWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      title: title || '选择文件',
      properties: ['openFile'],
      filters: extensions && extensions.length > 0 ? [{ name: '支持的文件', extensions }] : undefined,
      buttonLabel: '选择',
    } as any);
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('project:preview', async (_e, targetPath: string): Promise<PreviewResult> => toPreview(targetPath));

  ipcMain.handle('project:create', async (_e, input: { path: string; name: string; exePath?: string }) => {
    return store.createProject(input);
  });

  ipcMain.handle('project:importDemos', async (_e, kind?: DemoKind) => store.importDemos(kind));

  ipcMain.handle('project:activate', async (_e, id: string) => {
    const entries = await store.activateProject(id);
    return { entries };
  });

  ipcMain.handle('project:rescan', async (_e, id: string) => store.rescanProject(id));

  ipcMain.handle('project:remove', async (_e, id: string) => store.removeProject(id));

  ipcMain.handle('project:update', async (_e, id: string, patch: Partial<Project>) => store.updateProject(id, patch));

  ipcMain.handle(
    'entry:update',
    async (_e, projectId: string, entryId: string, patch: { translation?: string; status?: EntryStatus }) =>
      store.updateEntry(projectId, entryId, patch),
  );

  ipcMain.handle(
    'entry:bulkUpdate',
    async (_e, projectId: string, ids: string[], patch: { status?: EntryStatus; clearTranslation?: boolean }) => {
      const updated = await store.bulkUpdateEntries(projectId, ids, patch);
      return { updated };
    },
  );

  ipcMain.handle(
    'translate:start',
    async (_e, args: { jobId: string; projectId: string; entryIds: string[] }): Promise<TranslateResult> => {
      const { jobId, projectId, entryIds } = args;
      const project = store.getProjectById(projectId);
      if (!project) throw new Error('项目不存在或已被移除');
      if (jobs.has(jobId)) throw new Error('该翻译任务已在运行');
      const all = store.getEntries(projectId);
      const wanted = new Set(entryIds);
      const entries = all.filter((e) => wanted.has(e.id));
      const controller = new AbortController();
      jobs.set(jobId, controller);
      const send = (ev: Omit<TranslateEvent, 'jobId'>) => {
        broadcast('translate:event', { jobId, ...ev } as TranslateEvent);
      };
      const fallbackUsage = { promptTokens: 0, completionTokens: 0, requests: 0 };
      if (entries.length === 0) {
        send({ type: 'log', level: 'warn', message: '没有选中可翻译的条目。' });
        send({ type: 'done', done: 0, total: 0, failed: 0, usage: fallbackUsage });
        jobs.delete(jobId);
        return { ok: true, jobId, done: 0, total: 0, failed: 0, usage: fallbackUsage };
      }
      try {
        send({
          type: 'log',
          level: 'info',
          message: `任务开始：共选中 ${entries.length} 条文本，目标语言 ${project.languageTo}。`,
        });
        const result = await runTranslation({
          project,
          entries,
          settings: store.getSettings(),
          glossary: store.getGlossary(),
          offlineModelDir: offlineModelsDir(),
          signal: controller.signal,
          onLog: (level, message) => send({ type: 'log', level, message }),
          onUpdates: async (updates) => {
            await store.applyTranslationUpdates(projectId, updates);
            send({ type: 'updates', updates });
          },
        });
        send({
          type: 'done',
          done: result.done,
          total: result.total,
          failed: result.failed,
          usage: result.usage,
          error: result.error,
          cancelled: result.cancelled || controller.signal.aborted,
        });
        return {
          ok: !result.error || result.done > 0,
          jobId,
          done: result.done,
          total: result.total,
          failed: result.failed,
          cancelled: result.cancelled || controller.signal.aborted,
          error: result.error,
          usage: result.usage,
        };
      } catch (err: any) {
        const message = err?.message ?? String(err);
        send({ type: 'log', level: 'error', message });
        send({ type: 'done', done: 0, total: entries.length, failed: entries.length, usage: fallbackUsage, error: message });
        return {
          ok: false,
          jobId,
          done: 0,
          total: entries.length,
          failed: entries.length,
          error: message,
          usage: fallbackUsage,
        };
      } finally {
        jobs.delete(jobId);
      }
    },
  );

  ipcMain.handle('translate:cancel', async (_e, jobId: string) => {
    const c = jobs.get(jobId);
    if (c) c.abort();
  });

  ipcMain.handle(
    'engine:test',
    async (_e, args: { engine: Settings['engine']; settings: Settings }): Promise<EngineTestResult> => {
      const started = Date.now();
      const engine = args.engine;
      const raw = args.settings ?? ({} as Settings);
      const settings: Settings = {
        ...DEFAULT_SETTINGS,
        ...raw,
        engines: {
          ...DEFAULT_SETTINGS.engines,
          ...(raw.engines ?? {}),
          openai: { ...DEFAULT_SETTINGS.engines.openai, ...(raw.engines?.openai ?? {}) },
          deepl: { ...DEFAULT_SETTINGS.engines.deepl, ...(raw.engines?.deepl ?? {}) },
          google: { ...DEFAULT_SETTINGS.engines.google, ...(raw.engines?.google ?? {}) },
          libretranslate: { ...DEFAULT_SETTINGS.engines.libretranslate, ...(raw.engines?.libretranslate ?? {}) },
          baidu: { ...DEFAULT_SETTINGS.engines.baidu, ...(raw.engines?.baidu ?? {}) },
          offline: {},
        },
      };
      const sample = 'Hello, adventurer! Welcome to the Silver Lantern Inn.';
      const item = { id: 'test', text: sample, context: 'Engine connection test' };
      const opts: BatchOptions = {
        projectEngine: 'generic',
        sourceLang: 'auto',
        targetLang: 'zh-CN',
        glossary: [],
        settings,
        offlineModelDir: offlineModelsDir(),
        onLog: (level, message) => {
          if (level === 'warn' || level === 'error') console.warn('[yuyi] engine:test', message);
        },
      };
      try {
        let translated: string | undefined;
        if (engine === 'demo') {
          translated = demoTranslateText(sample) ?? '（演示引擎已就绪：正式翻译请配置其它引擎）';
        } else if (engine === 'openai') {
          const res = await translateOpenAIBatch([item], opts);
          translated = res.translations.get('test');
        } else if (engine === 'deepl') {
          const res = await translateDeepLBatch([item], opts);
          translated = res.translations.get('test');
        } else if (engine === 'google') {
          translated = (await translateGoogleItem(item, opts)) ?? undefined;
        } else if (engine === 'libretranslate') {
          translated = (await translateLibreItem(item, opts)) ?? undefined;
        } else if (engine === 'baidu') {
          const res = await translateBaiduBatch([item], opts);
          translated = res.translations.get('test');
        } else if (engine === 'offline') {
          const res = await translateOfflineBatch([item], opts);
          translated = res.translations.get('test');
        } else {
          throw new Error('未知引擎');
        }
        return {
          ok: !!translated,
          translated,
          error: translated ? undefined : '引擎返回了空结果',
          latencyMs: Date.now() - started,
        };
      } catch (err: any) {
        return {
          ok: false,
          error: err?.message ?? String(err),
          latencyMs: Date.now() - started,
        };
      }
    },
  );

  ipcMain.handle('patch:plan', async (_e, projectId: string): Promise<PatchPlanData> => store.getPatchPlan(projectId));
  ipcMain.handle('patch:apply', async (_e, projectId: string, opts?: { force?: boolean }): Promise<ApplyResult> =>
    store.applyPatch(projectId, !!opts?.force),
  );
  ipcMain.handle('patch:restore', async (_e, projectId: string) => store.restoreBackups(projectId));

  ipcMain.handle('glossary:add', async (_e, input: { source: string; target: string; note?: string; caseSensitive?: boolean }) =>
    store.addGlossary(input),
  );
  ipcMain.handle(
    'glossary:update',
    async (_e, id: string, patch: Partial<Pick<GlossaryTerm, 'source' | 'target' | 'note' | 'caseSensitive'>>) =>
      store.updateGlossary(id, patch),
  );
  ipcMain.handle('glossary:delete', async (_e, id: string) => store.deleteGlossary(id));
  ipcMain.handle('glossary:importCsv', async () => {
    const win = getWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      title: '导入术语表 CSV（前两列：原文、译文）',
      properties: ['openFile'],
      filters: [{ name: 'CSV 文件', extensions: ['csv', 'tsv', 'txt'] }],
      buttonLabel: '导入',
    } as any);
    if (res.canceled || res.filePaths.length === 0) return { added: 0, updated: 0, canceled: true };
    const out = await store.importGlossaryCsv(res.filePaths[0]);
    return { ...out };
  });

  ipcMain.handle('settings:save', async (_e, settings: Settings) => store.saveSettings(settings));

  ipcMain.handle('live:status', async (_e, projectId: string): Promise<LiveStatus> => liveManager.getStatus(projectId));
  ipcMain.handle(
    'live:start',
    async (
      _e,
      args: { projectId: string; mode: LiveMode; port?: number; exePath?: string; attachOnly?: boolean },
    ): Promise<LiveStatus> => liveManager.start(args.projectId, args),
  );
  ipcMain.handle('live:stop', async (_e, projectId: string): Promise<LiveStatus> => liveManager.stop(projectId));
  ipcMain.handle('live:installRenpy', async (_e, projectId: string) => liveManager.installRenpyBridge(projectId));
  ipcMain.handle('live:uninstallRenpy', async (_e, projectId: string) => liveManager.uninstallRenpyBridge(projectId));
  ipcMain.handle('live:chooseUnityDir', async (_e, projectId: string) => {
    const win = getWindow();
    const res = await dialog.showOpenDialog(win ?? undefined!, {
      title: '选择 XUnity 译文目录（通常为 AutoTranslator/Translation/<语言>/Text 或 BepInEx/Translation/<语言>/Text）',
      properties: ['openDirectory'],
      buttonLabel: '选择此目录',
    } as any);
    if (res.canceled || res.filePaths.length === 0) return { canceled: true };
    const status = await liveManager.updateUnityDir(projectId, res.filePaths[0]);
    return { canceled: false, status };
  });

  ipcMain.handle('live:unityRuntime', async (_e, projectId: string): Promise<UnityRuntimeStatus> => {
    const project = requireUnityProject(projectId);
    return detectUnityRuntime(project.path, { engineDetail: project.engineDetail });
  });

  ipcMain.handle('live:unityInstallRuntime', async (_e, projectId: string): Promise<UnityRuntimeStatus> => {
    const project = requireUnityProject(projectId);
    const base = await ensureUnityBridgeBase();
    if (!base) throw new Error('本地翻译桥未能启动（端口可能被占用），请重启游译后重试。');
    liveManager.pushRuntimeEvent(projectId, '开始安装 Unity 运行时组件（加载器 + XUnity.AutoTranslator）…');
    try {
      const status = await installUnityRuntime(project.path, {
        languageFrom: project.languageFrom,
        languageTo: project.languageTo,
        bridgeUrl: `${base}/translate`,
        cacheDir: path.join(store.dataDir, 'runtimes'),
        bundledDir: bundledRuntimeDir(),
        onProgress: (message) => liveManager.pushRuntimeEvent(projectId, message),
      });
      liveManager.pushRuntimeEvent(
        projectId,
        `运行时组件安装完成：${status.loaderVersion ?? status.requiredLoader} + ${status.xunityVersion ?? status.requiredXunity}`,
      );
      if (status.warning) liveManager.pushRuntimeEvent(projectId, `提示：${status.warning}`);
      await liveManager.getStatus(projectId).catch(() => undefined);
      return status;
    } catch (err: any) {
      const message = err?.message ?? String(err);
      liveManager.pushRuntimeEvent(projectId, `运行时组件安装失败：${message}`);
      throw err;
    }
  });

  ipcMain.handle('live:unityUninstallRuntime', async (_e, projectId: string): Promise<UnityRuntimeStatus> => {
    const project = requireUnityProject(projectId);
    const status = await uninstallUnityRuntime(project.path, { engineDetail: project.engineDetail });
    liveManager.pushRuntimeEvent(projectId, '已卸载 Unity 运行时组件（加载器与 XUnity.AutoTranslator）');
    await liveManager.getStatus(projectId).catch(() => undefined);
    return status;
  });

  ipcMain.handle('live:unityBridgeInfo', async (): Promise<UnityBridgeInfo> => {
    const baseUrl = unityBridge.baseUrl || liveManager.getUnityBridgeBaseUrl();
    return { running: !!unityBridge.port, baseUrl };
  });

  ipcMain.handle('shell:openPath', async (_e, targetPath: string) => {
    const err = await shell.openPath(targetPath);
    if (err) throw new Error(`无法打开：${err}`);
  });
  ipcMain.handle('shell:openExternal', async (_e, url: string) => {
    if (!/^https?:\/\//i.test(url)) throw new Error('仅允许打开 http/https 链接');
    await shell.openExternal(url);
  });
  ipcMain.handle('shell:openDataDir', async () => {
    await shell.openPath(store.dataDir);
  });

  ipcMain.handle('window:isMaximized', async (e) => {
    const win = getWindow();
    return win ? win.isMaximized() : false;
  });

  return {
    liveManager,
    stopAll: async () => {
      for (const c of jobs.values()) c.abort();
      await liveManager.stopAll();
      await unityBridge.stop().catch(() => undefined);
    },
  };
}
