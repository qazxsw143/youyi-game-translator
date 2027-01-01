import type {
  AppInfo,
  ApplyResult,
  BootstrapData,
  EntryStatus,
  GlossaryTerm,
  LiveMode,
  LiveStatus,
  PatchPlanData,
  PreviewResult,
  Project,
  Settings,
  StringEntry,
  TranslateEvent,
  TranslateResult,
  UnityBridgeInfo,
  UnityRuntimeStatus,
} from './types';
import type { DemoKind } from '../core/demo';

export interface EngineTestResult {
  ok: boolean;
  translated?: string;
  error?: string;
  latencyMs: number;
}

export interface YouyiApi {
  getBootstrap(): Promise<BootstrapData>;
  selectGameFolder(): Promise<PreviewResult | null>;
  selectGameExe(): Promise<PreviewResult | null>;
  selectDirectory(title?: string): Promise<string | null>;
  selectFile(title?: string, extensions?: string[]): Promise<string | null>;
  previewPath(targetPath: string): Promise<PreviewResult>;
  createProject(input: { path: string; name: string; exePath?: string }): Promise<{ project: Project; entries: StringEntry[] }>;
  importDemos(kind?: DemoKind): Promise<{ projects: Project[]; activeProjectId: string; entries: StringEntry[] }>;
  activateProject(id: string): Promise<{ entries: StringEntry[] }>;
  rescanProject(id: string): Promise<{ project: Project; entries: StringEntry[] }>;
  removeProject(id: string): Promise<BootstrapData>;
  updateProject(
    id: string,
    patch: Partial<Pick<Project, 'name' | 'exePath' | 'languageFrom' | 'languageTo' | 'liveDir'>>,
  ): Promise<Project>;
  updateEntry(
    projectId: string,
    entryId: string,
    patch: { translation?: string; status?: EntryStatus },
  ): Promise<StringEntry>;
  bulkUpdateEntries(
    projectId: string,
    ids: string[],
    patch: { status?: EntryStatus; clearTranslation?: boolean },
  ): Promise<{ updated: StringEntry[] }>;
  startTranslation(args: { jobId: string; projectId: string; entryIds: string[] }): Promise<TranslateResult>;
  cancelTranslation(jobId: string): Promise<void>;
  testEngine(args: { engine: Settings['engine']; settings: Settings }): Promise<EngineTestResult>;
  getPatchPlan(projectId: string): Promise<PatchPlanData>;
  applyPatch(projectId: string, opts?: { force?: boolean }): Promise<ApplyResult>;
  restoreBackups(projectId: string): Promise<{ restored: number; files: number; compileMessage?: string }>;
  addGlossary(input: { source: string; target: string; note?: string; caseSensitive?: boolean }): Promise<GlossaryTerm>;
  updateGlossary(
    id: string,
    patch: Partial<Pick<GlossaryTerm, 'source' | 'target' | 'note' | 'caseSensitive'>>,
  ): Promise<GlossaryTerm>;
  deleteGlossary(id: string): Promise<void>;
  importGlossaryCsv(): Promise<{ added: number; updated: number; canceled?: boolean }>;
  saveSettings(settings: Settings): Promise<Settings>;
  liveGetStatus(projectId: string): Promise<LiveStatus>;
  liveStart(args: {
    projectId: string;
    mode: LiveMode;
    port?: number;
    exePath?: string;
    attachOnly?: boolean;
  }): Promise<LiveStatus>;
  liveStop(projectId: string): Promise<LiveStatus>;
  liveInstallRenpy(projectId: string): Promise<{ ok: boolean; message: string; installed: boolean }>;
  liveUninstallRenpy(projectId: string): Promise<{ ok: boolean; message: string; installed: boolean }>;
  liveChooseUnityDir(projectId: string): Promise<{ canceled: boolean; status?: LiveStatus }>;
  liveUnityRuntime(projectId: string): Promise<UnityRuntimeStatus>;
  liveUnityInstallRuntime(projectId: string): Promise<UnityRuntimeStatus>;
  liveUnityUninstallRuntime(projectId: string): Promise<UnityRuntimeStatus>;
  liveUnityBridgeInfo(): Promise<UnityBridgeInfo>;
  openPath(targetPath: string): Promise<void>;
  openExternal(url: string): Promise<void>;
  openDataDir(): Promise<void>;
  getAppInfo(): Promise<AppInfo>;
  onTranslateEvent(cb: (event: TranslateEvent) => void): () => void;
  onLiveEvent(cb: (payload: { projectId: string; event: import('./types').LiveEvent }) => void): () => void;
  onLiveStatus(cb: (status: LiveStatus) => void): () => void;
  windowControl(action: 'minimize' | 'maximize' | 'close'): void;
  isMaximized(): Promise<boolean>;
  onWindowMaximized(cb: (maximized: boolean) => void): () => void;
}
