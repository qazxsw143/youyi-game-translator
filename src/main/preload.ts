import { contextBridge, ipcRenderer } from 'electron';
import type { YouyiApi } from '../shared/api';
import type { TranslateEvent, LiveEvent, LiveStatus } from '../shared/types';

const api: YouyiApi = {
  getBootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  selectGameFolder: () => ipcRenderer.invoke('dialog:gameFolder'),
  selectGameExe: () => ipcRenderer.invoke('dialog:gameExe'),
  selectDirectory: (title?: string) => ipcRenderer.invoke('dialog:directory', title),
  selectFile: (title?: string, extensions?: string[]) => ipcRenderer.invoke('dialog:file', title, extensions),
  previewPath: (targetPath: string) => ipcRenderer.invoke('project:preview', targetPath),
  createProject: (input) => ipcRenderer.invoke('project:create', input),
  importDemos: (kind) => ipcRenderer.invoke('project:importDemos', kind),
  activateProject: (id: string) => ipcRenderer.invoke('project:activate', id),
  rescanProject: (id: string) => ipcRenderer.invoke('project:rescan', id),
  removeProject: (id: string) => ipcRenderer.invoke('project:remove', id),
  updateProject: (id, patch) => ipcRenderer.invoke('project:update', id, patch),
  updateEntry: (projectId, entryId, patch) => ipcRenderer.invoke('entry:update', projectId, entryId, patch),
  bulkUpdateEntries: (projectId, ids, patch) => ipcRenderer.invoke('entry:bulkUpdate', projectId, ids, patch),
  startTranslation: (args) => ipcRenderer.invoke('translate:start', args),
  cancelTranslation: (jobId: string) => ipcRenderer.invoke('translate:cancel', jobId),
  testEngine: (args) => ipcRenderer.invoke('engine:test', args),
  getPatchPlan: (projectId: string) => ipcRenderer.invoke('patch:plan', projectId),
  applyPatch: (projectId: string, opts) => ipcRenderer.invoke('patch:apply', projectId, opts),
  restoreBackups: (projectId: string) => ipcRenderer.invoke('patch:restore', projectId),
  addGlossary: (input) => ipcRenderer.invoke('glossary:add', input),
  updateGlossary: (id, patch) => ipcRenderer.invoke('glossary:update', id, patch),
  deleteGlossary: (id: string) => ipcRenderer.invoke('glossary:delete', id),
  importGlossaryCsv: () => ipcRenderer.invoke('glossary:importCsv'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  liveGetStatus: (projectId: string) => ipcRenderer.invoke('live:status', projectId),
  liveStart: (args) => ipcRenderer.invoke('live:start', args),
  liveStop: (projectId: string) => ipcRenderer.invoke('live:stop', projectId),
  liveInstallRenpy: (projectId: string) => ipcRenderer.invoke('live:installRenpy', projectId),
  liveUninstallRenpy: (projectId: string) => ipcRenderer.invoke('live:uninstallRenpy', projectId),
  liveChooseUnityDir: (projectId: string) => ipcRenderer.invoke('live:chooseUnityDir', projectId),
  liveUnityRuntime: (projectId: string) => ipcRenderer.invoke('live:unityRuntime', projectId),
  liveUnityInstallRuntime: (projectId: string) => ipcRenderer.invoke('live:unityInstallRuntime', projectId),
  liveUnityUninstallRuntime: (projectId: string) => ipcRenderer.invoke('live:unityUninstallRuntime', projectId),
  liveUnityBridgeInfo: () => ipcRenderer.invoke('live:unityBridgeInfo'),
  openPath: (targetPath: string) => ipcRenderer.invoke('shell:openPath', targetPath),
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),
  openDataDir: () => ipcRenderer.invoke('shell:openDataDir'),
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  onTranslateEvent: (cb: (event: TranslateEvent) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, event: TranslateEvent) => cb(event);
    ipcRenderer.on('translate:event', listener);
    return () => ipcRenderer.removeListener('translate:event', listener);
  },
  onLiveEvent: (cb: (payload: { projectId: string; event: LiveEvent }) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: { projectId: string; event: LiveEvent }) => cb(payload);
    ipcRenderer.on('live:event', listener);
    return () => ipcRenderer.removeListener('live:event', listener);
  },
  onLiveStatus: (cb: (status: LiveStatus) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, status: LiveStatus) => cb(status);
    ipcRenderer.on('live:status', listener);
    return () => ipcRenderer.removeListener('live:status', listener);
  },
  windowControl: (action) => ipcRenderer.send('window:control', action),
  isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  onWindowMaximized: (cb: (maximized: boolean) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, maximized: boolean) => cb(maximized);
    ipcRenderer.on('window:maximized', listener);
    return () => ipcRenderer.removeListener('window:maximized', listener);
  },
};

contextBridge.exposeInMainWorld('yuyi', api);
