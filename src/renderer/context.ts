import { createContext, useContext } from 'react';
import type {
  AppInfo,
  EntryStatus,
  GlossaryTerm,
  LiveStatus,
  Project,
  Settings,
  StringEntry,
  TranslateUsage,
  TranslationEngineId,
} from '../shared/types';
import type { PageId } from './lib';

export type DemoKind = 'starlight' | 'mist-harbor' | 'neon-drift';

export type ToastTone = 'info' | 'success' | 'warn' | 'error';

export interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
  detail?: string;
}

export interface JobLog {
  ts: number;
  level: 'info' | 'success' | 'warn' | 'error';
  message: string;
}

export interface JobState {
  jobId: string;
  projectId: string;
  engine: TranslationEngineId;
  running: boolean;
  total: number;
  done: number;
  failed: number;
  logs: JobLog[];
  usage: TranslateUsage;
  error?: string;
  cancelled?: boolean;
  startedAt: number;
  finishedAt?: number;
}

export type LibraryFocusStatus = 'all' | EntryStatus | 'applied' | 'live';

export interface LibraryFocus {
  status: LibraryFocusStatus;
  nonce: number;
}

export interface AppContextValue {
  ready: boolean;
  projects: Project[];
  activeProjectId: string | null;
  project: Project | null;
  entries: StringEntry[];
  glossary: GlossaryTerm[];
  settings: Settings;
  info: AppInfo | null;
  liveStatus: LiveStatus | null;
  page: PageId;
  goto(page: PageId): void;
  notify(tone: ToastTone, message: string, detail?: string): void;
  reload(): Promise<void>;
  selectProject(id: string): Promise<void>;
  updateEntry(
    entryId: string,
    patch: { translation?: string; status?: EntryStatus },
  ): Promise<StringEntry | null>;
  bulkUpdate(
    ids: string[],
    patch: { status?: EntryStatus; clearTranslation?: boolean },
  ): Promise<{ updated: number; skipped: number } | null>;
  rescan(): Promise<void>;
  saveSettings(next: Settings): Promise<Settings | null>;
  importDemos(kind?: DemoKind): Promise<void>;
  job: JobState | null;
  startTranslate(ids: string[]): Promise<void>;
  cancelTranslate(): void;
  liveStatusFor(projectId: string): LiveStatus | null;
  setLiveStatus(status: LiveStatus | null): void;
  refreshLive(): Promise<void>;
  planVersion: number;
  bumpPlan(): void;
  createRequest: number;
  requestCreateProject(): void;
  libraryFocus: LibraryFocus | null;
  gotoLibrary(status?: LibraryFocusStatus): void;
  refreshGlossary(): Promise<void>;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('AppContext 尚未初始化');
  return ctx;
}
