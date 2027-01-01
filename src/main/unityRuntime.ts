import fsp from 'node:fs/promises';
import path from 'node:path';
import AdmZip from 'adm-zip';
import type {
  PeArch,
  SourceLang,
  TargetLang,
  UnityRuntimeProvider,
  UnityRuntimeStatus,
  UnityScriptBackend,
} from '../shared/types';
import { MELON_AUTOTRANSLATOR_CONFIG_TEMPLATE, MELON_LOADER_CFG_TEMPLATE } from './unityTemplates';

/** IL2CPP 游戏使用的加载器：MelonLoader（BepInEx 6 的 Doorstop 代理在部分 Unity 游戏上会启动即崩溃） */
export const MELONLOADER_VERSION = '0.7.4';
/** Mono 游戏使用的加载器：BepInEx 5 */
export const BEPINEX_MONO_VERSION = '5.4.23.6';
export const XUNITY_VERSION = '5.6.4';
/** MelonLoader 0.7（Il2CppInterop）下 TextMeshPro 类型位于 Il2CppTMPro 命名空间，官方版 XUnity 不会挂钩；
 *  RTLC 重新打包的 5.4.5 兼容版同时查找 Il2CppTMPro.*，可正常捕获 TextMeshPro / TextMeshProUGUI 文本。 */
export const XUNITY_MELON_VERSION = '5.4.5';
/** 随应用附带并复制到游戏根目录的 TextMeshPro 中文字体 AssetBundle（XUnity 的 FallbackFontTextMeshPro 按相对游戏根目录的路径加载）。
 *  游戏自带 TMP 字体多为仅含拉丁字形的静态图集，中文译文缺字会显示为方块；加载该包作为 TMP 全局回退字体即可正常显示中文。 */
export const XUNITY_CJK_FONT_FILE = 'YuyiCjkFont';
/** UGUI Text 使用的中文系统字体名（仅在系统已安装微软雅黑时写入 OverrideFont） */
export const XUNITY_CJK_OS_FONT = 'Microsoft YaHei';
/** IL2CPP 代码还原工具（与 MelonLoader 0.7.4 内置生成器匹配） */
export const CPP2IL_VERSION = '2022.1.0-pre-release.21';
/** MelonLoader 读取的便携版 .NET 运行时版本 */
export const DOTNET_RUNTIME_VERSION = '6.0.36';

export interface RuntimePackage {
  key: string;
  label: string;
  /** 缓存在 <data>/runtimes 下的文件名 */
  file: string;
  url: string;
  approxBytes: number;
  /** 视为有效缓存的最小字节数（默认 50KB） */
  minBytes?: number;
  /** 随应用附带的离线包（位于 resources/runtime/<file>），优先于联网下载 */
  bundled?: boolean;
}

export const RUNTIME_PACKAGES: Record<string, RuntimePackage> = {
  melonloaderX64: {
    key: 'melonloaderX64',
    label: `MelonLoader ${MELONLOADER_VERSION}（x64）`,
    file: `MelonLoader.x64.zip`,
    url: `https://github.com/LavaGang/MelonLoader/releases/download/v${MELONLOADER_VERSION}/MelonLoader.x64.zip`,
    approxBytes: 25090034,
  },
  melonloaderX86: {
    key: 'melonloaderX86',
    label: `MelonLoader ${MELONLOADER_VERSION}（x86）`,
    file: `MelonLoader.x86.zip`,
    url: `https://github.com/LavaGang/MelonLoader/releases/download/v${MELONLOADER_VERSION}/MelonLoader.x86.zip`,
    approxBytes: 24907584,
  },
  xunityMelonIl2cpp: {
    key: 'xunityMelonIl2cpp',
    label: `XUnity.AutoTranslator ${XUNITY_MELON_VERSION}（MelonMod-IL2CPP · Il2CppTMPro 兼容版）`,
    file: `XUnity.AutoTranslator-MelonMod-IL2CPP-${XUNITY_MELON_VERSION}-rtlc.zip`,
    url: `https://thunderstore.io/package/download/RTLC/XUnity_AutoTranslator/${XUNITY_MELON_VERSION}/`,
    approxBytes: 720474,
    bundled: true,
  },
  cpp2il: {
    key: 'cpp2il',
    label: `Cpp2IL ${CPP2IL_VERSION}`,
    file: `Cpp2IL-${CPP2IL_VERSION}-Windows.exe`,
    url: `https://github.com/SamboyCoding/Cpp2IL/releases/download/${CPP2IL_VERSION}/Cpp2IL-${CPP2IL_VERSION}-Windows.exe`,
    approxBytes: 15137811,
  },
  cpp2ilScrs: {
    key: 'cpp2ilScrs',
    label: 'Cpp2IL StrippedCodeRegSupport 插件',
    file: `Cpp2IL.Plugin.StrippedCodeRegSupport-${CPP2IL_VERSION}.dll`,
    url: `https://github.com/SamboyCoding/Cpp2IL/releases/download/${CPP2IL_VERSION}/Cpp2IL.Plugin.StrippedCodeRegSupport.dll`,
    approxBytes: 10752,
    minBytes: 4000,
  },
  dotnetRuntimeX64: {
    key: 'dotnetRuntimeX64',
    label: `.NET ${DOTNET_RUNTIME_VERSION} 运行时（x64）`,
    file: `dotnet-runtime-${DOTNET_RUNTIME_VERSION}-win-x64.zip`,
    url: `https://builds.dotnet.microsoft.com/dotnet/Runtime/${DOTNET_RUNTIME_VERSION}/dotnet-runtime-${DOTNET_RUNTIME_VERSION}-win-x64.zip`,
    approxBytes: 33057872,
  },
  dotnetRuntimeX86: {
    key: 'dotnetRuntimeX86',
    label: `.NET ${DOTNET_RUNTIME_VERSION} 运行时（x86）`,
    file: `dotnet-runtime-${DOTNET_RUNTIME_VERSION}-win-x86.zip`,
    url: `https://builds.dotnet.microsoft.com/dotnet/Runtime/${DOTNET_RUNTIME_VERSION}/dotnet-runtime-${DOTNET_RUNTIME_VERSION}-win-x86.zip`,
    approxBytes: 30051705,
  },
  bepinexMonoX64: {
    key: 'bepinexMonoX64',
    label: `BepInEx ${BEPINEX_MONO_VERSION}（Mono x64）`,
    file: `BepInEx_win_x64_${BEPINEX_MONO_VERSION}.zip`,
    url: `https://github.com/BepInEx/BepInEx/releases/download/v${BEPINEX_MONO_VERSION}/BepInEx_win_x64_${BEPINEX_MONO_VERSION}.zip`,
    approxBytes: 642000,
  },
  bepinexMonoX86: {
    key: 'bepinexMonoX86',
    label: `BepInEx ${BEPINEX_MONO_VERSION}（Mono x86）`,
    file: `BepInEx_win_x86_${BEPINEX_MONO_VERSION}.zip`,
    url: `https://github.com/BepInEx/BepInEx/releases/download/v${BEPINEX_MONO_VERSION}/BepInEx_win_x86_${BEPINEX_MONO_VERSION}.zip`,
    approxBytes: 641000,
  },
  xunityMono: {
    key: 'xunityMono',
    label: `XUnity.AutoTranslator ${XUNITY_VERSION}（BepInEx）`,
    file: `XUnity.AutoTranslator-BepInEx-${XUNITY_VERSION}.zip`,
    url: `https://github.com/bbepis/XUnity.AutoTranslator/releases/download/v${XUNITY_VERSION}/XUnity.AutoTranslator-BepInEx-${XUNITY_VERSION}.zip`,
    approxBytes: 761000,
  },
};

function unityDependenciesPackage(version: string): RuntimePackage {
  return {
    key: 'unityDependencies',
    label: `Unity ${version} 依赖程序集`,
    file: `MelonLoader.UnityDependencies-${version}.zip`,
    url: `https://github.com/LavaGang/MelonLoader.UnityDependencies/releases/download/${version}/Managed.zip`,
    approxBytes: 1463002,
  };
}

interface RuntimeManifest {
  schema: 1;
  provider?: 'bepinex' | 'melonloader';
  installedAt: number;
  /** 加载器版本描述（BepInEx 或 MelonLoader） */
  bepinexVersion: string;
  xunityVersion: string;
  /** 加载器本身是否由游译安装（卸载时整个移除） */
  bepinexInstalledByYuyi: boolean;
  configManaged: boolean;
  configCreated: boolean;
  configBackup?: string;
  /** 由游译写入的文件（相对游戏根目录，posix 分隔） */
  files: string[];
  /** 由游译创建的目录（相对游戏根目录） */
  dirs: string[];
  melon?: {
    melonLoaderVersion: string;
    cpp2ilVersion?: string;
    scrsVersion?: string;
    unityDepsVersion?: string;
    dotnetPlaced?: boolean;
    loaderConfigCreated?: boolean;
    loaderConfigBackup?: string;
    genConfigBackup?: string;
  };
}

export interface RuntimeHint {
  engineDetail?: string;
}

export interface InstallUnityRuntimeOptions {
  languageFrom: SourceLang;
  languageTo: TargetLang;
  /** 完整地址，例如 http://127.0.0.1:26588/translate */
  bridgeUrl: string;
  cacheDir: string;
  /** 随应用附带的运行时包目录（resources/runtime） */
  bundledDir?: string;
  onProgress?: (message: string) => void;
}

export interface SyncUnityRuntimeOptions {
  languageFrom: SourceLang;
  languageTo: TargetLang;
  bridgeUrl: string;
  /** 随应用附带的运行时资源目录（resources/runtime）；提供时会自动补齐缺失的 TMP 中文字体 */
  bundledDir?: string;
}

// ---------------- 基础工具 ----------------

async function isFile(p: string): Promise<boolean> {
  try {
    return (await fsp.stat(p)).isFile();
  } catch {
    return false;
  }
}

async function isDir(p: string): Promise<boolean> {
  try {
    return (await fsp.stat(p)).isDirectory();
  } catch {
    return false;
  }
}

/** 检测系统是否安装了微软雅黑（UGUI Text 覆盖字体用；XUnity 会按系统已安装字体名校验） */
async function detectCjkOsFont(): Promise<string | undefined> {
  if (process.platform !== 'win32') return undefined;
  const windir = process.env.WINDIR || process.env.SystemRoot || 'C:\\Windows';
  for (const file of ['msyh.ttc', 'msyh.ttf']) {
    if (await isFile(path.join(windir, 'Fonts', file))) return XUNITY_CJK_OS_FONT;
  }
  return undefined;
}

async function dirHasEntries(p: string): Promise<boolean> {
  try {
    return (await fsp.readdir(p)).length > 0;
  } catch {
    return false;
  }
}

function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

const MANIFEST_REL = [['AutoTranslator', '.yuyi-runtime.json'], ['BepInEx', '.yuyi-runtime.json']] as const;

function bepinexManifestFile(root: string): string {
  return path.join(root, 'BepInEx', '.yuyi-runtime.json');
}

function melonManifestFile(root: string): string {
  return path.join(root, 'AutoTranslator', '.yuyi-runtime.json');
}

function bepinexConfigFile(root: string): string {
  return path.join(root, 'BepInEx', 'config', 'AutoTranslatorConfig.ini');
}

function melonConfigFile(root: string): string {
  return path.join(root, 'AutoTranslator', 'Config.ini');
}

function bepinexBackupFile(root: string): string {
  return path.join(root, 'BepInEx', '.yuyi-config-backup.ini');
}

async function readManifest(root: string): Promise<RuntimeManifest | null> {
  for (const rel of MANIFEST_REL) {
    try {
      const raw = await fsp.readFile(path.join(root, ...rel), 'utf8');
      const data = JSON.parse(raw);
      if (data && data.schema === 1) return data as RuntimeManifest;
    } catch {
      // 尝试下一个位置
    }
  }
  return null;
}

async function peMachine(file: string): Promise<PeArch | null> {
  let fh: fsp.FileHandle | undefined;
  try {
    fh = await fsp.open(file, 'r');
    const buf = Buffer.alloc(4096);
    const { bytesRead } = await fh.read(buf, 0, 4096, 0);
    if (bytesRead < 0x40 || buf.readUInt16LE(0) !== 0x5a4d) return null;
    const peOff = buf.readUInt32LE(0x3c);
    if (peOff + 6 > bytesRead || buf.readUInt32LE(peOff) !== 0x00004550) return null;
    const machine = buf.readUInt16LE(peOff + 4);
    if (machine === 0x8664) return 'x64';
    if (machine === 0x14c) return 'x86';
    return null;
  } catch {
    return null;
  } finally {
    await fh?.close().catch(() => undefined);
  }
}

async function detectBackend(root: string, hint?: RuntimeHint): Promise<UnityScriptBackend> {
  if (await isFile(path.join(root, 'GameAssembly.dll'))) return 'IL2CPP';
  try {
    const items = await fsp.readdir(root, { withFileTypes: true });
    for (const d of items) {
      if (!d.isDirectory() || !/_Data$/i.test(d.name)) continue;
      if (await isFile(path.join(root, d.name, 'Managed', 'Assembly-CSharp.dll'))) return 'Mono';
    }
  } catch {
    // ignore
  }
  if (hint?.engineDetail) {
    if (/il2cpp/i.test(hint.engineDetail)) return 'IL2CPP';
    if (/mono/i.test(hint.engineDetail)) return 'Mono';
  }
  return 'unknown';
}

async function detectArch(root: string, backend: UnityScriptBackend): Promise<PeArch> {
  const candidates: string[] = [];
  if (backend === 'IL2CPP') candidates.push(path.join(root, 'GameAssembly.dll'));
  candidates.push(path.join(root, 'UnityPlayer.dll'));
  try {
    const items = await fsp.readdir(root, { withFileTypes: true });
    for (const d of items) {
      if (d.isFile() && /\.exe$/i.test(d.name) && !/unins|crash|vcredist|dxwebsetup|notification/i.test(d.name)) {
        candidates.push(path.join(root, d.name));
      }
    }
  } catch {
    // ignore
  }
  for (const c of candidates) {
    if (!(await isFile(c))) continue;
    const arch = await peMachine(c);
    if (arch) return arch;
  }
  return 'unknown';
}

const unityVersionCache = new Map<string, { key: string; version?: string }>();

function pickMajorityVersion(text: string): string | undefined {
  const re = /20\d{2}\.\d+\.\d+[abfp]\d+/g;
  const counts = new Map<string, number>();
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) counts.set(m[0], (counts.get(m[0]) ?? 0) + 1);
  let best: string | undefined;
  let bestN = 0;
  for (const [ver, n] of counts) {
    if (n > bestN || (n === bestN && best !== undefined && ver > best)) {
      best = ver;
      bestN = n;
    }
  }
  return best?.replace(/[abfp]\d+$/, '');
}

/** 识别游戏使用的 Unity 版本（例如 2020.3.35），用于匹配 MelonLoader 的 Unity 依赖程序集 */
export async function detectUnityVersion(root: string): Promise<string | undefined> {
  const resolved = path.resolve(root);
  const player = path.join(resolved, 'UnityPlayer.dll');
  try {
    const st = await fsp.stat(player);
    const key = `${st.size}:${st.mtimeMs}`;
    const cached = unityVersionCache.get(player);
    if (cached && cached.key === key) return cached.version;
    let version: string | undefined;
    const buf = await fsp.readFile(player);
    version = pickMajorityVersion(buf.toString('latin1'));
    if (!version) {
      // 回退：*_Data/globalgamemanagers 头部通常直接写着 Unity 版本
      try {
        const items = await fsp.readdir(resolved, { withFileTypes: true });
        for (const d of items) {
          if (!d.isDirectory() || !/_Data$/i.test(d.name)) continue;
          try {
            const fh = await fsp.open(path.join(resolved, d.name, 'globalgamemanagers'), 'r');
            try {
              const head = Buffer.alloc(128);
              const { bytesRead } = await fh.read(head, 0, 128, 0);
              version = pickMajorityVersion(head.subarray(0, bytesRead).toString('latin1'));
            } finally {
              await fh.close().catch(() => undefined);
            }
          } catch {
            // ignore
          }
          if (version) break;
        }
      } catch {
        // ignore
      }
    }
    unityVersionCache.set(player, { key, version });
    return version;
  } catch {
    return undefined;
  }
}

/** 从 XUnity 的 Translation/<语言>/Text 结构中找出译文目录 */
async function detectBepinexTranslationDir(root: string): Promise<string | undefined> {
  const base = path.join(root, 'BepInEx', 'Translation');
  try {
    const subs = await fsp.readdir(base, { withFileTypes: true });
    for (const sub of subs) {
      if (!sub.isDirectory()) continue;
      const textDir = path.join(base, sub.name, 'Text');
      if (await isDir(textDir)) return textDir;
    }
  } catch {
    // ignore
  }
  return undefined;
}

async function detectMelonTranslationDir(root: string): Promise<string | undefined> {
  const base = path.join(root, 'AutoTranslator', 'Translation');
  try {
    const subs = await fsp.readdir(base, { withFileTypes: true });
    for (const sub of subs) {
      if (!sub.isDirectory()) continue;
      const textDir = path.join(base, sub.name, 'Text');
      if (await isDir(textDir)) return textDir;
    }
  } catch {
    // ignore
  }
  return undefined;
}

async function isMelonXunityCompat(root: string): Promise<boolean> {
  // RTLC 兼容版的 XUnity.Common.dll 里查找的是 Il2CppTMPro.* 类型；
  // 官方版写死 TMPro.*，在 MelonLoader 0.7 生成的代理程序集下找不到类型，TMP 钩子不会安装。
  try {
    const buf = await fsp.readFile(path.join(root, 'UserLibs', 'XUnity.Common.dll'));
    return buf.includes(Buffer.from('Il2CppTMPro.TMP_Text', 'utf16le'));
  } catch {
    return false;
  }
}

function requiredLabels(provider: UnityRuntimeProvider, backend: UnityScriptBackend, arch: PeArch): { requiredLoader: string; requiredXunity: string } {
  const a = arch === 'x86' ? 'x86' : 'x64';
  if (provider === 'melonloader' || backend === 'IL2CPP') {
    return {
      requiredLoader: `MelonLoader ${MELONLOADER_VERSION}（${a}）`,
      requiredXunity: `XUnity.AutoTranslator ${XUNITY_MELON_VERSION}（MelonMod-IL2CPP · Il2CppTMPro 兼容版）`,
    };
  }
  return {
    requiredLoader: `BepInEx ${BEPINEX_MONO_VERSION}（Mono ${a}）`,
    requiredXunity: `XUnity.AutoTranslator ${XUNITY_VERSION}（BepInEx）`,
  };
}

async function melonDepsWarning(root: string): Promise<string | undefined> {
  const gen = path.join(root, 'MelonLoader', 'Dependencies', 'Il2CppAssemblyGenerator');
  const hasCpp2il = await isFile(path.join(gen, 'Cpp2IL', 'Cpp2IL.exe'));
  const hasScrs = await isFile(path.join(gen, 'Cpp2IL', 'Plugins', 'Cpp2IL.Plugin.StrippedCodeRegSupport.dll'));
  const hasUnityDeps = await dirHasEntries(path.join(gen, 'UnityDependencies'));
  const hasDotnet = (await isDir(path.join(root, 'MelonLoader', 'Dependencies', 'dotnet', 'host'))) || (await isDir(path.join(root, 'dotnet', 'host')));
  if (!hasCpp2il || !hasScrs || !hasUnityDeps) {
    return 'IL2CPP 代码生成依赖未完整预置，首次启动游戏时 MelonLoader 会尝试联网补齐；若网络受限可能启动失败，可重新点击“一键安装运行时组件”。';
  }
  if (!hasDotnet) {
    return '尚未预置 .NET 6 运行时，首次启动游戏时 MelonLoader 会尝试自动下载安装。';
  }
  return undefined;
}

// ---------------- 状态检测 ----------------

export async function detectUnityRuntime(root: string, hint?: RuntimeHint): Promise<UnityRuntimeStatus> {
  const resolved = path.resolve(root);
  const backend = await detectBackend(resolved, hint);
  const arch = await detectArch(resolved, backend);
  const manifest = await readManifest(resolved);

  const hasWinhttp = await isFile(path.join(resolved, 'winhttp.dll'));
  const hasDoorstop = await isFile(path.join(resolved, 'doorstop_config.ini'));
  const hasMelonDir = (await isDir(path.join(resolved, 'MelonLoader'))) && hasWinhttp;
  const hasBepinex = (await isDir(path.join(resolved, 'BepInEx', 'core'))) || (hasWinhttp && hasDoorstop && (await isDir(path.join(resolved, 'BepInEx'))));

  let provider: UnityRuntimeProvider;
  if (manifest?.provider === 'melonloader') provider = 'melonloader';
  else if (manifest?.provider === 'bepinex') provider = 'bepinex';
  else if (hasMelonDir) provider = 'melonloader';
  else if (backend === 'Mono' || hasBepinex) provider = 'bepinex';
  else provider = 'melonloader';

  const labels = requiredLabels(provider, backend, arch);

  if (provider === 'melonloader') {
    const loaderInstalled = hasMelonDir;
    const xunityInstalled =
      (await isFile(path.join(resolved, 'Mods', 'XUnity.AutoTranslator.Plugin.MelonMod.dll'))) ||
      (await isFile(path.join(resolved, 'UserLibs', 'XUnity.AutoTranslator.Plugin.Core.dll')));
    const cfg = melonConfigFile(resolved);
    const configInstalled = await isFile(cfg);
    const translationDir = await detectMelonTranslationDir(resolved);
    const unityVersion = await detectUnityVersion(resolved);
    const managed = manifest?.provider === 'melonloader';
    const xunityTmpCompat = xunityInstalled ? await isMelonXunityCompat(resolved) : undefined;
    const compatOk = xunityTmpCompat !== false;
    const depWarning = loaderInstalled ? await melonDepsWarning(resolved) : undefined;
    const tmpWarning =
      xunityInstalled && !compatOk
        ? '当前 XUnity.AutoTranslator 为官方版，不兼容 MelonLoader 0.7 的 Il2CppTMPro 命名空间：游戏内 TextMeshPro 文本（对话、菜单等）不会被捕获。请点击“一键安装运行时组件”更新为兼容版，然后重启游戏。'
        : undefined;
    return {
      provider,
      backend,
      arch,
      loaderInstalled,
      xunityInstalled,
      configInstalled,
      configManaged: managed && manifest?.configManaged === true,
      installedByYuyi: !!manifest,
      ready: loaderInstalled && xunityInstalled && configInstalled && compatOk,
      loaderVersion: managed ? manifest?.bepinexVersion : undefined,
      xunityVersion: managed ? manifest?.xunityVersion : undefined,
      xunityTmpCompat,
      requiredLoader: labels.requiredLoader,
      requiredXunity: labels.requiredXunity,
      manifestPath: manifest ? (managed ? melonManifestFile(resolved) : bepinexManifestFile(resolved)) : undefined,
      configPath: cfg,
      translationDir,
      unityVersion,
      warning: [depWarning, tmpWarning].filter(Boolean).join(' ') || undefined,
    };
  }

  const loaderInstalled =
    (await isDir(path.join(resolved, 'BepInEx', 'core'))) || (hasWinhttp && hasDoorstop);
  const xunityInstalled = await isFile(
    path.join(resolved, 'BepInEx', 'plugins', 'XUnity.AutoTranslator', 'XUnity.AutoTranslator.Plugin.Core.dll'),
  );
  const cfg = bepinexConfigFile(resolved);
  const configInstalled = await isFile(cfg);
  const translationDir = await detectBepinexTranslationDir(resolved);
  const managed = !!manifest && manifest.provider !== 'melonloader';
  return {
    provider,
    backend,
    arch,
    loaderInstalled,
    xunityInstalled,
    configInstalled,
    configManaged: managed && manifest?.configManaged === true,
    installedByYuyi: !!manifest,
    ready: loaderInstalled && xunityInstalled && configInstalled,
    loaderVersion: managed ? manifest?.bepinexVersion : undefined,
    xunityVersion: managed ? manifest?.xunityVersion : undefined,
    requiredLoader: labels.requiredLoader,
    requiredXunity: labels.requiredXunity,
    manifestPath: manifest ? (manifest.provider === 'melonloader' ? melonManifestFile(resolved) : bepinexManifestFile(resolved)) : undefined,
    configPath: cfg,
    translationDir,
  };
}

// ---------------- AutoTranslator 配置 ----------------

export function buildMinimalAutoTranslatorConfig(opts: { languageFrom: string; languageTo: string; bridgeUrl: string }): string {
  return [
    '# 由 游译 生成：通过 CustomTranslate 把文本交给本机游译翻译桥处理',
    '[Service]',
    'Endpoint=CustomTranslate',
    '',
    '[General]',
    `Language=${opts.languageTo}`,
    `FromLanguage=${opts.languageFrom}`,
    '',
    '[Custom]',
    `Url=${opts.bridgeUrl}`,
    '',
    '[Migrations]',
    'Enable=True',
    '',
  ].join('\n');
}

export function setIniValue(text: string, section: string, key: string, value: string): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.length ? text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n') : [];
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  const headerRe = (name: string) => new RegExp(`^\\s*\\[${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]\\s*$`, 'i');
  const keyRe = new RegExp(`^\\s*${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*=`, 'i');
  const start = lines.findIndex((l) => headerRe(section).test(l));
  if (start < 0) {
    if (lines.length && lines[lines.length - 1].trim() !== '') lines.push('');
    lines.push(`[${section}]`, `${key}=${value}`);
    return lines.join(eol) + eol;
  }
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^\s*\[.+\]\s*$/.test(lines[i])) {
      end = i;
      break;
    }
  }
  for (let i = start + 1; i < end; i += 1) {
    if (keyRe.test(lines[i])) {
      lines[i] = `${key}=${value}`;
      return lines.join(eol) + eol;
    }
  }
  let insertAt = end;
  while (insertAt > start + 1 && lines[insertAt - 1].trim() === '') insertAt -= 1;
  lines.splice(insertAt, 0, `${key}=${value}`);
  return lines.join(eol) + eol;
}

export function applyAutoTranslatorSettings(
  text: string,
  opts: { languageFrom: string; languageTo: string; bridgeUrl: string; tmpFontFallback?: string; osFont?: string },
): string {
  let out = text;
  out = setIniValue(out, 'Service', 'Endpoint', 'CustomTranslate');
  out = setIniValue(out, 'General', 'Language', opts.languageTo);
  out = setIniValue(out, 'General', 'FromLanguage', opts.languageFrom);
  out = setIniValue(out, 'Custom', 'Url', opts.bridgeUrl);
  // 本机翻译桥响应很快，关闭 XUnity 的延迟与频率限制，避免界面文字翻译排队太慢
  out = setIniValue(out, 'Custom', 'EnableShortDelay', 'True');
  out = setIniValue(out, 'Custom', 'DisableSpamChecks', 'True');
  // 文本框架：TextMeshPro 用默认；顺带开启 3D 场景中的 TextMesh（默认关闭），避免漏掉漂浮文字
  out = setIniValue(out, 'TextFrameworks', 'EnableTextMeshPro', 'True');
  out = setIniValue(out, 'TextFrameworks', 'EnableTextMesh', 'True');
  // 中文译文需要中文字形：游戏自带的 TMP 字体缺字会显示为方块，指定随包附带的中文字体作为全局回退字体；
  // 系统安装了微软雅黑时给 UGUI Text 覆盖字体（未安装则不写，避免 XUnity 校验失败报错）
  if (opts.tmpFontFallback) out = setIniValue(out, 'Behaviour', 'FallbackFontTextMeshPro', opts.tmpFontFallback);
  if (opts.osFont) out = setIniValue(out, 'Behaviour', 'OverrideFont', opts.osFont);
  return out;
}

/** 仅更新由游译管理的配置文件（应用启动、桥接端口变化或项目语言变化时调用） */
export async function syncUnityRuntimeConfig(root: string, opts: SyncUnityRuntimeOptions): Promise<boolean> {
  const resolved = path.resolve(root);
  const manifest = await readManifest(resolved);
  if (!manifest || !manifest.configManaged) return false;
  const melon = manifest.provider === 'melonloader';
  const cfg = melon ? melonConfigFile(resolved) : bepinexConfigFile(resolved);
  let current = '';
  try {
    current = await fsp.readFile(cfg, 'utf8');
  } catch {
    current = melon ? MELON_AUTOTRANSLATOR_CONFIG_TEMPLATE : buildMinimalAutoTranslatorConfig(opts);
  }
  let tmpFontFallback: string | undefined;
  let osFont: string | undefined;
  if (melon) {
    // 旧版安装没有随包的 TMP 中文字体：应用启动 / 项目配置同步时自动补齐到游戏根目录并记入清单，无需用户重装
    const fontPath = path.join(resolved, XUNITY_CJK_FONT_FILE);
    if (!(await isFile(fontPath)) && opts.bundledDir) {
      const bundledFont = path.join(opts.bundledDir, XUNITY_CJK_FONT_FILE);
      if (await isFile(bundledFont)) {
        await fsp.copyFile(bundledFont, fontPath).catch(() => undefined);
        if ((await isFile(fontPath)) && !manifest.files.includes(XUNITY_CJK_FONT_FILE)) {
          manifest.files.push(XUNITY_CJK_FONT_FILE);
          await fsp
            .writeFile(melonManifestFile(resolved), JSON.stringify(manifest, null, 2), 'utf8')
            .catch(() => undefined);
        }
      }
    }
    if (await isFile(fontPath)) tmpFontFallback = XUNITY_CJK_FONT_FILE;
    osFont = await detectCjkOsFont();
  }
  const next = applyAutoTranslatorSettings(current, {
    languageFrom: opts.languageFrom,
    languageTo: opts.languageTo,
    bridgeUrl: opts.bridgeUrl,
    tmpFontFallback,
    osFont,
  });
  if (next !== current || !(await isFile(cfg))) {
    await fsp.mkdir(path.dirname(cfg), { recursive: true });
    await fsp.writeFile(cfg, next, 'utf8');
  }
  // 确保当前目标语言的译文目录存在，方便检测与写入
  const langDir = melon
    ? path.join(resolved, 'AutoTranslator', 'Translation', opts.languageTo, 'Text')
    : path.join(resolved, 'BepInEx', 'Translation', opts.languageTo, 'Text');
  await fsp.mkdir(langDir, { recursive: true }).catch(() => undefined);
  return true;
}

// ---------------- 下载与解压 ----------------

async function downloadTo(url: string, dest: string, onProgress: (received: number, total: number) => void): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10 * 60 * 1000);
  let handle: fsp.FileHandle | undefined;
  try {
    const res = await fetch(url, { redirect: 'follow', signal: controller.signal });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const total = Number(res.headers.get('content-length') ?? 0) || 0;
    const reader = res.body.getReader();
    handle = await fsp.open(dest, 'w');
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.length) {
        await handle.write(value);
        received += value.length;
        onProgress(received, total);
      }
    }
    if (received < 1000) throw new Error('下载内容不完整');
  } finally {
    clearTimeout(timer);
    await handle?.close().catch(() => undefined);
  }
}

async function ensurePackage(
  pkg: RuntimePackage,
  cacheDir: string,
  onProgress?: (msg: string) => void,
  bundledDir?: string,
): Promise<string> {
  const dest = path.join(cacheDir, pkg.file);
  const minBytes = pkg.minBytes ?? 50_000;
  try {
    const st = await fsp.stat(dest);
    if (st.isFile() && st.size > minBytes) {
      onProgress?.(`使用已缓存的 ${pkg.label}`);
      return dest;
    }
  } catch {
    // 需要下载
  }
  await fsp.mkdir(cacheDir, { recursive: true });
  if (pkg.bundled && bundledDir) {
    const bundled = path.join(bundledDir, pkg.file);
    try {
      const st = await fsp.stat(bundled);
      if (st.isFile() && st.size > minBytes) {
        await fsp.copyFile(bundled, dest);
        onProgress?.(`使用随应用附带的 ${pkg.label}`);
        return dest;
      }
    } catch {
      // 回退到联网下载
    }
  }
  const tmp = `${dest}.part-${process.pid}`;
  onProgress?.(`正在下载 ${pkg.label}（约 ${(pkg.approxBytes / 1024 / 1024).toFixed(1)} MB）…`);
  let lastTick = 0;
  let lastPct = -1;
  try {
    await downloadTo(pkg.url, tmp, (received, total) => {
      const now = Date.now();
      const knownTotal = total || pkg.approxBytes;
      const pct = Math.min(100, Math.floor((received / knownTotal) * 100));
      if (pct !== lastPct && (now - lastTick > 1200 || pct === 100)) {
        lastTick = now;
        lastPct = pct;
        onProgress?.(
          `正在下载 ${pkg.label}：${(received / 1024 / 1024).toFixed(1)} / ${(knownTotal / 1024 / 1024).toFixed(1)} MB（${pct}%）`,
        );
      }
    });
    const st = await fsp.stat(tmp);
    if (st.size < minBytes) throw new Error('下载内容不完整');
    await fsp.rm(dest, { force: true }).catch(() => undefined);
    await fsp.rename(tmp, dest);
    onProgress?.(`已下载 ${pkg.label}`);
    return dest;
  } catch (err: any) {
    await fsp.rm(tmp, { force: true }).catch(() => undefined);
    throw new Error(`下载 ${pkg.label} 失败：${err?.message ?? err}。请检查网络后重试。`);
  }
}

function makeRecorder(root: string): {
  files: Set<string>;
  dirs: Set<string>;
  recordDir: (absDir: string) => Promise<void>;
} {
  const resolvedRoot = path.resolve(root);
  const files = new Set<string>();
  const dirs = new Set<string>();

  const recordDir = async (absDir: string): Promise<void> => {
    const abs = path.resolve(absDir);
    if (abs === resolvedRoot || !abs.startsWith(resolvedRoot + path.sep)) return;
    if (await isDir(abs)) return;
    // 逐级创建并记录（只记录由我们新建的目录）
    const chain: string[] = [];
    let cur = abs;
    while (cur !== resolvedRoot && cur.startsWith(resolvedRoot + path.sep)) {
      if (await isDir(cur)) break;
      chain.push(cur);
      cur = path.dirname(cur);
    }
    for (const dir of chain.reverse()) {
      await fsp.mkdir(dir, { recursive: true });
      dirs.add(toPosix(path.relative(resolvedRoot, dir)));
    }
  };

  return { files, dirs, recordDir };
}

async function extractZip(
  zipPath: string,
  targetRoot: string,
  rec: ReturnType<typeof makeRecorder>,
  recordBase?: string,
): Promise<void> {
  const resolvedTarget = path.resolve(targetRoot);
  const base = path.resolve(recordBase ?? targetRoot);
  const zip = new AdmZip(zipPath);
  const entries = zip.getEntries();
  for (const entry of entries) {
    const name = String(entry.entryName || '').replace(/\\/g, '/');
    if (!name || name.startsWith('__MACOSX/')) continue;
    const parts = name.split('/');
    if (name.startsWith('/') || /^[a-zA-Z]:/.test(name) || parts.includes('..')) continue;
    const target = path.resolve(resolvedTarget, name);
    if (target !== resolvedTarget && !target.startsWith(resolvedTarget + path.sep)) continue;
    if (entry.isDirectory) {
      await rec.recordDir(target);
      continue;
    }
    await rec.recordDir(path.dirname(target));
    await fsp.writeFile(target, entry.getData());
    // 新建或覆盖的同名文件都记录下来，卸载时会移除
    rec.files.add(toPosix(path.relative(base, target)));
  }
}

function msgOf(err: any): string {
  return err?.message ?? String(err);
}

// ---------------- 安装：IL2CPP → MelonLoader + XUnity(MelonMod) ----------------

async function installMelonRuntime(root: string, opts: InstallUnityRuntimeOptions): Promise<UnityRuntimeStatus> {
  const progress = (msg: string) => opts.onProgress?.(msg);
  const prev = await readManifest(root);
  if (prev && prev.provider !== 'melonloader') {
    throw new Error('该项目此前安装的是 BepInEx 版运行时组件，请先点击“卸载组件”再重新安装。');
  }
  const before = await detectUnityRuntime(root);
  const arch: 'x64' | 'x86' = before.arch === 'x86' ? 'x86' : 'x64';
  if (before.arch === 'unknown') progress('未识别到可执行文件架构，将按 x64 处理');
  // prev 属于其它 provider 的情况已在上方拦截；此处的历史记录只可能是 MelonLoader 版
  const sameProviderPrev = prev ?? null;

  const winhttp = path.join(root, 'winhttp.dll');
  const hasWinhttp = await isFile(winhttp);
  const melonDir = path.join(root, 'MelonLoader');
  const hasMelonDir = await isDir(melonDir);
  const melonPreexisting = hasMelonDir && hasWinhttp && !sameProviderPrev;
  const loaderExists = hasMelonDir && hasWinhttp;

  if (hasWinhttp && !hasMelonDir) {
    throw new Error(
      '游戏目录中已存在 winhttp.dll（可能来自 BepInEx 或其它代理插件），它与 MelonLoader 的注入代理同名，无法共存。请先移除该文件及 BepInEx 相关文件后再点击一键安装。',
    );
  }
  if (!loaderExists && ((await isDir(path.join(root, 'BepInEx', 'core'))) || (await isFile(path.join(root, 'doorstop_config.ini'))))) {
    throw new Error(
      '检测到游戏目录中已有 BepInEx。MelonLoader 与 BepInEx 不能同时注入，请先手动移除 BepInEx（winhttp.dll、doorstop_config.ini、BepInEx 目录）后再安装。',
    );
  }
  if (before.xunityInstalled && !sameProviderPrev) {
    throw new Error(
      '检测到游戏目录中已有非游译安装的 XUnity.AutoTranslator（Mods / UserLibs）。为避免卸载时误删你原有的插件，请先手动移除后再点击一键安装。',
    );
  }

  const rec = makeRecorder(root);
  if (sameProviderPrev) {
    for (const f of sameProviderPrev.files) rec.files.add(f);
    for (const d of sameProviderPrev.dirs) rec.dirs.add(d);
  }

  // 1) MelonLoader 本体
  const melonPkg = arch === 'x86' ? RUNTIME_PACKAGES.melonloaderX86 : RUNTIME_PACKAGES.melonloaderX64;
  let loaderInstalledByYuyi: boolean;
  if (!loaderExists) {
    progress(`正在准备 ${melonPkg.label}…`);
    const zip = await ensurePackage(melonPkg, opts.cacheDir, progress, opts.bundledDir);
    progress(`正在解压 ${melonPkg.label} 到游戏目录…`);
    await extractZip(zip, root, rec);
    loaderInstalledByYuyi = true;
  } else {
    progress(melonPreexisting ? '检测到游戏目录已有 MelonLoader，复用现有加载器' : '检测到已安装 MelonLoader，跳过加载器安装');
    loaderInstalledByYuyi = sameProviderPrev ? sameProviderPrev.bepinexInstalledByYuyi : false;
  }

  // 2) XUnity.AutoTranslator（MelonMod 版）
  const xuPkg = RUNTIME_PACKAGES.xunityMelonIl2cpp;
  progress(`正在准备 ${xuPkg.label}…`);
  const xuZip = await ensurePackage(xuPkg, opts.cacheDir, progress, opts.bundledDir);
  progress('正在解压 XUnity.AutoTranslator…');
  await extractZip(xuZip, root, rec);

  // 2.1) TMP 中文字体回退资源：复制到游戏根目录（XUnity 的 FallbackFontTextMeshPro 按相对游戏根目录加载）
  //      游戏自带的 TextMeshPro 字体通常只有拉丁字形，中文译文缺字会显示为方块
  const cjkFontSrc = opts.bundledDir ? path.join(opts.bundledDir, XUNITY_CJK_FONT_FILE) : undefined;
  const cjkFontDest = path.join(root, XUNITY_CJK_FONT_FILE);
  if (cjkFontSrc && (await isFile(cjkFontSrc))) {
    progress('正在安装 TMP 中文字体（避免译文显示为方块）…');
    await fsp.copyFile(cjkFontSrc, cjkFontDest);
    rec.files.add(XUNITY_CJK_FONT_FILE);
  } else if (await isFile(cjkFontDest)) {
    rec.files.add(XUNITY_CJK_FONT_FILE);
  }

  // 3) IL2CPP 代码生成依赖（预置后 MelonLoader 首次启动可直接离线生成互操作程序集）
  const genDir = path.join(melonDir, 'Dependencies', 'Il2CppAssemblyGenerator');
  const melonInfo: NonNullable<RuntimeManifest['melon']> = {
    melonLoaderVersion: melonPkg.label,
  };

  progress(`正在准备 ${RUNTIME_PACKAGES.cpp2il.label}…`);
  const cpp2ilZip = await ensurePackage(RUNTIME_PACKAGES.cpp2il, opts.cacheDir, progress, opts.bundledDir);
  const cpp2ilDest = path.join(genDir, 'Cpp2IL', 'Cpp2IL.exe');
  await rec.recordDir(path.dirname(cpp2ilDest));
  progress('正在预置 IL2CPP 代码还原工具 Cpp2IL…');
  await fsp.copyFile(cpp2ilZip, cpp2ilDest);
  rec.files.add(toPosix(path.relative(root, cpp2ilDest)));
  melonInfo.cpp2ilVersion = CPP2IL_VERSION;

  progress(`正在准备 ${RUNTIME_PACKAGES.cpp2ilScrs.label}…`);
  const scrsZip = await ensurePackage(RUNTIME_PACKAGES.cpp2ilScrs, opts.cacheDir, progress, opts.bundledDir);
  const scrsDest = path.join(genDir, 'Cpp2IL', 'Plugins', 'Cpp2IL.Plugin.StrippedCodeRegSupport.dll');
  await rec.recordDir(path.dirname(scrsDest));
  await fsp.copyFile(scrsZip, scrsDest);
  rec.files.add(toPosix(path.relative(root, scrsDest)));
  melonInfo.scrsVersion = CPP2IL_VERSION;

  const unityVersion = before.unityVersion ?? (await detectUnityVersion(root));
  if (unityVersion) {
    try {
      const udPkg = unityDependenciesPackage(unityVersion);
      progress(`正在准备 Unity ${unityVersion} 依赖程序集…`);
      const udZip = await ensurePackage(udPkg, opts.cacheDir, progress, opts.bundledDir);
      const udDest = path.join(genDir, 'UnityDependencies');
      progress(`正在预置 Unity ${unityVersion} 依赖程序集…`);
      await rec.recordDir(udDest);
      await extractZip(udZip, udDest, rec, root);
      melonInfo.unityDepsVersion = unityVersion;
    } catch (err: any) {
      progress(`未能预置 Unity ${unityVersion} 依赖（${msgOf(err)}）；首次启动时 MelonLoader 会尝试自行获取`);
    }
  } else {
    progress('未能识别游戏使用的 Unity 版本，跳过 Unity 依赖预置（首次启动时由 MelonLoader 自动获取）');
  }

  const dotnetDir = path.join(melonDir, 'Dependencies', 'dotnet');
  const dotnetReady = (await isDir(path.join(dotnetDir, 'host'))) || (await isDir(path.join(root, 'dotnet', 'host')));
  if (!dotnetReady) {
    try {
      const dnPkg = arch === 'x86' ? RUNTIME_PACKAGES.dotnetRuntimeX86 : RUNTIME_PACKAGES.dotnetRuntimeX64;
      progress(`正在准备 ${dnPkg.label}…`);
      const dnZip = await ensurePackage(dnPkg, opts.cacheDir, progress, opts.bundledDir);
      progress(`正在预置 ${dnPkg.label}…`);
      await rec.recordDir(dotnetDir);
      await extractZip(dnZip, dotnetDir, rec, root);
      melonInfo.dotnetPlaced = true;
    } catch (err: any) {
      progress(`未能预置 .NET 运行时（${msgOf(err)}）；首次启动时 MelonLoader 会尝试自动安装`);
    }
  }

  // 4) IL2CPP 生成器配置 Config.cfg（TOML 格式，键名与 setIniValue 兼容）
  const genCfgPath = path.join(genDir, 'Config.cfg');
  const genCfgExisted = await isFile(genCfgPath);
  let genCfg = genCfgExisted ? await fsp.readFile(genCfgPath, 'utf8') : '[Il2CppAssemblyGenerator]\nOldFiles = [ ]\n';
  if (!/^\s*\[Il2CppAssemblyGenerator\]\s*$/im.test(genCfg)) genCfg = `[Il2CppAssemblyGenerator]\n${genCfg}`;
  genCfg = setIniValue(genCfg, 'Il2CppAssemblyGenerator', 'DumperVersion', `"${CPP2IL_VERSION}"`);
  genCfg = setIniValue(genCfg, 'Il2CppAssemblyGenerator', 'DumperSCRSVersion', `"${CPP2IL_VERSION}"`);
  if (melonInfo.unityDepsVersion) {
    genCfg = setIniValue(genCfg, 'Il2CppAssemblyGenerator', 'UnityVersion', `"${melonInfo.unityDepsVersion}"`);
  }
  if (genCfgExisted && !loaderInstalledByYuyi) {
    const bak = path.join(root, 'AutoTranslator', '.yuyi-gencfg-backup.cfg');
    await rec.recordDir(path.dirname(bak));
    await fsp.copyFile(genCfgPath, bak);
    rec.files.add(toPosix(path.relative(root, bak)));
    melonInfo.genConfigBackup = toPosix(path.relative(root, bak));
  } else if (!genCfgExisted) {
    await rec.recordDir(path.dirname(genCfgPath));
    rec.files.add(toPosix(path.relative(root, genCfgPath)));
  }
  await fsp.writeFile(genCfgPath, genCfg, 'utf8');

  // 5) MelonLoader 的 UserData/Loader.cfg：开启 IL2CPP 生成器离线模式，避免联网卡顿
  const loaderCfgPath = path.join(root, 'UserData', 'Loader.cfg');
  if (await isFile(loaderCfgPath)) {
    const cur = await fsp.readFile(loaderCfgPath, 'utf8');
    const next = setIniValue(cur, 'unityengine', 'force_offline_generation', 'true');
    if (next !== cur) {
      if (!loaderInstalledByYuyi) {
        const bak = path.join(root, 'AutoTranslator', '.yuyi-loadercfg-backup.cfg');
        await rec.recordDir(path.dirname(bak));
        await fsp.copyFile(loaderCfgPath, bak);
        rec.files.add(toPosix(path.relative(root, bak)));
        melonInfo.loaderConfigBackup = toPosix(path.relative(root, bak));
      }
      await fsp.writeFile(loaderCfgPath, next, 'utf8');
    }
  } else {
    progress('正在写入 MelonLoader 配置…');
    await rec.recordDir(path.dirname(loaderCfgPath));
    await fsp.writeFile(loaderCfgPath, MELON_LOADER_CFG_TEMPLATE, 'utf8');
    rec.files.add(toPosix(path.relative(root, loaderCfgPath)));
    melonInfo.loaderConfigCreated = true;
  }

  // 6) XUnity 配置 AutoTranslator/Config.ini
  const cfg = melonConfigFile(root);
  const cfgExisted = await isFile(cfg);
  const prevManaged = sameProviderPrev?.configManaged === true;
  let configCreated: boolean;
  let configBackup: string | undefined;
  if (cfgExisted) {
    if (prevManaged) {
      configCreated = sameProviderPrev?.configCreated ?? false;
      configBackup = sameProviderPrev?.configBackup;
      if (configBackup && !(await isFile(path.join(root, configBackup)))) configBackup = undefined;
    } else {
      const bak = path.join(root, 'AutoTranslator', '.yuyi-config-backup.ini');
      await rec.recordDir(path.dirname(bak));
      await fsp.copyFile(cfg, bak);
      configBackup = toPosix(path.relative(root, bak));
      rec.files.add(configBackup);
      configCreated = false;
    }
  } else {
    configCreated = true;
    configBackup = undefined;
  }
  const settings = {
    languageFrom: opts.languageFrom,
    languageTo: opts.languageTo,
    bridgeUrl: opts.bridgeUrl,
    tmpFontFallback: (await isFile(cjkFontDest)) ? XUNITY_CJK_FONT_FILE : undefined,
    osFont: await detectCjkOsFont(),
  };
  const currentCfg = cfgExisted ? await fsp.readFile(cfg, 'utf8') : MELON_AUTOTRANSLATOR_CONFIG_TEMPLATE;
  const nextCfg = applyAutoTranslatorSettings(currentCfg, settings);
  await rec.recordDir(path.dirname(cfg));
  if (!cfgExisted) rec.files.add(toPosix(path.relative(root, cfg)));
  await fsp.writeFile(cfg, nextCfg, 'utf8');
  // 预创建译文目录，便于立即检测并开始监听
  await rec.recordDir(path.join(root, 'AutoTranslator', 'Translation', opts.languageTo, 'Text'));

  // 7) 写入清单
  const manifest: RuntimeManifest = {
    schema: 1,
    provider: 'melonloader',
    installedAt: Date.now(),
    bepinexVersion: melonPkg.label,
    xunityVersion: xuPkg.label,
    bepinexInstalledByYuyi: loaderInstalledByYuyi,
    configManaged: true,
    configCreated,
    configBackup,
    files: [...rec.files],
    dirs: [...rec.dirs],
    melon: melonInfo,
  };
  const mf = melonManifestFile(root);
  await fsp.mkdir(path.dirname(mf), { recursive: true });
  await fsp.writeFile(mf, JSON.stringify(manifest, null, 2), 'utf8');
  progress('运行时组件已就绪');
  return detectUnityRuntime(root);
}

async function uninstallMelonRuntime(root: string, manifest: RuntimeManifest, hint?: RuntimeHint): Promise<UnityRuntimeStatus> {
  const inside = (rel: string): string | null => {
    const abs = path.resolve(root, rel);
    return abs === root || abs.startsWith(root + path.sep) ? abs : null;
  };
  const loaderByYuyi = manifest.bepinexInstalledByYuyi;
  if (loaderByYuyi) {
    // MelonLoader 本身由游译安装：整个 MelonLoader 目录（含 .NET 运行时、IL2CPP 生成产物）与 AutoTranslator（配置 + 译文）一并清理
    await fsp.rm(path.join(root, 'MelonLoader'), { recursive: true, force: true }).catch(() => undefined);
    if (manifest.configManaged) {
      await fsp.rm(path.join(root, 'AutoTranslator'), { recursive: true, force: true }).catch(() => undefined);
    }
    for (const rel of manifest.files) {
      if (rel.startsWith('MelonLoader/') || rel.startsWith('AutoTranslator/')) continue;
      const abs = inside(rel);
      if (abs) await fsp.rm(abs, { force: true }).catch(() => undefined);
    }
    const dirs = [...manifest.dirs].sort((a, b) => b.split('/').length - a.split('/').length);
    for (const rel of dirs) {
      if (rel === 'MelonLoader' || rel.startsWith('MelonLoader/') || rel === 'AutoTranslator' || rel.startsWith('AutoTranslator/')) continue;
      const abs = inside(rel);
      // 这些目录都是游译创建且只包含游译解压/写入的内容（如 Mods、UserLibs、UserData），可递归清理
      if (abs) await fsp.rm(abs, { recursive: true, force: true }).catch(() => undefined);
    }
  } else {
    // MelonLoader 为项目原有：先恢复备份配置，再只移除游译加入的文件
    const cfg = melonConfigFile(root);
    if (manifest.configBackup) {
      const bak = inside(manifest.configBackup);
      if (bak && (await isFile(bak))) {
        await fsp.mkdir(path.dirname(cfg), { recursive: true });
        await fsp.copyFile(bak, cfg).catch(() => undefined);
        await fsp.rm(bak, { force: true }).catch(() => undefined);
      }
    } else if (manifest.configCreated) {
      await fsp.rm(cfg, { force: true }).catch(() => undefined);
    }
    const loaderCfgPath = path.join(root, 'UserData', 'Loader.cfg');
    if (manifest.melon?.loaderConfigBackup) {
      const bak = inside(manifest.melon.loaderConfigBackup);
      if (bak && (await isFile(bak))) {
        await fsp.copyFile(bak, loaderCfgPath).catch(() => undefined);
        await fsp.rm(bak, { force: true }).catch(() => undefined);
      }
    } else if (manifest.melon?.loaderConfigCreated) {
      await fsp.rm(loaderCfgPath, { force: true }).catch(() => undefined);
    }
    if (manifest.melon?.genConfigBackup) {
      const bak = inside(manifest.melon.genConfigBackup);
      if (bak && (await isFile(bak))) {
        const genCfg = path.join(root, 'MelonLoader', 'Dependencies', 'Il2CppAssemblyGenerator', 'Config.cfg');
        await fsp.copyFile(bak, genCfg).catch(() => undefined);
        await fsp.rm(bak, { force: true }).catch(() => undefined);
      }
    }
    for (const rel of manifest.files) {
      const abs = inside(rel);
      if (abs) await fsp.rm(abs, { force: true }).catch(() => undefined);
    }
    // 译文目录中游译写入的 yuyi_*.txt 一并清理（XUnity 自己捕获的 _AutoGeneratedTranslations.txt 保留）
    try {
      const trDir = path.join(root, 'AutoTranslator', 'Translation');
      for (const lang of await fsp.readdir(trDir, { withFileTypes: true })) {
        if (!lang.isDirectory()) continue;
        const textDir = path.join(trDir, lang.name, 'Text');
        try {
          for (const f of await fsp.readdir(textDir)) {
            if (/^yuyi_/i.test(f)) await fsp.rm(path.join(textDir, f), { force: true }).catch(() => undefined);
          }
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
    const dirs = [...manifest.dirs].sort((a, b) => b.split('/').length - a.split('/').length);
    for (const rel of dirs) {
      const abs = inside(rel);
      if (abs) await fsp.rmdir(abs).catch(() => undefined);
    }
  }
  await fsp.rm(melonManifestFile(root), { force: true }).catch(() => undefined);
  // 清理可能残留的空目录
  for (const rel of ['AutoTranslator', 'Mods', 'UserLibs', 'UserData', 'Plugins']) {
    await fsp.rmdir(path.join(root, rel)).catch(() => undefined);
  }
  return detectUnityRuntime(root, hint);
}

// ---------------- 安装：Mono → BepInEx 5 + XUnity(BepInEx) ----------------

async function installBepinexRuntime(root: string, opts: InstallUnityRuntimeOptions): Promise<UnityRuntimeStatus> {
  const progress = (msg: string) => opts.onProgress?.(msg);
  const before = await detectUnityRuntime(root);
  if (before.arch === 'unknown') progress('未识别到可执行文件架构，将按 x64 处理');
  const arch: 'x64' | 'x86' = before.arch === 'x86' ? 'x86' : 'x64';
  const bePkg = arch === 'x86' ? RUNTIME_PACKAGES.bepinexMonoX86 : RUNTIME_PACKAGES.bepinexMonoX64;
  const xuPkg = RUNTIME_PACKAGES.xunityMono;
  const prev = await readManifest(root);
  if (prev && prev.provider === 'melonloader') {
    throw new Error('该项目此前安装的是 MelonLoader 版运行时组件，请先点击“卸载组件”再重新安装。');
  }
  if (before.xunityInstalled && !prev) {
    throw new Error(
      '检测到游戏目录中已有非游译安装的 XUnity.AutoTranslator。为避免卸载时误删你原有的插件，请先手动移除 BepInEx/plugins/XUnity.AutoTranslator（或整个 BepInEx 目录）后再点击一键安装。',
    );
  }
  if (prev && prev.provider === 'bepinex' && prev.bepinexInstalledByYuyi === false && !before.loaderInstalled) {
    // 加载器已被手动删除：允许重装
  }
  const rec = makeRecorder(root);
  for (const f of prev?.files ?? []) rec.files.add(f);
  for (const d of prev?.dirs ?? []) rec.dirs.add(d);

  // 1) BepInEx
  const needBepinex = !before.loaderInstalled;
  let bepinexInstalledByYuyi: boolean;
  if (needBepinex) {
    progress(`正在准备 ${bePkg.label}…`);
    const beZip = await ensurePackage(bePkg, opts.cacheDir, progress);
    progress(`正在解压 ${bePkg.label} 到游戏目录…`);
    await extractZip(beZip, root, rec);
    bepinexInstalledByYuyi = true;
  } else {
    progress('检测到已安装 BepInEx，跳过其安装');
    bepinexInstalledByYuyi = prev ? prev.bepinexInstalledByYuyi : false;
  }

  // 2) XUnity.AutoTranslator
  progress(`正在准备 ${xuPkg.label}…`);
  const xuZip = await ensurePackage(xuPkg, opts.cacheDir, progress);
  progress('正在解压 XUnity.AutoTranslator…');
  await extractZip(xuZip, root, rec);

  // 3) 写入配置
  const cfg = bepinexConfigFile(root);
  const cfgExisted = await isFile(cfg);
  const prevManaged = prev?.configManaged === true;
  let configCreated: boolean;
  let configBackup: string | undefined;
  if (cfgExisted) {
    if (prevManaged) {
      configCreated = prev?.configCreated ?? false;
      configBackup = prev?.configBackup;
      if (configBackup && !(await isFile(path.join(root, configBackup)))) configBackup = undefined;
    } else {
      // 用户已有自己的配置：先备份，卸载时恢复
      const bak = bepinexBackupFile(root);
      await fsp.mkdir(path.dirname(bak), { recursive: true });
      await fsp.copyFile(cfg, bak);
      configBackup = toPosix(path.relative(root, bak));
      rec.files.add(configBackup);
      configCreated = false;
    }
  } else {
    configCreated = true;
    configBackup = undefined;
  }
  const settings = {
    languageFrom: opts.languageFrom,
    languageTo: opts.languageTo,
    bridgeUrl: opts.bridgeUrl,
  };
  const currentCfg = cfgExisted ? await fsp.readFile(cfg, 'utf8') : buildMinimalAutoTranslatorConfig(settings);
  const nextCfg = applyAutoTranslatorSettings(currentCfg, settings);
  await rec.recordDir(path.dirname(cfg));
  if (!cfgExisted) rec.files.add(toPosix(path.relative(root, cfg)));
  await fsp.writeFile(cfg, nextCfg, 'utf8');
  // 预创建译文目录，便于立即检测并开始监听
  await rec.recordDir(path.join(root, 'BepInEx', 'Translation', opts.languageTo, 'Text'));

  // 4) 写入清单
  const manifest: RuntimeManifest = {
    schema: 1,
    provider: 'bepinex',
    installedAt: Date.now(),
    bepinexVersion: bePkg.label,
    xunityVersion: xuPkg.label,
    bepinexInstalledByYuyi: bepinexInstalledByYuyi,
    configManaged: true,
    configCreated,
    configBackup,
    files: [...rec.files],
    dirs: [...rec.dirs],
  };
  await fsp.mkdir(path.join(root, 'BepInEx'), { recursive: true });
  await fsp.writeFile(bepinexManifestFile(root), JSON.stringify(manifest, null, 2), 'utf8');
  progress('运行时组件已就绪');
  return detectUnityRuntime(root);
}

async function uninstallBepinexRuntime(root: string, manifest: RuntimeManifest, hint?: RuntimeHint): Promise<UnityRuntimeStatus> {
  const inside = (rel: string): string | null => {
    const abs = path.resolve(root, rel);
    return abs === root || abs.startsWith(root + path.sep) ? abs : null;
  };
  const cfg = bepinexConfigFile(root);
  if (manifest.bepinexInstalledByYuyi) {
    // BepInEx 本身由游译安装：整个 BepInEx 目录（含运行期生成的缓存与译文）与 dotnet 运行时一并清理
    await fsp.rm(path.join(root, 'BepInEx'), { recursive: true, force: true }).catch(() => undefined);
    if (manifest.dirs.includes('dotnet') || manifest.files.some((f) => f.startsWith('dotnet/'))) {
      await fsp.rm(path.join(root, 'dotnet'), { recursive: true, force: true }).catch(() => undefined);
    }
    for (const rel of manifest.files) {
      if (rel.startsWith('BepInEx/') || rel.startsWith('dotnet/')) continue;
      const abs = inside(rel);
      if (abs) await fsp.rm(abs, { force: true }).catch(() => undefined);
    }
    for (const rel of manifest.dirs) {
      const abs = inside(rel);
      if (abs) await fsp.rm(abs, { recursive: true, force: true }).catch(() => undefined);
    }
  } else {
    // BepInEx 为项目原有：先恢复备份配置，再移除游译加入的 XUnity 文件
    if (manifest.configBackup) {
      const bak = inside(manifest.configBackup);
      if (bak && (await isFile(bak))) {
        await fsp.mkdir(path.dirname(cfg), { recursive: true });
        await fsp.copyFile(bak, cfg).catch(() => undefined);
        await fsp.rm(bak, { force: true }).catch(() => undefined);
      }
    } else if (manifest.configCreated) {
      await fsp.rm(cfg, { force: true }).catch(() => undefined);
    }
    for (const rel of manifest.files) {
      const abs = inside(rel);
      if (abs) await fsp.rm(abs, { force: true }).catch(() => undefined);
    }
    const dirs = [...manifest.dirs].sort((a, b) => b.split('/').length - a.split('/').length);
    for (const rel of dirs) {
      const abs = inside(rel);
      if (abs) await fsp.rmdir(abs).catch(() => undefined);
    }
  }
  await fsp.rm(bepinexManifestFile(root), { force: true }).catch(() => undefined);
  // 清理可能残留的空 BepInEx 目录
  const beDir = path.join(root, 'BepInEx');
  for (const sub of ['plugins', 'config', 'Translation', 'core', 'patchers', 'cache', 'interop']) {
    await fsp.rmdir(path.join(beDir, sub)).catch(() => undefined);
  }
  await fsp.rmdir(beDir).catch(() => undefined);
  return detectUnityRuntime(root, hint);
}

// ---------------- 安装 / 卸载入口 ----------------

export async function installUnityRuntime(root: string, opts: InstallUnityRuntimeOptions): Promise<UnityRuntimeStatus> {
  const resolved = path.resolve(root);
  if (!(await isDir(resolved))) throw new Error('游戏目录不存在（可能已被移动或移除）');
  const backend = await detectBackend(resolved);
  if (backend === 'unknown') {
    throw new Error('无法判断该 Unity 游戏的脚本后端（未找到 GameAssembly.dll 或 *_Data/Managed/Assembly-CSharp.dll），暂不支持自动安装运行时组件。');
  }
  if (backend === 'IL2CPP') return installMelonRuntime(resolved, opts);
  return installBepinexRuntime(resolved, opts);
}

export async function uninstallUnityRuntime(root: string, hint?: RuntimeHint): Promise<UnityRuntimeStatus> {
  const resolved = path.resolve(root);
  const manifest = await readManifest(resolved);
  if (!manifest) {
    // 没有游译的安装记录：不触碰游戏目录（非游译安装的运行时不会被误删），直接返回当前状态
    return detectUnityRuntime(resolved, hint);
  }
  if (manifest.provider === 'melonloader') return uninstallMelonRuntime(resolved, manifest, hint);
  return uninstallBepinexRuntime(resolved, manifest, hint);
}
