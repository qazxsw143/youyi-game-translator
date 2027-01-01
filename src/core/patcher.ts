import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import type {
  BackupFileRecord,
  BackupRecord,
  EngineId,
  PatchFileGroup,
  PatchPlanData,
  Project,
  StringEntry,
  ValidationIssue,
} from '../shared/types';
import { buildValidationIssues } from '../shared/validate';
import { patchGameFile } from './detect';
import { fileExists, hashFile, sha256 } from './fsutil';

export function createBackupId(now = new Date()): string {
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `${stamp}-${crypto.randomBytes(3).toString('hex')}`;
}

export function isReadyEntry(entry: StringEntry): boolean {
  return (
    entry.origin !== 'live' &&
    !entry.applied &&
    entry.status !== 'ignored' &&
    entry.status !== 'untranslated' &&
    entry.translation.trim().length > 0
  );
}

export function groupReadyEntries(entries: StringEntry[]): PatchFileGroup[] {
  const map = new Map<string, StringEntry[]>();
  for (const entry of entries) {
    if (!isReadyEntry(entry)) continue;
    const list = map.get(entry.file) ?? [];
    list.push(entry);
    map.set(entry.file, list);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([file, list]) => ({ file, entries: list }));
}

export function buildPatchPlanData(
  project: Project,
  entries: StringEntry[],
  backups: BackupRecord[],
): PatchPlanData {
  const groups = groupReadyEntries(entries);
  const readyEntries = groups.flatMap((g) => g.entries);
  const issues: ValidationIssue[] = buildValidationIssues(readyEntries, project.engine);
  const errors = issues.filter((i) => i.level === 'error');
  const warnings = issues.filter((i) => i.level === 'warning');
  const readyCount = readyEntries.length;
  const appliedCount = entries.filter((e) => e.applied).length;
  const ignoredCount = entries.filter((e) => e.status === 'ignored').length;
  const untranslatedCount = entries.filter(
    (e) => !e.applied && e.status === 'untranslated' && e.origin !== 'live',
  ).length;
  let compileHint: string | undefined;
  if (project.engine === 'renpy' && (project.detection?.rpycCount ?? 0) > 0) {
    compileHint =
      '检测到 .rpyc 编译脚本：写入 .rpy 后需要重新编译才会生效。建议在设置中配置 Ren\u2019Py SDK，应用补丁时会自动编译；未配置时请在 Ren\u2019Py SDK 中手动编译。';
  }
  return {
    projectId: project.id,
    engine: project.engine,
    readyGroups: groups,
    readyCount,
    appliedCount,
    ignoredCount,
    untranslatedCount,
    errors,
    warnings,
    backups: [...backups].sort((a, b) => b.createdAt - a.createdAt),
    compileHint,
  };
}

function sanitizeRel(rel: string): string {
  const norm = path.normalize(rel).replace(/^([/\\])+/, '');
  if (norm.startsWith('..') || path.isAbsolute(norm)) throw new Error(`非法文件路径：${rel}`);
  return norm;
}

async function copyIntoBackup(src: string, dest: string): Promise<void> {
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  await fsp.copyFile(src, dest);
}

function runCommand(exe: string, args: string[], cwd: string, timeoutMs = 120000): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    execFile(
      exe,
      args,
      { cwd, timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (err: any, stdout: string, stderr: string) => {
        const output = `${stdout ?? ''}\n${stderr ?? ''}`.trim();
        resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, output });
      },
    );
  });
}

export async function compileRenpyProject(projectRoot: string, sdkPath?: string): Promise<string | undefined> {
  const sdk = (sdkPath ?? '').trim();
  if (!sdk) return undefined;
  let exe = sdk;
  let sdkDir = sdk;
  if (!/\.exe$/i.test(sdk)) {
    sdkDir = sdk;
    exe = path.join(sdk, 'renpy.exe');
    if (!(await fileExists(exe))) {
      const alt = path.join(sdk, '..', 'renpy.exe');
      if (await fileExists(alt)) exe = alt;
    }
  } else {
    sdkDir = path.dirname(sdk);
  }
  if (!(await fileExists(exe))) return `Ren'Py 自动编译失败：找不到 ${exe}，请在设置中检查 SDK 路径。`;
  const result = await runCommand(exe, [projectRoot, 'compile'], sdkDir);
  if (result.code === 0) {
    return 'Ren\'Py SDK 已重新编译脚本，补丁即可生效。';
  }
  const tail = result.output.replace(/\s+/g, ' ').slice(-240);
  return `Ren'Py 自动编译失败（退出码 ${result.code}）：${tail || '无输出'}。补丁文件已写入，请打开 Ren'Py SDK 手动重新编译，或还原补丁。`;
}

export interface ApplyPatchOptions {
  projectRoot: string;
  engine: EngineId;
  entries: StringEntry[];
  fileHashes: Record<string, string>;
  backupsDir: string; // <projectDataDir>/backups
  backupId: string;
  force?: boolean;
  sdkPath?: string;
  rpycCount?: number;
  now?: number;
}

export interface ApplyPatchOutcome {
  backup: BackupRecord;
  afterHashes: Record<string, string>;
  compileMessage?: string;
  appliedEntryIds: string[];
}

/**
 * 事务式写入：
 * 1. 校验译文与文件基线哈希；2. 完整备份；3. 逐文件写入，失败自动回滚；4. Ren'Py 可选自动编译。
 */
export async function applyPatchCore(opts: ApplyPatchOptions): Promise<ApplyPatchOutcome> {
  const groups = groupReadyEntries(opts.entries);
  if (groups.length === 0) throw new Error('没有可写入的已翻译条目。');
  const readyEntries = groups.flatMap((g) => g.entries);

  const issues = buildValidationIssues(readyEntries, opts.engine).filter((i) => i.level === 'error');
  if (issues.length > 0 && !opts.force) {
    throw new Error(`有 ${issues.length} 条译文未通过校验（受保护片段缺失或译文为空），已阻止写入。请先回到文本库修正，或勾选“忽略校验问题”。`);
  }

  // 文件基线校验
  for (const group of groups) {
    const rel = sanitizeRel(group.file);
    const abs = path.join(opts.projectRoot, rel);
    if (!(await fileExists(abs))) throw new Error(`文件不存在：${group.file}`);
    const expected = opts.fileHashes[group.file];
    if (!expected) {
      throw new Error(`缺少 ${group.file} 的扫描基线，请先重新扫描项目再写入。`);
    }
    const current = await hashFile(abs);
    if (current !== expected) {
      throw new Error(`${group.file} 在扫描后已被修改（可能是游戏更新或手动编辑），为安全起见已取消写入。请重新扫描项目。`);
    }
  }

  const backupDir = path.join(opts.backupsDir, opts.backupId);
  await fsp.mkdir(backupDir, { recursive: true });
  const records: BackupFileRecord[] = [];
  for (const group of groups) {
    const rel = sanitizeRel(group.file);
    const abs = path.join(opts.projectRoot, rel);
    const beforeHash = await hashFile(abs);
    const backupRel = `files/${group.file}`;
    await copyIntoBackup(abs, path.join(backupDir, backupRel));
    records.push({ file: group.file, backupRel, beforeHash, afterHash: beforeHash });
  }

  const now = opts.now ?? Date.now();
  const backup: BackupRecord = {
    id: opts.backupId,
    createdAt: now,
    files: records,
    entryIds: readyEntries.map((e) => e.id),
    note: opts.force ? '写入补丁（忽略校验问题）' : '写入补丁',
  };
  const manifestPath = path.join(backupDir, 'backup.json');
  await fsp.writeFile(manifestPath, JSON.stringify(backup, null, 2), 'utf8');

  const patchedFiles: string[] = [];
  const afterHashes: Record<string, string> = {};
  try {
    for (const group of groups) {
      const rel = sanitizeRel(group.file);
      await patchGameFile(opts.engine, opts.projectRoot, rel, group.entries);
      patchedFiles.push(group.file);
      afterHashes[group.file] = await hashFile(path.join(opts.projectRoot, rel));
    }
  } catch (err: any) {
    // 回滚已写入的文件
    for (const file of patchedFiles) {
      try {
        const rel = sanitizeRel(file);
        const backupAbs = path.join(backupDir, 'files', file);
        const dest = path.join(opts.projectRoot, rel);
        const tmp = `${dest}.yuyi-rollback-${crypto.randomBytes(3).toString('hex')}`;
        await fsp.copyFile(backupAbs, tmp);
        await fsp.rename(tmp, dest);
      } catch {
        // 回滚尽力而为，保留备份目录供手动恢复
      }
    }
    try {
      await fsp.rm(backupDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
    throw new Error(`写入失败，已回滚本次修改：${err?.message ?? err}`);
  }

  for (const rec of backup.files) rec.afterHash = afterHashes[rec.file] ?? rec.beforeHash;
  await fsp.writeFile(manifestPath, JSON.stringify(backup, null, 2), 'utf8');

  let compileMessage: string | undefined;
  if (opts.engine === 'renpy') {
    if ((opts.sdkPath ?? '').trim()) {
      compileMessage = await compileRenpyProject(opts.projectRoot, opts.sdkPath);
    } else if ((opts.rpycCount ?? 0) > 0) {
      compileMessage =
        '已写入 .rpy，但检测到 .rpyc 且尚未配置 Ren\u2019Py SDK。脚本可能不会立即生效，请手动重新编译或还原补丁。';
    }
  }
  if (compileMessage) {
    backup.compileMessage = compileMessage;
    await fsp.writeFile(manifestPath, JSON.stringify(backup, null, 2), 'utf8');
  }

  return {
    backup,
    afterHashes,
    compileMessage,
    appliedEntryIds: readyEntries.map((e) => e.id),
  };
}

export interface RestoreOutcome {
  restoredFiles: number;
  entryIds: string[];
  compileMessage?: string;
}

/**
 * 还原全部备份：按时间从新到旧依次恢复，并在写入前校验当前文件哈希链，
 * 若用户在写入补丁后又改动了文件，则整体中止，避免覆盖用户改动。
 */
export async function restoreBackupsCore(opts: {
  projectRoot: string;
  engine: EngineId;
  backupsDir: string;
  backups: BackupRecord[];
  sdkPath?: string;
}): Promise<RestoreOutcome> {
  const ordered = [...opts.backups].sort((a, b) => b.createdAt - a.createdAt);
  if (ordered.length === 0) throw new Error('没有可还原的备份。');

  // 预检：按从新到旧的恢复顺序检查每个文件的哈希链
  const simulated = new Map<string, string>();
  for (const backup of ordered) {
    const dir = path.join(opts.backupsDir, backup.id);
    if (!(await fileExists(path.join(dir, 'backup.json')))) {
      throw new Error(`备份 ${backup.id} 不完整，已中止还原。`);
    }
    for (const file of backup.files) {
      const rel = sanitizeRel(file.file);
      const abs = path.join(opts.projectRoot, rel);
      if (!(await fileExists(abs))) throw new Error(`游戏文件不存在：${file.file}，无法还原。`);
      const current = simulated.get(file.file) ?? (await hashFile(abs));
      if (current !== file.afterHash) {
        throw new Error(
          `${file.file} 在写入补丁后又被修改过，当前内容与补丁记录不一致。为保护你的改动，已中止还原。可重新扫描项目或手动处理备份目录。`,
        );
      }
      simulated.set(file.file, file.beforeHash);
    }
  }

  // 执行恢复
  const entryIds: string[] = [];
  const seenEntries = new Set<string>();
  let restoredFiles = 0;
  for (const backup of ordered) {
    const dir = path.join(opts.backupsDir, backup.id);
    for (const file of backup.files) {
      const rel = sanitizeRel(file.file);
      const dest = path.join(opts.projectRoot, rel);
      const src = path.join(dir, file.backupRel);
      const tmp = `${dest}.yuyi-restore-${crypto.randomBytes(3).toString('hex')}`;
      await fsp.copyFile(src, tmp);
      await fsp.rename(tmp, dest);
      restoredFiles += 1;
    }
    for (const id of backup.entryIds) {
      if (!seenEntries.has(id)) {
        seenEntries.add(id);
        entryIds.push(id);
      }
    }
  }

  // 可选编译 Ren'Py
  let compileMessage: string | undefined;
  if (opts.engine === 'renpy' && (opts.sdkPath ?? '').trim()) {
    compileMessage = await compileRenpyProject(opts.projectRoot, opts.sdkPath);
  }
  return { restoredFiles, entryIds, compileMessage };
}

export function backupIntegrityCheck(backupDir: string, backup: BackupRecord): Promise<Record<string, boolean>> {
  const result: Record<string, boolean> = {};
  return (async () => {
    for (const file of backup.files) {
      try {
        const buf = await fsp.readFile(path.join(backupDir, file.backupRel));
        result[file.file] = sha256(buf) === file.beforeHash;
      } catch {
        result[file.file] = false;
      }
    }
    return result;
  })();
}
