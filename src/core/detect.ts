import fsp from 'node:fs/promises';
import path from 'node:path';
import type { EngineId, StringEntry } from '../shared/types';
import {
  fileExists,
  isDirectory,
  listFiles,
  resolveGameRoot,
  suggestProjectName,
  type EngineContext,
  type ScanResult,
} from './fsutil';
import { findRenpyExe, patchRenpyFile, scanRenpy } from './renpy';
import { findRpgExe, patchRpgMakerFile, scanRpgMaker } from './rpgmaker';
import { findUnityExe, patchUnityFile, scanUnity, detectUnityBackend } from './unity';

export interface DetectionResult {
  path: string;
  root: string;
  suggestedName: string;
  engine: EngineId;
  engineDetail: string;
  exePath?: string;
  hint: string;
  supported: boolean;
}

async function hasGlob(dir: string, regex: RegExp, recursive = false): Promise<boolean> {
  if (!(await isDirectory(dir))) return false;
  const files = await listFiles(dir, { recursive, maxFiles: 50, maxDepth: 2 });
  return files.some((f) => regex.test(f));
}

export async function normalizeRoot(input: string): Promise<string> {
  const root = await resolveGameRoot(input);
  const base = path.basename(root).toLowerCase();
  if (base === 'data') {
    // 用户直接选择了 RPG Maker 的 data 目录
    if (await fileExists(path.join(root, 'System.json'))) {
      return path.dirname(root);
    }
  }
  if (base === 'game') {
    const parent = path.dirname(root);
    if (await isDirectory(path.join(parent, 'renpy')) || (await hasGlob(root, /\.(rpy|rpyc)$/i, true))) {
      // Ren'Py 选择 game 文件夹时保留外层工程目录，方便查找 exe 与编译
      return parent;
    }
  }
  return root;
}

export async function detectGame(input: string): Promise<DetectionResult> {
  const root = await normalizeRoot(input);
  const suggestedName = suggestProjectName(root);
  let top: string[] = [];
  try {
    top = (await fsp.readdir(root)).map(String);
  } catch {
    top = [];
  }

  // 1) Ren'Py
  const renpyGameDir = path.basename(root).toLowerCase() === 'game' ? root : path.join(root, 'game');
  const hasRenpyScripts = await hasGlob(renpyGameDir, /\.(rpy|rpyc)$/i, true);
  if (hasRenpyScripts) {
    const rpyCount = (await listFiles(renpyGameDir, { extensions: ['.rpy'], recursive: true, maxFiles: 3000 })).length;
    const rpycCount = (await listFiles(renpyGameDir, { extensions: ['.rpyc'], recursive: true, maxFiles: 3000 })).length;
    const exePath = await findRenpyExe(root);
    return {
      path: input,
      root,
      suggestedName,
      engine: 'renpy',
      engineDetail: rpycCount > 0 ? `Ren'Py · 含 ${rpycCount} 个 .rpyc` : "Ren'Py 源码工程",
      exePath,
      hint:
        rpyCount === 0
          ? '仅发现编译后的 .rpyc，离线提取需要 .rpy 源文件；实时桥仍可尝试工作。'
          : `发现 ${rpyCount} 个 .rpy 脚本、${rpycCount} 个 .rpyc，将解析对话、选项与角色名。`,
      supported: true,
    };
  }

  // 2) RPG Maker MV / MZ
  const mvSystem = path.join(root, 'www', 'data', 'System.json');
  const mvCore = path.join(root, 'www', 'js', 'rpg_core.js');
  const mzSystem = path.join(root, 'data', 'System.json');
  const mzCore = path.join(root, 'js', 'rmmz_core.js');
  const rootSystem = path.join(root, 'System.json'); // 用户直接选中 data 目录，normalizeRoot 已上移，这里兜底
  const rootIsMvWww = top.includes('data') && top.includes('js');
  if ((await fileExists(mvSystem)) || (await fileExists(mvCore))) {
    return {
      path: input,
      root,
      suggestedName,
      engine: 'rpgmaker-mv',
      engineDetail: 'RPG Maker MV · NW.js',
      exePath: await findRpgExe(root),
      hint: '将解析 data/*.json 中的对话、选项、道具、技能、地图事件与系统文本。',
      supported: true,
    };
  }
  if ((await fileExists(mzSystem)) || (await fileExists(mzCore))) {
    return {
      path: input,
      root,
      suggestedName,
      engine: 'rpgmaker-mz',
      engineDetail: 'RPG Maker MZ · NW.js',
      exePath: await findRpgExe(root),
      hint: '将解析 data/*.json 中的对话、选项、道具、技能、地图事件与系统文本，并支持实时挂钩。',
      supported: true,
    };
  }
  if (rootIsMvWww || (await fileExists(rootSystem))) {
    // www 或 data 目录，按是否存在 MZ 核心脚本区分
    const isMz = await fileExists(path.join(root, 'js', 'rmmz_core.js')) || top.includes('rmmz_core.js');
    return {
      path: input,
      root,
      suggestedName,
      engine: isMz ? 'rpgmaker-mz' : 'rpgmaker-mv',
      engineDetail: isMz ? 'RPG Maker MZ · NW.js' : 'RPG Maker MV · NW.js',
      exePath: await findRpgExe(root),
      hint: '检测到 RPG Maker 数据目录，将解析 data/*.json 中的游戏文本。',
      supported: true,
    };
  }

  // 3) Unity
  let unityDataDir: string | undefined;
  try {
    const dirs = await fsp.readdir(root, { withFileTypes: true });
    const dataDirEntry = dirs.find((d) => d.isDirectory() && /_Data$/i.test(d.name));
    if (dataDirEntry) unityDataDir = path.join(root, dataDirEntry.name);
  } catch {
    // ignore
  }
  const isUnity =
    (await isDirectory(path.join(root, 'StreamingAssets'))) ||
    (await fileExists(path.join(root, 'UnityPlayer.dll'))) ||
    (await fileExists(path.join(root, 'GameAssembly.dll'))) ||
    (unityDataDir ? await fileExists(path.join(unityDataDir, 'globalgamemanagers')) : false);
  if (isUnity) {
    const backend = await detectUnityBackend(root);
    return {
      path: input,
      root,
      suggestedName,
      engine: 'unity',
      engineDetail: `Unity · ${backend}`,
      exePath: await findUnityExe(root),
      hint: '将扫描 StreamingAssets 与本地化目录中的 CSV / JSON / TXT 文本资源；运行时文本可通过 XUnity 桥接处理。',
      supported: true,
    };
  }

  // 4) 旧版 RPG Maker
  const legacyData = path.join(root, 'Data');
  const legacyData2 = path.join(root, 'data');
  const legacyFiles = [
    ...(await listFiles(legacyData, { maxFiles: 20, recursive: false })),
    ...(await listFiles(legacyData2, { maxFiles: 20, recursive: false })),
  ];
  if ((await fileExists(path.join(root, 'Game.ini'))) && legacyFiles.some((f) => /\.(rvdata2|rvdata|rxdata)$/i.test(f))) {
    return {
      path: input,
      root,
      suggestedName,
      engine: 'rpgmaker-legacy',
      engineDetail: 'RPG Maker XP / VX / VX Ace',
      exePath: await findRpgExe(root),
      hint: '检测到旧版 RPG Maker 工程。首版暂不支持直接解析加密的 .rvdata/.rxdata，可使用实时捕获或等待后续版本。',
      supported: false,
    };
  }

  return {
    path: input,
    root,
    suggestedName,
    engine: 'generic',
    engineDetail: '未识别引擎',
    exePath: undefined,
    hint: '未识别出 Ren\'Py、RPG Maker 或 Unity 结构。仍可添加项目，但无法自动提取文本。',
    supported: false,
  };
}

export async function scanGame(root: string, engine: EngineId, ctx: EngineContext): Promise<ScanResult> {
  switch (engine) {
    case 'renpy':
      return scanRenpy(root, ctx);
    case 'rpgmaker-mv':
      return scanRpgMaker(root, ctx, 'rpgmaker-mv');
    case 'rpgmaker-mz':
      return scanRpgMaker(root, ctx, 'rpgmaker-mz');
    case 'unity':
      return scanUnity(root, ctx);
    case 'rpgmaker-legacy':
      return {
        engine,
        engineDetail: 'RPG Maker XP / VX / VX Ace',
        drafts: [],
        fileHashes: {},
        filesScanned: 0,
        warnings: ['旧版 RPG Maker 的 .rvdata/.rxdata 为 Ruby Marshal 二进制格式，当前版本暂不支持离线解析。'],
      };
    default:
      return {
        engine: 'generic',
        engineDetail: '通用文本',
        drafts: [],
        fileHashes: {},
        filesScanned: 0,
        warnings: ['未识别引擎，未提取到文本。'],
      };
  }
}

export async function patchGameFile(
  engine: EngineId,
  root: string,
  relFile: string,
  entries: StringEntry[],
): Promise<void> {
  switch (engine) {
    case 'renpy':
      return patchRenpyFile(root, relFile, entries);
    case 'rpgmaker-mv':
    case 'rpgmaker-mz':
      return patchRpgMakerFile(root, relFile, entries);
    case 'unity':
      return patchUnityFile(root, relFile, entries);
    default:
      throw new Error('该引擎暂不支持写回文件');
  }
}
