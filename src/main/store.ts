import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  DEFAULT_SETTINGS,
  type ApplyResult,
  type BackupRecord,
  type BootstrapData,
  type EngineId,
  type EntryStatus,
  type GlossaryTerm,
  type PatchPlanData,
  type Project,
  type ProjectStats,
  type Settings,
  type SourceLang,
  type StringEntry,
  type TargetLang,
} from '../shared/types';
import {
  buildPatchPlanData,
  applyPatchCore,
  createBackupId,
  restoreBackupsCore,
} from '../core/patcher';
import { detectGame, scanGame } from '../core/detect';
import { finalizeDrafts, shortId } from '../core/fsutil';
import { parseCsv } from '../core/csv';
import { buildSeedMap, DEMO_PROJECTS, type DemoKind } from '../core/demo';

export interface SecretCodec {
  encrypt(plain: string): string;
  decrypt(stored: string): string;
}

interface PersistedState {
  projects: Project[];
  activeProjectId: string | null;
  glossary: GlossaryTerm[];
  settings: any;
}

interface ProjectMeta {
  fileHashes: Record<string, string>;
}

export interface AppStoreOptions {
  dataDir: string;
  examplesDir: string;
  version: string;
  secret: SecretCodec;
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

function defaultStats(): ProjectStats {
  return { files: 0, entries: 0, translated: 0, reviewed: 0, untranslated: 0, ignored: 0, applied: 0 };
}

export class AppStore {
  readonly dataDir: string;
  readonly examplesDir: string;
  readonly version: string;
  private secret: SecretCodec;
  private projects: Project[] = [];
  private activeProjectId: string | null = null;
  private glossary: GlossaryTerm[] = [];
  private settings: Settings = clone(DEFAULT_SETTINGS);
  private entriesByProject = new Map<string, StringEntry[]>();
  private hashesByProject = new Map<string, Record<string, string>>();
  private backupsByProject = new Map<string, BackupRecord[]>();
  private loaded = new Set<string>();
  private writeChains = new Map<string, Promise<void>>();

  constructor(opts: AppStoreOptions) {
    this.dataDir = opts.dataDir;
    this.examplesDir = opts.examplesDir;
    this.version = opts.version;
    this.secret = opts.secret;
  }

  private get stateFile() {
    return path.join(this.dataDir, 'state.json');
  }

  private projectDir(id: string) {
    return path.join(this.dataDir, 'projects', id);
  }

  private backupsDir(id: string) {
    return path.join(this.projectDir(id), 'backups');
  }

  private async atomicWrite(file: string, content: string): Promise<void> {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${crypto.randomBytes(3).toString('hex')}`;
    await fsp.writeFile(tmp, content, 'utf8');
    await fsp.rename(tmp, file);
  }

  private serializeSettings(settings: Settings): any {
    const copy: any = clone(settings);
    const enc = (key: string) => (key ? this.secret.encrypt(key) : '');
    copy.engines.openai.apiKey = enc(copy.engines.openai.apiKey ?? '');
    copy.engines.deepl.apiKey = enc(copy.engines.deepl.apiKey ?? '');
    copy.engines.libretranslate.apiKey = enc(copy.engines.libretranslate.apiKey ?? '');
    copy.engines.baidu.secretKey = enc(copy.engines.baidu.secretKey ?? '');
    return copy;
  }

  private deserializeSettings(raw: any): Settings {
    const out: Settings = clone(DEFAULT_SETTINGS);
    if (!raw || typeof raw !== 'object') return out;
    const dec = (v: any) => {
      if (typeof v !== 'string' || !v) return '';
      try {
        return this.secret.decrypt(v);
      } catch {
        return '';
      }
    };
    out.engine = raw.engine ?? out.engine;
    out.defaultSource = raw.defaultSource ?? out.defaultSource;
    out.defaultTarget = raw.defaultTarget ?? out.defaultTarget;
    out.renpySdkPath = raw.renpySdkPath ?? '';
    out.requestTimeoutMs = Number(raw.requestTimeoutMs) || out.requestTimeoutMs;
    out.liveAutoTranslate = raw.liveAutoTranslate !== false;
    const e = raw.engines ?? {};
    out.engines.openai = {
      baseUrl: typeof e.openai?.baseUrl === 'string' ? e.openai.baseUrl : out.engines.openai.baseUrl,
      apiKey: dec(e.openai?.apiKey),
      model: typeof e.openai?.model === 'string' ? e.openai.model : out.engines.openai.model,
      batchSize: Number(e.openai?.batchSize) || out.engines.openai.batchSize,
    };
    out.engines.deepl = { apiKey: dec(e.deepl?.apiKey) };
    out.engines.google = { enabled: e.google?.enabled !== false };
    out.engines.libretranslate = {
      url: typeof e.libretranslate?.url === 'string' ? e.libretranslate.url : out.engines.libretranslate.url,
      apiKey: dec(e.libretranslate?.apiKey),
    };
    out.engines.baidu = {
      appId: typeof e.baidu?.appId === 'string' ? e.baidu.appId : '',
      secretKey: dec(e.baidu?.secretKey),
    };
    out.engines.offline = {};
    return out;
  }

  async init(): Promise<void> {
    await fsp.mkdir(this.dataDir, { recursive: true });
    let raw: PersistedState | null = null;
    try {
      raw = JSON.parse(await fsp.readFile(this.stateFile, 'utf8'));
    } catch {
      raw = null;
    }
    if (raw) {
      this.projects = Array.isArray(raw.projects) ? raw.projects : [];
      this.activeProjectId = raw.activeProjectId ?? null;
      this.glossary = Array.isArray(raw.glossary) ? raw.glossary : [];
      this.settings = this.deserializeSettings(raw.settings);
    }
    if (!this.projects.some((p) => p.id === this.activeProjectId)) {
      this.activeProjectId = this.projects[0]?.id ?? null;
    }
    if (this.activeProjectId) await this.ensureLoaded(this.activeProjectId);
  }

  private enqueueWrite(key: string, task: () => Promise<void>): Promise<void> {
    const prev = this.writeChains.get(key) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(task);
    this.writeChains.set(key, next);
    return next;
  }

  private persistState(): Promise<void> {
    return this.enqueueWrite('__state__', async () => {
      const payload: PersistedState = {
        projects: this.projects,
        activeProjectId: this.activeProjectId,
        glossary: this.glossary,
        settings: this.serializeSettings(this.settings),
      };
      await this.atomicWrite(this.stateFile, JSON.stringify(payload, null, 2));
    });
  }

  private persistEntries(projectId: string): Promise<void> {
    const entries = this.entriesByProject.get(projectId) ?? [];
    return this.enqueueWrite(`entries:${projectId}`, async () => {
      await this.atomicWrite(path.join(this.projectDir(projectId), 'entries.json'), JSON.stringify(entries, null, 2));
    });
  }

  private persistMeta(projectId: string): Promise<void> {
    const meta: ProjectMeta = { fileHashes: this.hashesByProject.get(projectId) ?? {} };
    return this.enqueueWrite(`meta:${projectId}`, async () => {
      await this.atomicWrite(path.join(this.projectDir(projectId), 'meta.json'), JSON.stringify(meta, null, 2));
    });
  }

  private async ensureLoaded(projectId: string): Promise<void> {
    if (this.loaded.has(projectId)) return;
    const dir = this.projectDir(projectId);
    let entries: StringEntry[] = [];
    try {
      entries = JSON.parse(await fsp.readFile(path.join(dir, 'entries.json'), 'utf8'));
    } catch {
      entries = [];
    }
    let hashes: Record<string, string> = {};
    try {
      const meta: ProjectMeta = JSON.parse(await fsp.readFile(path.join(dir, 'meta.json'), 'utf8'));
      hashes = meta.fileHashes ?? {};
    } catch {
      hashes = {};
    }
    const backups: BackupRecord[] = [];
    try {
      const dirs = await fsp.readdir(path.join(dir, 'backups'), { withFileTypes: true });
      for (const d of dirs) {
        if (!d.isDirectory()) continue;
        try {
          const rec: BackupRecord = JSON.parse(
            await fsp.readFile(path.join(dir, 'backups', d.name, 'backup.json'), 'utf8'),
          );
          backups.push(rec);
        } catch {
          // 跳过损坏的备份记录
        }
      }
    } catch {
      // 没有备份目录
    }
    this.entriesByProject.set(projectId, entries);
    this.hashesByProject.set(projectId, hashes);
    this.backupsByProject.set(projectId, backups.sort((a, b) => b.createdAt - a.createdAt));
    this.loaded.add(projectId);
  }

  private getProject(id: string): Project {
    const p = this.projects.find((x) => x.id === id);
    if (!p) throw new Error('项目不存在或已被移除');
    return p;
  }

  private computeStats(projectId: string): ProjectStats {
    const entries = this.entriesByProject.get(projectId) ?? [];
    const stats = defaultStats();
    stats.entries = entries.length;
    for (const e of entries) {
      if (e.applied) stats.applied += 1;
      if (e.status === 'ignored') stats.ignored += 1;
      else if (e.status === 'untranslated') stats.untranslated += 1;
      else if (e.status === 'reviewed') stats.reviewed += 1;
      else if (e.status === 'translated') stats.translated += 1;
    }
    stats.files = new Set(entries.filter((e) => e.origin !== 'live' && e.file).map((e) => e.file)).size;
    return stats;
  }

  private refreshProjectStats(projectId: string, touch = true): void {
    const p = this.projects.find((x) => x.id === projectId);
    if (!p) return;
    p.stats = this.computeStats(projectId);
    if (touch) p.updatedAt = Date.now();
  }

  async getBootstrap(): Promise<BootstrapData> {
    if (this.activeProjectId) {
      await this.ensureLoaded(this.activeProjectId);
      this.refreshProjectStats(this.activeProjectId, false);
    }
    for (const p of this.projects) {
      if (p.id !== this.activeProjectId && p.stats) continue;
      if (!this.loaded.has(p.id) && p.id !== this.activeProjectId) continue;
    }
    return {
      projects: clone(this.projects),
      activeProjectId: this.activeProjectId,
      activeEntries: clone(this.entriesByProject.get(this.activeProjectId ?? '') ?? []),
      glossary: clone(this.glossary),
      settings: clone(this.settings),
      dataDir: this.dataDir,
      version: this.version,
    };
  }

  getEntriesByIds(projectId: string, ids: string[]): StringEntry[] {
    const entries = this.entriesByProject.get(projectId) ?? [];
    const set = new Set(ids);
    return clone(entries.filter((e) => set.has(e.id)));
  }

  /**
   * 实时捕获时按原文定位已有条目：优先使用已有且带译文的条目，其次已有原文条目，
   * 都没有则创建 origin=live 的实时条目（可在文本库中查看，但不会写入游戏文件）。
   */
  async ensureLiveEntries(
    projectId: string,
    items: Array<{ source: string; kind: StringEntry['kind']; speaker?: string }>,
  ): Promise<Array<StringEntry | null>> {
    await this.ensureLoaded(projectId);
    const entries = this.entriesByProject.get(projectId) ?? [];
    const result: Array<StringEntry | null> = [];
    let created = 0;
    for (const item of items) {
      if (!item.source || !item.source.trim()) {
        result.push(null);
        continue;
      }
      let hit =
        entries.find((e) => e.source === item.source && e.status !== 'ignored' && e.translation.trim()) ??
        entries.find((e) => e.origin === 'file' && e.source === item.source && e.status !== 'ignored') ??
        entries.find((e) => e.source === item.source);
      if (!hit) {
        const now = Date.now();
        hit = {
          id: `live-${shortId(item.source, 16)}`,
          projectId,
          file: '',
          locator: { type: 'live' },
          kind: item.kind,
          speaker: item.speaker,
          source: item.source,
          context: '实时捕获',
          translation: '',
          status: 'untranslated',
          origin: 'live',
          updatedAt: now,
        };
        // 极小概率的 ID 冲突（不同原文哈希碰撞）时追加后缀
        if (entries.some((e) => e.id === hit!.id)) hit.id = `live-${shortId(`${item.source}|${now}|${Math.random()}`, 20)}`;
        entries.push(hit);
        created += 1;
      }
      result.push(clone(hit));
    }
    if (created > 0) {
      this.refreshProjectStats(projectId);
      await this.persistEntries(projectId);
      await this.persistState();
    }
    return result;
  }

  getEntries(projectId: string): StringEntry[] {
    return this.entriesByProject.get(projectId) ?? [];
  }

  getProjectById(id: string): Project | undefined {
    return this.projects.find((p) => p.id === id);
  }

  getSettings(): Settings {
    return this.settings;
  }

  getGlossary(): GlossaryTerm[] {
    return this.glossary;
  }

  getHashes(projectId: string): Record<string, string> {
    return this.hashesByProject.get(projectId) ?? {};
  }

  async activateProject(id: string): Promise<StringEntry[]> {
    this.getProject(id);
    await this.ensureLoaded(id);
    this.activeProjectId = id;
    await this.persistState();
    return clone(this.entriesByProject.get(id) ?? []);
  }

  async createProject(input: { path: string; name?: string; exePath?: string }): Promise<{ project: Project; entries: StringEntry[] }> {
    const det = await detectGame(input.path);
    const id = `p-${crypto.randomUUID().slice(0, 8)}`;
    const now = Date.now();
    const project: Project = {
      id,
      name: (input.name ?? '').trim() || det.suggestedName,
      path: det.root,
      exePath: input.exePath || det.exePath,
      engine: det.engine,
      engineDetail: det.engineDetail,
      createdAt: now,
      updatedAt: now,
      languageFrom: this.settings.defaultSource,
      languageTo: this.settings.defaultTarget,
      stats: defaultStats(),
    };
    const scan = await scanGame(det.root, det.engine, {
      projectId: id,
      languageFrom: project.languageFrom,
      languageTo: project.languageTo,
    });
    const { entries } = finalizeDrafts(scan.drafts, id, now);
    project.lastScanAt = Date.now();
    project.engineDetail = scan.engineDetail;
    project.detection = {
      dataRoot: scan.dataRoot,
      rpyCount: scan.rpyCount,
      rpycCount: scan.rpycCount,
      jsonCount: scan.jsonCount,
      textDir: scan.textDir,
      warnings: scan.warnings,
    };
    this.entriesByProject.set(id, entries);
    this.hashesByProject.set(id, scan.fileHashes);
    this.backupsByProject.set(id, []);
    this.loaded.add(id);
    this.projects.unshift(project);
    this.activeProjectId = id;
    this.refreshProjectStats(id);
    await this.persistEntries(id);
    await this.persistMeta(id);
    await this.persistState();
    return { project: clone(project), entries: clone(entries) };
  }

  async importDemos(kind?: DemoKind): Promise<{ projects: Project[]; activeProjectId: string; entries: StringEntry[] }> {
    const metas = kind ? DEMO_PROJECTS.filter((m) => m.kind === kind) : DEMO_PROJECTS;
    if (metas.length === 0) throw new Error('未知的示例工程');
    let firstId: string | null = null;
    for (const meta of metas) {
      const existing = this.projects.find((p) => p.id === meta.projectId);
      if (existing) {
        if (!firstId) firstId = existing.id;
        continue;
      }
      const targetDir = path.join(this.dataDir, 'demo-games', meta.exampleDir);
      const sourceDir = path.join(this.examplesDir, meta.exampleDir);
      try {
        await fsp.access(sourceDir);
      } catch {
        throw new Error(`示例工程资源缺失：${sourceDir}`);
      }
      await fsp.rm(targetDir, { recursive: true, force: true });
      await fsp.cp(sourceDir, targetDir, { recursive: true });
      const det = await detectGame(targetDir);
      const id = meta.projectId;
      const now = Date.now();
      const project: Project = {
        id,
        name: meta.title,
        path: det.root,
        exePath: det.exePath,
        engine: det.engine,
        engineDetail: det.engineDetail,
        createdAt: now,
        updatedAt: now,
        languageFrom: meta.languageFrom as SourceLang,
        languageTo: meta.languageTo as TargetLang,
        isDemo: true,
        accent: meta.accent,
        stats: defaultStats(),
      };
      const scan = await scanGame(det.root, det.engine, {
        projectId: id,
        languageFrom: project.languageFrom,
        languageTo: project.languageTo,
      });
      const { entries } = finalizeDrafts(scan.drafts, id, now);
      const seedMap = buildSeedMap(meta.kind);
      for (const entry of entries) {
        const seed = seedMap.get(entry.source);
        if (seed) {
          entry.translation = seed.translation;
          entry.status = seed.status;
        }
      }
      project.lastScanAt = Date.now();
      project.engineDetail = scan.engineDetail;
      project.detection = {
        dataRoot: scan.dataRoot,
        rpyCount: scan.rpyCount,
        rpycCount: scan.rpycCount,
        jsonCount: scan.jsonCount,
        textDir: scan.textDir,
        warnings: scan.warnings,
      };
      this.entriesByProject.set(id, entries);
      this.hashesByProject.set(id, scan.fileHashes);
      this.backupsByProject.set(id, []);
      this.loaded.add(id);
      this.projects.push(project);
      if (!firstId) firstId = id;
      this.refreshProjectStats(id);
      await this.persistEntries(id);
      await this.persistMeta(id);
    }
    this.activeProjectId = firstId ?? this.projects[0]?.id ?? null;
    await this.persistState();
    if (this.activeProjectId) await this.ensureLoaded(this.activeProjectId);
    return {
      projects: clone(this.projects),
      activeProjectId: this.activeProjectId ?? '',
      entries: clone(this.entriesByProject.get(this.activeProjectId ?? '') ?? []),
    };
  }

  async rescanProject(id: string): Promise<{ project: Project; entries: StringEntry[] }> {
    const project = this.getProject(id);
    await this.ensureLoaded(id);
    const oldEntries = this.entriesByProject.get(id) ?? [];
    const backups = this.backupsByProject.get(id) ?? [];
    if (backups.length > 0 || oldEntries.some((e) => e.applied)) {
      throw new Error('项目存在已写入的补丁或备份记录。请先在「补丁中心」还原全部补丁，再重新扫描。');
    }
    const oldTranslations = new Map<string, { translation: string; status: EntryStatus }>();
    for (const e of oldEntries) {
      if (e.origin !== 'live' && e.translation.trim() && (e.status === 'translated' || e.status === 'reviewed')) {
        oldTranslations.set(e.source, { translation: e.translation, status: e.status });
      }
    }
    const now = Date.now();
    const scan = await scanGame(project.path, project.engine, {
      projectId: id,
      languageFrom: project.languageFrom,
      languageTo: project.languageTo,
    });
    const { entries } = finalizeDrafts(scan.drafts, id, now);
    let inherited = 0;
    for (const entry of entries) {
      const prev = oldTranslations.get(entry.source);
      if (prev) {
        entry.translation = prev.translation;
        entry.status = prev.status;
        inherited += 1;
      }
    }
    // 保留实时捕获的条目
    const liveEntries = oldEntries.filter((e) => e.origin === 'live');
    const merged = [...entries, ...liveEntries];
    project.lastScanAt = now;
    project.engineDetail = scan.engineDetail;
    project.detection = {
      dataRoot: scan.dataRoot,
      rpyCount: scan.rpyCount,
      rpycCount: scan.rpycCount,
      jsonCount: scan.jsonCount,
      textDir: scan.textDir,
      warnings: scan.warnings,
    };
    this.entriesByProject.set(id, merged);
    this.hashesByProject.set(id, scan.fileHashes);
    this.refreshProjectStats(id);
    await this.persistEntries(id);
    await this.persistMeta(id);
    await this.persistState();
    project.engineDetail = scan.engineDetail;
    return { project: clone(project), entries: clone(merged) };
  }

  async removeProject(id: string): Promise<BootstrapData> {
    this.getProject(id);
    this.projects = this.projects.filter((p) => p.id !== id);
    this.entriesByProject.delete(id);
    this.hashesByProject.delete(id);
    this.backupsByProject.delete(id);
    this.loaded.delete(id);
    if (this.activeProjectId === id) {
      this.activeProjectId = this.projects[0]?.id ?? null;
    }
    try {
      await fsp.rm(this.projectDir(id), { recursive: true, force: true });
    } catch {
      // 忽略缓存目录删除失败
    }
    await this.persistState();
    if (this.activeProjectId) await this.ensureLoaded(this.activeProjectId);
    return this.getBootstrap();
  }

  async updateProject(
    id: string,
    patch: Partial<Pick<Project, 'name' | 'exePath' | 'languageFrom' | 'languageTo' | 'liveDir'>>,
  ): Promise<Project> {
    const p = this.getProject(id);
    if (patch.name !== undefined) {
      if (!patch.name.trim()) throw new Error('项目名称不能为空');
      p.name = patch.name.trim();
    }
    if (patch.exePath !== undefined) p.exePath = patch.exePath.trim() || undefined;
    if (patch.languageFrom !== undefined) p.languageFrom = patch.languageFrom;
    if (patch.languageTo !== undefined) p.languageTo = patch.languageTo;
    if (patch.liveDir !== undefined) p.liveDir = patch.liveDir.trim() || undefined;
    p.updatedAt = Date.now();
    await this.persistState();
    return clone(p);
  }

  async updateEntry(
    projectId: string,
    entryId: string,
    patch: { translation?: string; status?: EntryStatus },
  ): Promise<StringEntry> {
    await this.ensureLoaded(projectId);
    const entries = this.entriesByProject.get(projectId) ?? [];
    const idx = entries.findIndex((e) => e.id === entryId);
    if (idx < 0) throw new Error('条目不存在');
    const entry = entries[idx];
    const next: StringEntry = { ...entry };
    const wantsTranslation = patch.translation !== undefined;

    if (entry.applied) {
      const changingText = wantsTranslation && (patch.translation ?? '') !== entry.translation;
      const disabling = patch.status === 'untranslated' || patch.status === 'ignored';
      if (changingText || disabling) {
        throw new Error('该条目已写入游戏文件，请先在「补丁中心」还原全部补丁后再修改或设为未翻译。');
      }
      if (patch.status) next.status = patch.status;
      next.updatedAt = Date.now();
      entries[idx] = next;
      await this.persistEntries(projectId);
      this.refreshProjectStats(projectId);
      await this.persistState();
      return clone(next);
    }

    if (wantsTranslation) {
      const tr = patch.translation ?? '';
      next.translation = tr;
      if (!tr.trim()) {
        next.status = patch.status ?? 'untranslated';
        next.translation = '';
      } else if (!patch.status) {
        if (next.status === 'untranslated' || next.status === 'ignored') next.status = 'translated';
      }
    }
    if (patch.status) {
      if (patch.status === 'untranslated') {
        next.translation = '';
        next.status = 'untranslated';
      } else if (patch.status === 'ignored') {
        next.status = 'ignored';
      } else {
        if (!next.translation.trim()) throw new Error('请先填写译文，再标记为已翻译或已审校');
        next.status = patch.status;
      }
    }
    next.updatedAt = Date.now();
    entries[idx] = next;
    await this.persistEntries(projectId);
    this.refreshProjectStats(projectId);
    await this.persistState();
    return clone(next);
  }

  async bulkUpdateEntries(
    projectId: string,
    ids: string[],
    patch: { status?: EntryStatus; clearTranslation?: boolean },
  ): Promise<StringEntry[]> {
    await this.ensureLoaded(projectId);
    const entries = this.entriesByProject.get(projectId) ?? [];
    const idSet = new Set(ids);
    const updated: StringEntry[] = [];
    let skippedApplied = 0;
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      if (!idSet.has(entry.id)) continue;
      if (entry.applied) {
        if (patch.clearTranslation || patch.status === 'untranslated' || patch.status === 'ignored') {
          skippedApplied += 1;
          continue;
        }
      }
      const next: StringEntry = { ...entry };
      if (patch.clearTranslation) {
        next.translation = '';
        next.status = 'untranslated';
      }
      if (patch.status) {
        if (patch.status === 'untranslated') {
          next.translation = '';
          next.status = 'untranslated';
        } else if (patch.status === 'ignored') {
          next.status = 'ignored';
        } else {
          if (!next.translation.trim()) continue;
          next.status = patch.status;
        }
      }
      next.updatedAt = Date.now();
      entries[i] = next;
      updated.push(next);
    }
    if (updated.length > 0) {
      await this.persistEntries(projectId);
      this.refreshProjectStats(projectId);
      await this.persistState();
    }
    if (skippedApplied > 0) {
      // 由调用方决定是否提示；这里通过返回值不包含已写入条目来体现
    }
    return clone(updated);
  }

  async applyTranslationUpdates(
    projectId: string,
    updates: StringEntry[],
    opts?: { includeLive?: boolean },
  ): Promise<void> {
    await this.ensureLoaded(projectId);
    const entries = this.entriesByProject.get(projectId) ?? [];
    const index = new Map(entries.map((e, i) => [e.id, i]));
    let changed = false;
    for (const u of updates) {
      const i = index.get(u.id);
      if (i === undefined) continue;
      const current = entries[i];
      if (current.applied || current.status === 'ignored') continue;
      if (current.origin === 'live' && !opts?.includeLive) continue;
      entries[i] = { ...current, translation: u.translation, status: u.status, updatedAt: u.updatedAt };
      changed = true;
    }
    if (changed) {
      await this.persistEntries(projectId);
      this.refreshProjectStats(projectId);
      await this.persistState();
    }
  }

  async getPatchPlan(projectId: string): Promise<PatchPlanData> {
    const project = this.getProject(projectId);
    await this.ensureLoaded(projectId);
    return buildPatchPlanData(
      clone(project),
      clone(this.entriesByProject.get(projectId) ?? []),
      clone(this.backupsByProject.get(projectId) ?? []),
    );
  }

  async applyPatch(projectId: string, force = false): Promise<ApplyResult> {
    const project = this.getProject(projectId);
    await this.ensureLoaded(projectId);
    const entries = this.entriesByProject.get(projectId) ?? [];
    const backupsDir = this.backupsDir(projectId);
    const backupId = createBackupId();
    const outcome = await applyPatchCore({
      projectRoot: project.path,
      engine: project.engine,
      entries,
      fileHashes: this.hashesByProject.get(projectId) ?? {},
      backupsDir,
      backupId,
      force,
      sdkPath: this.settings.renpySdkPath,
      rpycCount: project.detection?.rpycCount,
    });
    const idSet = new Set(outcome.appliedEntryIds);
    const now = Date.now();
    for (const e of entries) {
      if (idSet.has(e.id)) {
        e.applied = true;
        e.updatedAt = now;
      }
    }
    const hashes = this.hashesByProject.get(projectId) ?? {};
    Object.assign(hashes, outcome.afterHashes);
    const list = this.backupsByProject.get(projectId) ?? [];
    list.unshift(outcome.backup);
    this.backupsByProject.set(projectId, list);
    this.refreshProjectStats(projectId);
    await this.persistEntries(projectId);
    await this.persistMeta(projectId);
    await this.persistState();
    return {
      ok: true,
      appliedEntries: outcome.appliedEntryIds.length,
      files: outcome.backup.files.length,
      backup: clone(outcome.backup),
      compileMessage: outcome.compileMessage,
    };
  }

  async restoreBackups(projectId: string): Promise<{ restored: number; files: number; compileMessage?: string }> {
    const project = this.getProject(projectId);
    await this.ensureLoaded(projectId);
    const backups = this.backupsByProject.get(projectId) ?? [];
    if (backups.length === 0) throw new Error('没有可还原的备份记录。');
    const backupRoot = this.backupsDir(projectId);
    const outcome = await restoreBackupsCore({
      projectRoot: project.path,
      engine: project.engine,
      backupsDir: backupRoot,
      backups,
      sdkPath: this.settings.renpySdkPath,
    });
    const entries = this.entriesByProject.get(projectId) ?? [];
    const idSet = new Set(outcome.entryIds);
    for (const e of entries) {
      if (idSet.has(e.id)) e.applied = false;
    }
    const hashes = this.hashesByProject.get(projectId) ?? {};
    // 还原后重新计算所有涉及文件的哈希（等于原始基线）
    for (const backup of backups) {
      for (const f of backup.files) {
        try {
          const buf = await fsp.readFile(path.join(project.path, f.file));
          hashes[f.file] = crypto.createHash('sha256').update(buf).digest('hex');
        } catch {
          // ignore
        }
      }
    }
    for (const backup of backups) {
      try {
        await fsp.rm(path.join(backupRoot, backup.id), { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
    this.backupsByProject.set(projectId, []);
    this.refreshProjectStats(projectId);
    await this.persistEntries(projectId);
    await this.persistMeta(projectId);
    await this.persistState();
    return { restored: backups.length, files: outcome.restoredFiles, compileMessage: outcome.compileMessage };
  }

  // ---------- 术语库 ----------
  async addGlossary(input: { source: string; target: string; note?: string; caseSensitive?: boolean }): Promise<GlossaryTerm> {
    const source = input.source.trim();
    const target = input.target.trim();
    if (!source || !target) throw new Error('术语原文和译文都不能为空');
    if (this.glossary.some((g) => (input.caseSensitive ? g.source === source : g.source.toLowerCase() === source.toLowerCase()))) {
      throw new Error(`术语表中已存在「${source}」，请直接编辑已有条目`);
    }
    const term: GlossaryTerm = {
      id: `g-${shortId(`${source}|${Date.now()}|${Math.random()}`, 10)}`,
      source,
      target,
      note: input.note?.trim() || undefined,
      caseSensitive: !!input.caseSensitive,
      createdAt: Date.now(),
    };
    this.glossary.push(term);
    await this.persistState();
    return clone(term);
  }

  async updateGlossary(id: string, patch: Partial<Pick<GlossaryTerm, 'source' | 'target' | 'note' | 'caseSensitive'>>): Promise<GlossaryTerm> {
    const term = this.glossary.find((g) => g.id === id);
    if (!term) throw new Error('术语不存在');
    if (patch.source !== undefined) {
      const s = patch.source.trim();
      if (!s) throw new Error('术语原文不能为空');
      if (this.glossary.some((g) => g.id !== id && (patch.caseSensitive ?? term.caseSensitive ? g.source === s : g.source.toLowerCase() === s.toLowerCase()))) {
        throw new Error(`术语表中已存在「${s}」`);
      }
      term.source = s;
    }
    if (patch.target !== undefined) {
      const t = patch.target.trim();
      if (!t) throw new Error('术语译文不能为空');
      term.target = t;
    }
    if (patch.note !== undefined) term.note = patch.note.trim() || undefined;
    if (patch.caseSensitive !== undefined) term.caseSensitive = patch.caseSensitive;
    await this.persistState();
    return clone(term);
  }

  async deleteGlossary(id: string): Promise<void> {
    this.glossary = this.glossary.filter((g) => g.id !== id);
    await this.persistState();
  }

  async importGlossaryCsv(filePath: string): Promise<{ added: number; updated: number }> {
    const text = await fsp.readFile(filePath, 'utf8');
    const rows = parseCsv(text);
    let added = 0;
    let updated = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      if (!row || row.length === 0) continue;
      const source = (row[0] ?? '').trim();
      const target = (row[1] ?? '').trim();
      if (!source && !target) continue;
      if (i === 0 && /^(source|原文|术语|term)$/i.test(source)) continue;
      if (!source || !target) continue;
      const note = (row[2] ?? '').trim() || undefined;
      const csRaw = (row[3] ?? '').trim().toLowerCase();
      const caseSensitive = ['1', 'true', 'yes', '是', '区分大小写'].includes(csRaw);
      const existing = this.glossary.find((g) => g.source.toLowerCase() === source.toLowerCase());
      if (existing) {
        existing.target = target;
        existing.note = note ?? existing.note;
        existing.caseSensitive = caseSensitive;
        updated += 1;
      } else {
        this.glossary.push({
          id: `g-${shortId(`${source}|${Date.now()}|${Math.random()}`, 10)}`,
          source,
          target,
          note,
          caseSensitive,
          createdAt: Date.now(),
        });
        added += 1;
      }
    }
    if (added + updated === 0) throw new Error('CSV 中没有可导入的术语行（前两列应为：原文、译文）');
    await this.persistState();
    return { added, updated };
  }

  // ---------- 设置 ----------
  async saveSettings(patch: Settings): Promise<Settings> {
    const next: Settings = clone(DEFAULT_SETTINGS);
    const validEngines = ['openai', 'deepl', 'google', 'libretranslate', 'baidu', 'offline', 'demo'];
    next.engine = validEngines.includes(patch.engine) ? patch.engine : 'demo';
    next.defaultSource = patch.defaultSource ?? 'auto';
    next.defaultTarget = patch.defaultTarget ?? 'zh-CN';
    next.renpySdkPath = (patch.renpySdkPath ?? '').trim();
    next.requestTimeoutMs = Math.min(180000, Math.max(5000, Number(patch.requestTimeoutMs) || 45000));
    next.liveAutoTranslate = patch.liveAutoTranslate !== false;
    const e: any = patch.engines ?? {};
    next.engines.openai = {
      baseUrl: String(e.openai?.baseUrl ?? '').trim() || DEFAULT_SETTINGS.engines.openai.baseUrl,
      apiKey: String(e.openai?.apiKey ?? '').trim(),
      model: String(e.openai?.model ?? '').trim() || DEFAULT_SETTINGS.engines.openai.model,
      batchSize: Math.min(30, Math.max(1, Math.round(Number(e.openai?.batchSize) || 10))),
    };
    next.engines.deepl = { apiKey: String(e.deepl?.apiKey ?? '').trim() };
    next.engines.google = { enabled: e.google?.enabled !== false };
    next.engines.libretranslate = {
      url: String(e.libretranslate?.url ?? '').trim() || DEFAULT_SETTINGS.engines.libretranslate.url,
      apiKey: String(e.libretranslate?.apiKey ?? '').trim(),
    };
    next.engines.baidu = {
      appId: String(e.baidu?.appId ?? '').trim(),
      secretKey: String(e.baidu?.secretKey ?? '').trim(),
    };
    next.engines.offline = {};
    this.settings = next;
    await this.persistState();
    return clone(next);
  }
}
