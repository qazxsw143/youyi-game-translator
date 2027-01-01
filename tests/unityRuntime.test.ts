import test from 'node:test';
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import AdmZip from 'adm-zip';
import {
  CPP2IL_VERSION,
  DOTNET_RUNTIME_VERSION,
  MELONLOADER_VERSION,
  RUNTIME_PACKAGES,
  XUNITY_CJK_FONT_FILE,
  applyAutoTranslatorSettings,
  buildMinimalAutoTranslatorConfig,
  detectUnityRuntime,
  detectUnityVersion,
  installUnityRuntime,
  syncUnityRuntimeConfig,
  uninstallUnityRuntime,
} from '../src/main/unityRuntime';
import { UnityBridgeServer } from '../src/main/unityBridgeServer';
import { findUnityExe } from '../src/core/unity';

function fakePe(machine: number): Buffer {
  const buf = Buffer.alloc(512);
  buf.writeUInt16LE(0x5a4d, 0); // MZ
  buf.writeUInt32LE(0x80, 0x3c); // e_lfanew
  buf.writeUInt32LE(0x00004550, 0x80); // PE\0\0
  buf.writeUInt16LE(machine, 0x84);
  return buf;
}

function makeZip(dest: string, files: Record<string, string | Buffer>): void {
  const zip = new AdmZip();
  for (const [name, content] of Object.entries(files)) {
    zip.addFile(name, Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8'));
  }
  zip.writeZip(dest);
}

async function scratchDir(prefix: string): Promise<string> {
  return fsp.mkdtemp(path.join(os.tmpdir(), `yuyi-${prefix}-`));
}

const UNITY_VERSION = '2020.3.35';

async function fakeIl2CppGame(root: string): Promise<void> {
  await fsp.mkdir(path.join(root, 'Solas City Heroes_Data'), { recursive: true });
  await fsp.writeFile(path.join(root, 'GameAssembly.dll'), fakePe(0x8664));
  await fsp.writeFile(
    path.join(root, 'UnityPlayer.dll'),
    Buffer.concat([
      fakePe(0x8664),
      Buffer.from('\u0000UnityPlayer\u00002018.3.0a1\u0000build 2020.3.35f1\u0000release 2020.3.35f1\u0000', 'latin1'),
    ]),
  );
  await fsp.writeFile(path.join(root, 'Solas City Heroes.exe'), fakePe(0x8664));
}

async function fakeMonoGame(root: string): Promise<void> {
  await fsp.mkdir(path.join(root, 'MyGame_Data', 'Managed'), { recursive: true });
  await fsp.writeFile(path.join(root, 'MyGame_Data', 'Managed', 'Assembly-CSharp.dll'), 'mono-assembly');
  await fsp.writeFile(path.join(root, 'UnityPlayer.dll'), fakePe(0x8664));
  await fsp.writeFile(path.join(root, 'MyGame.exe'), fakePe(0x8664));
}

const pad = () => crypto.randomBytes(60 * 1024);

async function fakeMelonCaches(cacheDir: string, arch: 'x64' | 'x86' = 'x64'): Promise<void> {
  await fsp.mkdir(cacheDir, { recursive: true });
  // MelonLoader 本体
  const ml = (arch === 'x86' ? RUNTIME_PACKAGES.melonloaderX86 : RUNTIME_PACKAGES.melonloaderX64).file;
  makeZip(path.join(cacheDir, ml), {
    'winhttp.dll': 'melon-proxy',
    'MelonLoader/net6/MelonLoader.dll': 'melon-loader',
    'MelonLoader/Dependencies/Il2CppAssemblyGenerator/Il2CppAssemblyGenerator.dll': 'il2cpp-gen',
    'MelonLoader/Dependencies/Il2CppAssemblyGenerator/Il2CppAssemblyGenerator.deps.json': '{}',
    'MelonLoader/Dependencies/pad.bin': pad(),
  });
  // XUnity AutoTranslator（MelonMod IL2CPP）
  makeZip(path.join(cacheDir, RUNTIME_PACKAGES.xunityMelonIl2cpp.file), {
    'Mods/XUnity.AutoTranslator.Plugin.MelonMod.dll': 'melonmod',
    'Mods/README (AutoTranslator).md': 'readme',
    'UserLibs/ExIni.dll': 'exini',
    'UserLibs/XUnity.AutoTranslator.Plugin.Core.dll': 'xunity-core',
    'UserLibs/XUnity.AutoTranslator.Plugin.ExtProtocol.dll': 'xunity-ext',
    'UserLibs/XUnity.Common.dll': Buffer.concat([
      Buffer.from('xunity-common'),
      Buffer.from('Il2CppTMPro.TMP_Text', 'utf16le'),
    ]),
    'UserLibs/XUnity.ResourceRedirector.dll': 'xunity-rr',
    'UserLibs/Translators/CustomTranslate.dll': 'custom-translate',
    'UserLibs/pad.bin': pad(),
  });
  // Cpp2IL 与插件（原始文件，非 zip）
  await fsp.writeFile(path.join(cacheDir, RUNTIME_PACKAGES.cpp2il.file), Buffer.alloc(80_000, 1));
  await fsp.writeFile(path.join(cacheDir, RUNTIME_PACKAGES.cpp2ilScrs.file), Buffer.alloc(10_000, 2));
  // Unity 依赖程序集
  makeZip(path.join(cacheDir, `MelonLoader.UnityDependencies-${UNITY_VERSION}.zip`), {
    'UnityEngine.CoreModule.dll': 'unity-core',
    'UnityEngine.dll': 'unity-engine',
    'UnityEngine.UI.dll': 'unity-ui',
    'pad.bin': pad(),
  });
  // 便携版 .NET 运行时
  makeZip(path.join(cacheDir, RUNTIME_PACKAGES.dotnetRuntimeX64.file), {
    'dotnet.exe': 'dotnet-host',
    [`host/fxr/${DOTNET_RUNTIME_VERSION}/hostfxr.dll`]: 'hostfxr',
    [`shared/Microsoft.NETCore.App/${DOTNET_RUNTIME_VERSION}/System.Private.CoreLib.dll`]: 'corelib',
    'pad.bin': pad(),
  });
}

async function fakeBepinexCaches(cacheDir: string): Promise<void> {
  await fsp.mkdir(cacheDir, { recursive: true });
  makeZip(path.join(cacheDir, RUNTIME_PACKAGES.bepinexMonoX64.file), {
    'winhttp.dll': 'doorstop-proxy',
    'doorstop_config.ini': '[General]\nenabled=true\n',
    '.doorstop_version': '4.6.0',
    'changelog.txt': 'BepInEx changelog',
    'BepInEx/core/BepInEx.Core.dll': 'core',
    'BepInEx/core/BepInEx.dll': 'core2',
    'BepInEx/pad.bin': pad(),
    'dotnet/hostfxr.dll': 'runtime',
  });
  makeZip(path.join(cacheDir, RUNTIME_PACKAGES.xunityMono.file), {
    'BepInEx/core/XUnity.Common.dll': 'common',
    'BepInEx/plugins/XUnity.AutoTranslator/XUnity.AutoTranslator.Plugin.Core.dll': 'plugin-core',
    'BepInEx/plugins/XUnity.AutoTranslator/XUnity.AutoTranslator.Plugin.BepInEx-IL2CPP.dll': 'plugin-be',
    'BepInEx/plugins/XUnity.AutoTranslator/Translators/CustomTranslate.dll': 'custom',
    'BepInEx/plugins/XUnity.AutoTranslator/pad.bin': pad(),
    'BepInEx/plugins/XUnity.ResourceRedirector/XUnity.ResourceRedirector.dll': 'rr',
    'BepInEx/plugins/README (AutoTranslator).md': 'readme',
  });
}

test('Unity 运行时（IL2CPP）：一键安装 MelonLoader + XUnity，预置生成依赖并写入配置', async () => {
  const base = await scratchDir('rt-melon');
  const root = path.join(base, 'game');
  const cacheDir = path.join(base, 'cache');
  try {
    await fakeIl2CppGame(root);
    await fakeMelonCaches(cacheDir);

    assert.equal(await detectUnityVersion(root), UNITY_VERSION);
    const before = await detectUnityRuntime(root);
    assert.equal(before.provider, 'melonloader');
    assert.equal(before.backend, 'IL2CPP');
    assert.equal(before.arch, 'x64');
    assert.equal(before.loaderInstalled, false);
    assert.equal(before.xunityInstalled, false);
    assert.equal(before.ready, false);
    assert.equal(before.installedByYuyi, false);
    assert.equal(before.unityVersion, UNITY_VERSION);
    assert.match(before.requiredLoader, /MelonLoader 0\.7\.4（x64）/);
    assert.match(before.requiredXunity, /MelonMod-IL2CPP/);
    assert.equal(findUnityExe(root) !== undefined, true);

    const progress: string[] = [];
    const status = await installUnityRuntime(root, {
      languageFrom: 'auto',
      languageTo: 'zh-CN',
      bridgeUrl: 'http://127.0.0.1:26588/translate',
      cacheDir,
      onProgress: (m) => progress.push(m),
    });
    assert.equal(status.provider, 'melonloader');
    assert.equal(status.loaderInstalled, true);
    assert.equal(status.xunityInstalled, true);
    assert.equal(status.configInstalled, true);
    assert.equal(status.configManaged, true);
    assert.equal(status.installedByYuyi, true);
    assert.equal(status.ready, true);
    assert.equal(status.warning, undefined);
    assert.match(status.loaderVersion ?? '', new RegExp(`MelonLoader ${MELONLOADER_VERSION}`));
    assert.match(status.xunityVersion ?? '', /MelonMod/);
    assert.equal(status.translationDir, path.join(root, 'AutoTranslator', 'Translation', 'zh-CN', 'Text'));
    assert.ok(progress.some((m) => m.includes('MelonLoader')));
    assert.ok(progress.some((m) => m.includes('XUnity')));

    // XUnity 配置为 CustomTranslate，指向本地翻译桥
    const cfgPath = path.join(root, 'AutoTranslator', 'Config.ini');
    const cfg = await fsp.readFile(cfgPath, 'utf8');
    assert.match(cfg, /\[Service\]\r?\nEndpoint=CustomTranslate/);
    assert.match(cfg, /\[General\][\s\S]*?Language=zh-CN/);
    assert.match(cfg, /FromLanguage=auto/);
    assert.match(cfg, /\[Custom\][\s\S]*?Url=http:\/\/127\.0\.0\.1:26588\/translate/);
    assert.match(cfg, /EnableShortDelay=True/);
    assert.match(cfg, /DisableSpamChecks=True/);
    // 默认模板中的其它键被保留
    assert.match(cfg, /\[Behaviour\][\s\S]*?MaxCharactersPerTranslation=200/);

    // 加载器与 XUnity 文件
    assert.equal(await fsp.readFile(path.join(root, 'winhttp.dll'), 'utf8'), 'melon-proxy');
    assert.equal(await fsp.readFile(path.join(root, 'Mods', 'XUnity.AutoTranslator.Plugin.MelonMod.dll'), 'utf8'), 'melonmod');
    assert.equal(await fsp.readFile(path.join(root, 'UserLibs', 'XUnity.AutoTranslator.Plugin.Core.dll'), 'utf8'), 'xunity-core');
    assert.equal(await fsp.readFile(path.join(root, 'UserLibs', 'Translators', 'CustomTranslate.dll'), 'utf8'), 'custom-translate');

    // IL2CPP 生成依赖预置
    const genDir = path.join(root, 'MelonLoader', 'Dependencies', 'Il2CppAssemblyGenerator');
    assert.equal((await fsp.stat(path.join(genDir, 'Cpp2IL', 'Cpp2IL.exe'))).size, 80_000);
    assert.equal((await fsp.stat(path.join(genDir, 'Cpp2IL', 'Plugins', 'Cpp2IL.Plugin.StrippedCodeRegSupport.dll'))).size, 10_000);
    assert.equal(await fsp.readFile(path.join(genDir, 'UnityDependencies', 'UnityEngine.CoreModule.dll'), 'utf8'), 'unity-core');
    const genCfg = await fsp.readFile(path.join(genDir, 'Config.cfg'), 'utf8');
    assert.match(genCfg, new RegExp(`DumperVersion\\s*=\\s*"${CPP2IL_VERSION.replace(/\./g, '\\.')}"`));
    assert.match(genCfg, new RegExp(`DumperSCRSVersion\\s*=\\s*"${CPP2IL_VERSION.replace(/\./g, '\\.')}"`));
    assert.match(genCfg, /UnityVersion\s*=\s*"2020\.3\.35"/);
    assert.doesNotMatch(genCfg, /GameAssemblyHash/);
    // 便携版 .NET 运行时与离线生成开关
    assert.equal(await fsp.readFile(path.join(root, 'MelonLoader', 'Dependencies', 'dotnet', 'host', 'fxr', DOTNET_RUNTIME_VERSION, 'hostfxr.dll'), 'utf8'), 'hostfxr');
    const loaderCfg = await fsp.readFile(path.join(root, 'UserData', 'Loader.cfg'), 'utf8');
    assert.match(loaderCfg, /force_offline_generation = true/);
    assert.match(loaderCfg, /\[loader\]/);

    // 端口/语言变化时同步配置，保留用户后来加进配置文件的键
    await fsp.appendFile(cfgPath, '\n[Behaviour]\nEnableTextMesh=False\n');
    const synced = await syncUnityRuntimeConfig(root, {
      languageFrom: 'en',
      languageTo: 'zh-TW',
      bridgeUrl: 'http://127.0.0.1:26590/translate',
    });
    assert.equal(synced, true);
    const cfg2 = await fsp.readFile(cfgPath, 'utf8');
    assert.match(cfg2, /Url=http:\/\/127\.0\.0\.1:26590\/translate/);
    assert.match(cfg2, /FromLanguage=en/);
    assert.match(cfg2, /Language=zh-TW/);
    assert.match(cfg2, /EnableTextMesh=False/);
    assert.equal((await fsp.stat(path.join(root, 'AutoTranslator', 'Translation', 'zh-TW', 'Text'))).isDirectory(), true);

    // 重复安装应幂等，且保留用户配置改动
    const again = await installUnityRuntime(root, {
      languageFrom: 'en',
      languageTo: 'zh-CN',
      bridgeUrl: 'http://127.0.0.1:26590/translate',
      cacheDir,
    });
    assert.equal(again.ready, true);
    assert.match(await fsp.readFile(cfgPath, 'utf8'), /EnableTextMesh=False/);

    // 卸载：移除 MelonLoader、AutoTranslator、Mods、UserLibs、UserData 与代理 dll，保留游戏本体
    const after = await uninstallUnityRuntime(root);
    assert.equal(after.provider, 'melonloader');
    assert.equal(after.loaderInstalled, false);
    assert.equal(after.xunityInstalled, false);
    assert.equal(after.configInstalled, false);
    assert.equal(after.installedByYuyi, false);
    assert.equal(after.ready, false);
    assert.equal(after.backend, 'IL2CPP');
    await assert.rejects(fsp.stat(path.join(root, 'MelonLoader')));
    await assert.rejects(fsp.stat(path.join(root, 'AutoTranslator')));
    await assert.rejects(fsp.stat(path.join(root, 'Mods')));
    await assert.rejects(fsp.stat(path.join(root, 'UserLibs')));
    await assert.rejects(fsp.stat(path.join(root, 'UserData')));
    await assert.rejects(fsp.stat(path.join(root, 'winhttp.dll')));
    assert.equal((await fsp.stat(path.join(root, 'GameAssembly.dll'))).isFile(), true);
    assert.equal((await fsp.stat(path.join(root, 'Solas City Heroes.exe'))).isFile(), true);
    assert.equal((await fsp.stat(path.join(root, 'Solas City Heroes_Data'))).isDirectory(), true);
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});

test('Unity 运行时（IL2CPP）：复用已有 MelonLoader，保留原文件并在卸载时恢复原配置', async () => {
  const base = await scratchDir('rt-melon2');
  const root = path.join(base, 'game');
  const cacheDir = path.join(base, 'cache');
  try {
    await fakeIl2CppGame(root);
    await fakeMelonCaches(cacheDir);
    const genDir = path.join(root, 'MelonLoader', 'Dependencies', 'Il2CppAssemblyGenerator');
    await fsp.mkdir(genDir, { recursive: true });
    await fsp.mkdir(path.join(root, 'UserData'), { recursive: true });
    await fsp.mkdir(path.join(root, 'AutoTranslator'), { recursive: true });
    // 用户自己安装的 MelonLoader、生成器配置、Loader 配置与 XUnity 配置
    await fsp.writeFile(path.join(root, 'winhttp.dll'), 'user-melon-proxy');
    await fsp.writeFile(path.join(root, 'MelonLoader', 'UserFile.dll'), 'user-file');
    const userGenCfg = '[Il2CppAssemblyGenerator]\nUnityVersion = "0.0.0.0"\nDumperVersion = "old"\nOldFiles = [ ]\n';
    await fsp.writeFile(path.join(genDir, 'Config.cfg'), userGenCfg);
    const userLoaderCfg = '[loader]\n# user comment\ndisable = false\n\n[unityengine]\nforce_offline_generation = false\n';
    await fsp.writeFile(path.join(root, 'UserData', 'Loader.cfg'), userLoaderCfg);
    const userXunityCfg = '[Service]\nEndpoint=GoogleTranslateV2\n\n[General]\nLanguage=en\nFromLanguage=ja\n';
    const cfgPath = path.join(root, 'AutoTranslator', 'Config.ini');
    await fsp.writeFile(cfgPath, userXunityCfg);

    const status = await installUnityRuntime(root, {
      languageFrom: 'en',
      languageTo: 'zh-CN',
      bridgeUrl: 'http://127.0.0.1:26588/translate',
      cacheDir,
    });
    assert.equal(status.ready, true);
    assert.equal(status.installedByYuyi, true);
    // 加载器本体保持用户原样，没有被覆盖
    assert.equal(await fsp.readFile(path.join(root, 'winhttp.dll'), 'utf8'), 'user-melon-proxy');
    assert.equal(await fsp.readFile(path.join(root, 'MelonLoader', 'UserFile.dll'), 'utf8'), 'user-file');
    // 配置被应用并备份
    const cfg = await fsp.readFile(cfgPath, 'utf8');
    assert.match(cfg, /Endpoint=CustomTranslate/);
    assert.match(cfg, /Url=http:\/\/127\.0\.0\.1:26588\/translate/);
    assert.equal(await fsp.readFile(path.join(root, 'AutoTranslator', '.yuyi-config-backup.ini'), 'utf8'), userXunityCfg);
    assert.match(await fsp.readFile(path.join(genDir, 'Config.cfg'), 'utf8'), /UnityVersion\s*=\s*"2020\.3\.35"/);
    assert.match(await fsp.readFile(path.join(genDir, 'Config.cfg'), 'utf8'), /DumperSCRSVersion\s*=\s*"2022\.1\.0-pre-release\.21"/);
    assert.match(await fsp.readFile(path.join(root, 'UserData', 'Loader.cfg'), 'utf8'), /force_offline_generation\s*=\s*true/);
    // 生成依赖已补齐
    assert.equal((await fsp.stat(path.join(genDir, 'Cpp2IL', 'Cpp2IL.exe'))).size, 80_000);
    assert.equal(await fsp.readFile(path.join(genDir, 'UnityDependencies', 'UnityEngine.dll'), 'utf8'), 'unity-engine');
    assert.equal(await fsp.readFile(path.join(root, 'Mods', 'XUnity.AutoTranslator.Plugin.MelonMod.dll'), 'utf8'), 'melonmod');

    // 卸载：保留用户的 MelonLoader 与配置，恢复三处配置备份，只移除游译加入的文件
    const after = await uninstallUnityRuntime(root);
    assert.equal(after.provider, 'melonloader');
    assert.equal(after.loaderInstalled, true);
    assert.equal(after.xunityInstalled, false);
    assert.equal(after.installedByYuyi, false);
    assert.equal(after.ready, false);
    assert.equal(await fsp.readFile(path.join(root, 'winhttp.dll'), 'utf8'), 'user-melon-proxy');
    assert.equal(await fsp.readFile(path.join(root, 'MelonLoader', 'UserFile.dll'), 'utf8'), 'user-file');
    assert.equal(await fsp.readFile(cfgPath, 'utf8'), userXunityCfg);
    assert.equal(await fsp.readFile(path.join(genDir, 'Config.cfg'), 'utf8'), userGenCfg);
    assert.equal(await fsp.readFile(path.join(root, 'UserData', 'Loader.cfg'), 'utf8'), userLoaderCfg);
    await assert.rejects(fsp.stat(path.join(root, 'AutoTranslator', '.yuyi-config-backup.ini')));
    await assert.rejects(fsp.stat(path.join(root, 'AutoTranslator', '.yuyi-gencfg-backup.cfg')));
    await assert.rejects(fsp.stat(path.join(root, 'AutoTranslator', '.yuyi-loadercfg-backup.cfg')));
    await assert.rejects(fsp.stat(path.join(root, 'Mods')));
    await assert.rejects(fsp.stat(path.join(root, 'UserLibs')));
    await assert.rejects(fsp.stat(path.join(genDir, 'Cpp2IL', 'Cpp2IL.exe')));
    await assert.rejects(fsp.stat(path.join(genDir, 'UnityDependencies')));
    await assert.rejects(fsp.stat(path.join(root, 'MelonLoader', 'Dependencies', 'dotnet')));
    // 重复卸载安全返回
    const again = await uninstallUnityRuntime(root);
    assert.equal(again.xunityInstalled, false);
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});

test('Unity 运行时（Mono）：安装 BepInEx 5 + XUnity，保留已有 BepInEx 并恢复原配置', async () => {
  const base = await scratchDir('rt-mono');
  const root = path.join(base, 'game');
  const cacheDir = path.join(base, 'cache');
  try {
    await fakeMonoGame(root);
    await fakeBepinexCaches(cacheDir);
    await fsp.mkdir(path.join(root, 'BepInEx', 'core'), { recursive: true });
    await fsp.mkdir(path.join(root, 'BepInEx', 'config'), { recursive: true });
    await fsp.writeFile(path.join(root, 'BepInEx', 'core', 'UserCore.dll'), 'user');
    await fsp.writeFile(path.join(root, 'winhttp.dll'), 'user-proxy');
    await fsp.writeFile(path.join(root, 'doorstop_config.ini'), 'user-config');
    const originalCfg = '[Service]\nEndpoint=GoogleTranslateV2\n\n[Behaviour]\nEnableTextMesh=False\n';
    const cfgPath = path.join(root, 'BepInEx', 'config', 'AutoTranslatorConfig.ini');
    await fsp.writeFile(cfgPath, originalCfg);

    const before = await detectUnityRuntime(root);
    assert.equal(before.provider, 'bepinex');
    assert.equal(before.backend, 'Mono');
    assert.equal(before.loaderInstalled, true);
    assert.equal(before.ready, false);
    assert.match(before.requiredLoader, /BepInEx 5/);

    const status = await installUnityRuntime(root, {
      languageFrom: 'en',
      languageTo: 'zh-CN',
      bridgeUrl: 'http://127.0.0.1:26588/translate',
      cacheDir,
    });
    assert.equal(status.provider, 'bepinex');
    assert.equal(status.loaderInstalled, true);
    assert.equal(status.xunityInstalled, true);
    assert.equal(status.configInstalled, true);
    assert.equal(status.ready, true);
    assert.equal(status.installedByYuyi, true);
    assert.equal(status.translationDir, path.join(root, 'BepInEx', 'Translation', 'zh-CN', 'Text'));
    const cfg = await fsp.readFile(cfgPath, 'utf8');
    assert.match(cfg, /Endpoint=CustomTranslate/);
    assert.match(cfg, /Url=http:\/\/127\.0\.0\.1:26588\/translate/);
    assert.match(cfg, /EnableTextMesh=False/);
    // 原 BepInEx 文件保持不动
    assert.equal(await fsp.readFile(path.join(root, 'BepInEx', 'core', 'UserCore.dll'), 'utf8'), 'user');
    assert.equal(await fsp.readFile(path.join(root, 'winhttp.dll'), 'utf8'), 'user-proxy');

    const after = await uninstallUnityRuntime(root);
    assert.equal(after.provider, 'bepinex');
    assert.equal(after.loaderInstalled, true);
    assert.equal(after.xunityInstalled, false);
    assert.equal(after.installedByYuyi, false);
    // 原配置已恢复、备份文件已清理
    assert.equal(await fsp.readFile(cfgPath, 'utf8'), originalCfg);
    await assert.rejects(fsp.stat(path.join(root, 'BepInEx', '.yuyi-config-backup.ini')));
    // 用户原有的 BepInEx 保留
    assert.equal(await fsp.readFile(path.join(root, 'BepInEx', 'core', 'UserCore.dll'), 'utf8'), 'user');
    assert.equal(await fsp.readFile(path.join(root, 'winhttp.dll'), 'utf8'), 'user-proxy');
    // 卸载后重复卸载应安全返回
    const again = await uninstallUnityRuntime(root);
    assert.equal(again.xunityInstalled, false);
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});

test('Unity 运行时（Mono）：全新安装 BepInEx 并完整卸载', async () => {
  const base = await scratchDir('rt-mono2');
  const root = path.join(base, 'game');
  const cacheDir = path.join(base, 'cache');
  try {
    await fakeMonoGame(root);
    await fakeBepinexCaches(cacheDir);
    const status = await installUnityRuntime(root, {
      languageFrom: 'en',
      languageTo: 'zh-CN',
      bridgeUrl: 'http://127.0.0.1:26600/translate',
      cacheDir,
    });
    assert.equal(status.ready, true);
    assert.equal(status.provider, 'bepinex');
    assert.equal(await fsp.readFile(path.join(root, 'winhttp.dll'), 'utf8'), 'doorstop-proxy');
    assert.equal(await fsp.readFile(path.join(root, 'dotnet', 'hostfxr.dll'), 'utf8'), 'runtime');
    assert.match(status.loaderVersion ?? '', /BepInEx 5\.4\.23\.6/);

    const after = await uninstallUnityRuntime(root);
    assert.equal(after.ready, false);
    assert.equal(after.loaderInstalled, false);
    await assert.rejects(fsp.stat(path.join(root, 'BepInEx')));
    await assert.rejects(fsp.stat(path.join(root, 'dotnet')));
    await assert.rejects(fsp.stat(path.join(root, 'winhttp.dll')));
    await assert.rejects(fsp.stat(path.join(root, 'doorstop_config.ini')));
    assert.equal((await fsp.stat(path.join(root, 'MyGame.exe'))).isFile(), true);
    assert.equal((await fsp.stat(path.join(root, 'MyGame_Data', 'Managed', 'Assembly-CSharp.dll'))).isFile(), true);
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});

test('Unity 运行时：配置键写入/更新与不支持的后端', async () => {
  const minimal = buildMinimalAutoTranslatorConfig({
    languageFrom: 'en',
    languageTo: 'zh-CN',
    bridgeUrl: 'http://127.0.0.1:26588/translate',
  });
  assert.match(minimal, /Endpoint=CustomTranslate/);

  const user = [
    '; 注释保留',
    '[Service]',
    'Endpoint=GoogleTranslate',
    'FallbackEndpoint=',
    '',
    '[General]',
    'Language=ja',
    '; FromLanguage=comment',
    '',
  ].join('\r\n');
  const next = applyAutoTranslatorSettings(user, {
    languageFrom: 'en',
    languageTo: 'zh-CN',
    bridgeUrl: 'http://127.0.0.1:26588/translate',
  });
  assert.match(next, /; 注释保留/);
  assert.match(next, /^Endpoint=CustomTranslate$/m);
  assert.match(next, /FallbackEndpoint=/);
  assert.match(next, /^Language=zh-CN$/m);
  assert.match(next, /^FromLanguage=en$/m);
  assert.match(next, /\[Custom\]\r\nUrl=http:\/\/127\.0\.0\.1:26588\/translate/);
  assert.match(next, /EnableShortDelay=True/);
  assert.match(next, /DisableSpamChecks=True/);
  assert.match(next, /EnableTextMeshPro=True/);
  assert.match(next, /EnableTextMesh=True/);
  // 不重复添加已有键
  const again = applyAutoTranslatorSettings(next, {
    languageFrom: 'en',
    languageTo: 'zh-CN',
    bridgeUrl: 'http://127.0.0.1:26588/translate',
  });
  assert.equal(again, next);

  // 可选字体参数：写入 TMP 回退中文字体与 UGUI 系统字体（不重复添加已有键）
  const fontOpts = {
    languageFrom: 'en',
    languageTo: 'zh-CN',
    bridgeUrl: 'http://127.0.0.1:26588/translate',
    tmpFontFallback: 'YuyiCjkFont',
    osFont: 'Microsoft YaHei',
  };
  const withFont = applyAutoTranslatorSettings(user, fontOpts);
  assert.match(withFont, /^FallbackFontTextMeshPro=YuyiCjkFont$/m);
  assert.match(withFont, /^OverrideFont=Microsoft YaHei$/m);
  assert.equal(applyAutoTranslatorSettings(withFont, fontOpts), withFont);

  // 不支持的运行时（既没有 GameAssembly.dll 也没有 Mono 程序集）拒绝安装
  const empty = await scratchDir('rt3');
  try {
    await assert.rejects(
      installUnityRuntime(empty, {
        languageFrom: 'en',
        languageTo: 'zh-CN',
        bridgeUrl: 'http://127.0.0.1:26588/translate',
        cacheDir: path.join(empty, 'cache'),
      }),
      /无法判断该 Unity 游戏的脚本后端/,
    );
  } finally {
    await fsp.rm(empty, { recursive: true, force: true });
  }
});

test('Unity 运行时：IL2CPP 游戏已有非游译安装的 XUnity 时拒绝覆盖', async () => {
  const base = await scratchDir('rt-conflict');
  const root = path.join(base, 'game');
  try {
    await fakeIl2CppGame(root);
    await fsp.mkdir(path.join(root, 'UserLibs'), { recursive: true });
    await fsp.writeFile(path.join(root, 'UserLibs', 'XUnity.AutoTranslator.Plugin.Core.dll'), 'existing');
    const before = await detectUnityRuntime(root);
    assert.equal(before.xunityInstalled, true);
    assert.equal(before.provider, 'melonloader');
    await assert.rejects(
      installUnityRuntime(root, {
        languageFrom: 'en',
        languageTo: 'zh-CN',
        bridgeUrl: 'http://127.0.0.1:26588/translate',
        cacheDir: path.join(base, 'cache'),
      }),
      /非游译安装的 XUnity/,
    );
    // 卸载没有游译清单时不会动用户文件
    const after = await uninstallUnityRuntime(root);
    assert.equal(await fsp.readFile(path.join(root, 'UserLibs', 'XUnity.AutoTranslator.Plugin.Core.dll'), 'utf8'), 'existing');
    assert.equal(after.installedByYuyi, false);
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});

test('Unity 运行时：识别官方版 XUnity 缺少 Il2CppTMPro 兼容并提示更新', async () => {
  const base = await scratchDir('rt-compat');
  const root = path.join(base, 'game');
  try {
    await fakeIl2CppGame(root);
    await fsp.mkdir(path.join(root, 'MelonLoader'), { recursive: true });
    await fsp.writeFile(path.join(root, 'winhttp.dll'), 'melon-proxy');
    await fsp.mkdir(path.join(root, 'Mods'), { recursive: true });
    await fsp.mkdir(path.join(root, 'UserLibs'), { recursive: true });
    await fsp.mkdir(path.join(root, 'AutoTranslator'), { recursive: true });
    await fsp.writeFile(path.join(root, 'Mods', 'XUnity.AutoTranslator.Plugin.MelonMod.dll'), 'melonmod');
    await fsp.writeFile(path.join(root, 'UserLibs', 'XUnity.AutoTranslator.Plugin.Core.dll'), 'core');
    // 官方版 XUnity.Common 只查找 TMPro.*，在 MelonLoader 0.7 下找不到 Il2CppTMPro 类型
    await fsp.writeFile(path.join(root, 'UserLibs', 'XUnity.Common.dll'), Buffer.from('TMPro.TMP_Text', 'utf16le'));
    await fsp.writeFile(path.join(root, 'AutoTranslator', 'Config.ini'), '[Service]\nEndpoint=CustomTranslate\n');
    const official = await detectUnityRuntime(root);
    assert.equal(official.xunityInstalled, true);
    assert.equal(official.xunityTmpCompat, false);
    assert.equal(official.ready, false);
    assert.match(official.warning ?? '', /TextMeshPro/);
    assert.match(official.warning ?? '', /兼容版/);

    // 换成兼容版（包含 Il2CppTMPro 类型查找串）
    await fsp.writeFile(path.join(root, 'UserLibs', 'XUnity.Common.dll'), Buffer.from('Il2CppTMPro.TMP_Text', 'utf16le'));
    const compat = await detectUnityRuntime(root);
    assert.equal(compat.xunityTmpCompat, true);
    assert.equal(compat.ready, true);
    assert.doesNotMatch(compat.warning ?? '', /当前 XUnity/);

    // 兼容版安装包随应用附带，避免依赖第三方站点
    const pkg = RUNTIME_PACKAGES.xunityMelonIl2cpp;
    assert.equal(pkg.bundled, true);
    assert.equal((await fsp.stat(path.join(process.cwd(), 'resources', 'runtime', pkg.file))).isFile(), true);
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});

test('Unity 运行时（IL2CPP）：附带 TMP 中文字体回退资源，旧安装启动时自动补齐并在卸载时清理', async () => {
  const base = await scratchDir('rt-font');
  const root = path.join(base, 'game');
  const cacheDir = path.join(base, 'cache');
  const bundledDir = path.join(base, 'runtime');
  try {
    await fakeIl2CppGame(root);
    await fakeMelonCaches(cacheDir);
    await fsp.mkdir(bundledDir, { recursive: true });
    await fsp.writeFile(path.join(bundledDir, XUNITY_CJK_FONT_FILE), 'UnityFS-fake-cjk-font-bundle');

    // 仓库内随应用附带的字体资源必须存在（真实构建的 TMP 中文字体 AssetBundle）
    const repoFont = await fsp.stat(path.join(process.cwd(), 'resources', 'runtime', XUNITY_CJK_FONT_FILE));
    assert.equal(repoFont.isFile(), true);
    assert.ok(repoFont.size > 10 * 1024 * 1024);
    assert.equal(XUNITY_CJK_FONT_FILE, 'YuyiCjkFont');

    // 模拟旧版安装：没有字体文件、配置中 FallbackFontTextMeshPro 为空
    await installUnityRuntime(root, {
      languageFrom: 'en',
      languageTo: 'zh-CN',
      bridgeUrl: 'http://127.0.0.1:26588/translate',
      cacheDir,
    });
    const fontPath = path.join(root, XUNITY_CJK_FONT_FILE);
    const cfgPath = path.join(root, 'AutoTranslator', 'Config.ini');
    await assert.rejects(fsp.stat(fontPath));
    assert.match(await fsp.readFile(cfgPath, 'utf8'), /^FallbackFontTextMeshPro=$/m);

    // 应用启动后同步配置：自动从 resources/runtime 补齐字体、写入配置与清单（无需用户重装）
    const synced = await syncUnityRuntimeConfig(root, {
      languageFrom: 'en',
      languageTo: 'zh-CN',
      bridgeUrl: 'http://127.0.0.1:26588/translate',
      bundledDir,
    });
    assert.equal(synced, true);
    assert.equal(await fsp.readFile(fontPath, 'utf8'), 'UnityFS-fake-cjk-font-bundle');
    const cfg = await fsp.readFile(cfgPath, 'utf8');
    assert.match(cfg, /^FallbackFontTextMeshPro=YuyiCjkFont$/m);
    if (process.platform === 'win32') {
      const windir = process.env.WINDIR || process.env.SystemRoot || 'C:\\Windows';
      const hasYahei = (await fsp.stat(path.join(windir, 'Fonts', 'msyh.ttc')).catch(() => null)) !== null;
      if (hasYahei) assert.match(cfg, /^OverrideFont=Microsoft YaHei$/m);
    }
    const manifest = JSON.parse(await fsp.readFile(path.join(root, 'AutoTranslator', '.yuyi-runtime.json'), 'utf8'));
    assert.ok(manifest.files.includes(XUNITY_CJK_FONT_FILE));

    // 全新安装（提供 bundledDir）直接复制字体，卸载时清理
    await uninstallUnityRuntime(root);
    await assert.rejects(fsp.stat(fontPath));
    const fresh = await installUnityRuntime(root, {
      languageFrom: 'en',
      languageTo: 'zh-CN',
      bridgeUrl: 'http://127.0.0.1:26589/translate',
      cacheDir,
      bundledDir,
    });
    assert.equal(fresh.ready, true);
    assert.equal(await fsp.readFile(fontPath, 'utf8'), 'UnityFS-fake-cjk-font-bundle');
    assert.match(await fsp.readFile(cfgPath, 'utf8'), /^FallbackFontTextMeshPro=YuyiCjkFont$/m);
    const after = await uninstallUnityRuntime(root);
    assert.equal(after.installedByYuyi, false);
    await assert.rejects(fsp.stat(fontPath));
  } finally {
    await fsp.rm(base, { recursive: true, force: true });
  }
});

test('XUnity 本地翻译桥：实现 CustomTranslate 协议并合并并发请求', async () => {
  const calls: string[] = [];
  let mode: 'ok' | 'fail' | 'slow' = 'ok';
  const server = new UnityBridgeServer({
    translate: async (text) => {
      calls.push(text);
      if (mode === 'fail') return undefined;
      if (mode === 'slow') await new Promise((r) => setTimeout(r, 40));
      return `译:${text}`;
    },
  });
  const port = await server.start(0);
  const base = `http://127.0.0.1:${port}`;
  const call = (text: string) =>
    fetch(`${base}/translate?from=en&to=zh-CN&text=${encodeURIComponent(text)}`);
  try {
    const res = await call('Hello world & more');
    assert.equal(res.status, 200);
    assert.equal(await res.text(), '译:Hello world & more');

    const health = await fetch(`${base}/health`);
    assert.equal(health.status, 200);
    assert.equal(await health.text(), 'ok');

    // 空文本直接返回空串，不调用翻译
    calls.length = 0;
    const empty = await call('   ');
    assert.equal(empty.status, 200);
    assert.equal(await empty.text(), '');
    assert.equal(calls.length, 0);

    // 相同文本并发请求只翻译一次
    calls.length = 0;
    mode = 'slow';
    const [a, b] = await Promise.all([call('Same text').then((r) => r.text()), call('Same text').then((r) => r.text())]);
    assert.equal(a, '译:Same text');
    assert.equal(b, '译:Same text');
    assert.equal(calls.length, 1);

    // 翻译失败 → 502，让 XUnity 知道本次失败可重试
    mode = 'fail';
    const bad = await call('will fail');
    assert.equal(bad.status, 502);

    // 未知路径与超长文本
    assert.equal((await fetch(`${base}/nope`)).status, 404);
    assert.equal((await call('x'.repeat(7000))).status, 413);
    assert.equal((await fetch(`${base}/translate`, { method: 'POST' })).status, 405);
  } finally {
    await server.stop();
  }
});
