import fsp from 'node:fs/promises';
import path from 'node:path';
import type { StringEntry } from '../shared/types';
import {
  fileExists,
  getByPointer,
  hashFile,
  isDirectory,
  listFiles,
  pointerJoin,
  readFileSmart,
  serializeJsonLike,
  setByPointer,
  toPosix,
  type EngineContext,
  type ScanDraft,
  type ScanResult,
} from './fsutil';

export type RpgVariant = 'rpgmaker-mv' | 'rpgmaker-mz';

export async function findRpgDataRoot(root: string, variant: RpgVariant): Promise<string> {
  const candidates: string[] = [];
  if (variant === 'rpgmaker-mv') {
    candidates.push(path.join(root, 'www', 'data'), path.join(root, 'data'));
    if (path.basename(root).toLowerCase() === 'data') candidates.unshift(root);
  } else {
    candidates.push(path.join(root, 'data'), path.join(root, 'www', 'data'));
    if (path.basename(root).toLowerCase() === 'data') candidates.unshift(root);
  }
  for (const dir of candidates) {
    if (await fileExists(path.join(dir, 'System.json'))) return dir;
  }
  return candidates[0];
}

async function readJson(file: string): Promise<any | null> {
  try {
    const { text } = await readFileSmart(file);
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

function addDraft(
  drafts: ScanDraft[],
  file: string,
  pointer: string,
  value: unknown,
  kind: ScanDraft['kind'],
  context: string,
  speaker?: string,
) {
  if (typeof value !== 'string') return;
  if (!value.trim()) return;
  if (/^[-—–_=]{2,}$/.test(value.trim())) return;
  drafts.push({
    file,
    locator: { type: 'json-pointer', pointer },
    kind,
    source: value,
    context,
    ...(speaker ? { speaker } : {}),
  });
}

function addNamedField(
  drafts: ScanDraft[],
  file: string,
  basePtr: string,
  obj: any,
  field: string,
  kind: ScanDraft['kind'],
  contextPrefix: string,
  fieldLabel: string,
) {
  if (!obj || typeof obj !== 'object') return;
  addDraft(drafts, file, pointerJoin(basePtr, field), obj[field], kind, `${contextPrefix} · ${fieldLabel}`);
}

function extractCommands(
  drafts: ScanDraft[],
  file: string,
  list: any[],
  basePtr: string,
  contextPrefix: string,
) {
  if (!Array.isArray(list)) return;
  let activeSpeaker = '';
  for (let i = 0; i < list.length; i += 1) {
    const cmd = list[i];
    if (!cmd || !Array.isArray(cmd.parameters)) continue;
    const params = cmd.parameters;
    const ptr = pointerJoin(basePtr, i);
    if (cmd.code === 101) {
      const speakerName = typeof params[4] === 'string' ? params[4].trim() : '';
      activeSpeaker = speakerName;
      if (speakerName) {
        addDraft(
          drafts,
          file,
          pointerJoin(ptr, 'parameters', 4),
          params[4],
          'name',
          `${contextPrefix} · 指令 #${i + 1} · 说话人`,
        );
      }
    } else if (cmd.code === 401) {
      addDraft(
        drafts,
        file,
        pointerJoin(ptr, 'parameters', 0),
        params[0],
        'dialogue',
        `${contextPrefix} · 指令 #${i + 1}`,
        activeSpeaker || undefined,
      );
    } else if (cmd.code === 405) {
      addDraft(
        drafts,
        file,
        pointerJoin(ptr, 'parameters', 0),
        params[0],
        'dialogue',
        `${contextPrefix} · 滚动文字 #${i + 1}`,
        activeSpeaker || undefined,
      );
      activeSpeaker = '';
    } else if (cmd.code === 102) {
      activeSpeaker = '';
      const choices = params[0];
      if (Array.isArray(choices)) {
        for (let j = 0; j < choices.length; j += 1) {
          addDraft(
            drafts,
            file,
            pointerJoin(ptr, 'parameters', 0, j),
            choices[j],
            'choice',
            `${contextPrefix} · 选项 #${j + 1}`,
          );
        }
      }
    } else if (cmd.code === 0) {
      activeSpeaker = '';
    }
  }
}

async function extractSystem(drafts: ScanDraft[], file: string, data: any) {
  if (!data || typeof data !== 'object') return;
  addDraft(drafts, file, '/gameTitle', data.gameTitle, 'system', '游戏标题');
  addDraft(drafts, file, '/currencyUnit', data.currencyUnit, 'ui', '货币单位');

  const terms = data.terms;
  if (terms && typeof terms === 'object') {
    const arrays: Array<[string, string]> = [
      ['basic', '基础属性'],
      ['commands', '菜单指令'],
      ['params', '属性名称'],
    ];
    for (const [key, label] of arrays) {
      const arr = terms[key];
      if (Array.isArray(arr)) {
        arr.forEach((v, i) => addDraft(drafts, file, `/terms/${key}/${i}`, v, 'system', `系统术语 · ${label} #${i + 1}`));
      }
    }
    if (terms.messages && typeof terms.messages === 'object') {
      for (const [k, v] of Object.entries(terms.messages)) {
        addDraft(
          drafts,
          file,
          pointerJoin('/terms/messages', k),
          v,
          'system',
          `系统消息 · ${k}`,
        );
      }
    }
  }

  const arrays: Array<[string, string]> = [
    ['elements', '属性'],
    ['skillTypes', '技能类型'],
    ['weaponTypes', '武器类型'],
    ['armorTypes', '防具类型'],
    ['equipTypes', '装备类型'],
    ['switches', '开关'],
    ['variables', '变量'],
  ];
  for (const [key, label] of arrays) {
    const arr = data[key];
    if (!Array.isArray(arr)) continue;
    arr.forEach((v, i) => {
      if (i === 0 && key !== 'elements') return;
      addDraft(drafts, file, `/${key}/${i}`, v, 'system', `系统${label} #${i}`);
    });
  }
}

async function extractActors(drafts: ScanDraft[], file: string, data: any) {
  if (!Array.isArray(data)) return;
  data.forEach((actor, i) => {
    if (!actor) return;
    const name = actor.name || `#${i}`;
    addNamedField(drafts, file, `/${i}`, actor, 'name', 'name', `角色「${name}」`, '姓名');
    addNamedField(drafts, file, `/${i}`, actor, 'nickname', 'name', `角色「${name}」`, '昵称');
    addNamedField(drafts, file, `/${i}`, actor, 'profile', 'description', `角色「${name}」`, '简介');
  });
}

async function extractClasses(drafts: ScanDraft[], file: string, data: any) {
  if (!Array.isArray(data)) return;
  data.forEach((cls, i) => {
    if (!cls) return;
    addNamedField(drafts, file, `/${i}`, cls, 'name', 'name', `职业 #${i}`, '名称');
  });
}

async function extractSkills(drafts: ScanDraft[], file: string, data: any) {
  if (!Array.isArray(data)) return;
  data.forEach((skill, i) => {
    if (!skill) return;
    const name = skill.name || `#${i}`;
    addNamedField(drafts, file, `/${i}`, skill, 'name', 'name', `技能「${name}」`, '名称');
    addNamedField(drafts, file, `/${i}`, skill, 'description', 'description', `技能「${name}」`, '描述');
    addNamedField(drafts, file, `/${i}`, skill, 'message1', 'description', `技能「${name}」`, '使用消息 1');
    addNamedField(drafts, file, `/${i}`, skill, 'message2', 'description', `技能「${name}」`, '使用消息 2');
  });
}

async function extractItems(drafts: ScanDraft[], file: string, data: any, label: string) {
  if (!Array.isArray(data)) return;
  data.forEach((item, i) => {
    if (!item) return;
    const name = item.name || `#${i}`;
    addNamedField(drafts, file, `/${i}`, item, 'name', 'item', `${label}「${name}」`, '名称');
    addNamedField(drafts, file, `/${i}`, item, 'description', 'description', `${label}「${name}」`, '描述');
  });
}

async function extractStates(drafts: ScanDraft[], file: string, data: any) {
  if (!Array.isArray(data)) return;
  data.forEach((state, i) => {
    if (!state) return;
    const name = state.name || `#${i}`;
    addNamedField(drafts, file, `/${i}`, state, 'name', 'name', `状态「${name}」`, '名称');
    for (const field of ['message1', 'message2', 'message3', 'message4']) {
      addNamedField(drafts, file, `/${i}`, state, field, 'description', `状态「${name}」`, `战斗消息 ${field.slice(-1)}`);
    }
  });
}

async function extractEnemies(drafts: ScanDraft[], file: string, data: any) {
  if (!Array.isArray(data)) return;
  data.forEach((enemy, i) => {
    if (!enemy) return;
    addNamedField(drafts, file, `/${i}`, enemy, 'name', 'name', `敌人 #${i}`, '名称');
  });
}

async function extractTroops(drafts: ScanDraft[], file: string, data: any) {
  if (!Array.isArray(data)) return;
  data.forEach((troop, i) => {
    if (!troop) return;
    const name = troop.name || `#${i}`;
    addNamedField(drafts, file, `/${i}`, troop, 'name', 'name', `敌群「${name}」`, '名称');
    if (Array.isArray(troop.pages)) {
      troop.pages.forEach((page: any, p: number) => {
        extractCommands(drafts, file, page?.list ?? [], `/${i}/pages/${p}/list`, `敌群「${name}」· 第 ${p + 1} 页`);
      });
    }
  });
}

async function extractCommonEvents(drafts: ScanDraft[], file: string, data: any) {
  if (!Array.isArray(data)) return;
  data.forEach((ev, i) => {
    if (!ev) return;
    const name = ev.name || `#${i}`;
    extractCommands(drafts, file, ev.list ?? [], `/${i}/list`, `公共事件「${name}」`);
  });
}

async function extractMapInfos(drafts: ScanDraft[], file: string, data: any) {
  if (!data || typeof data !== 'object') return;
  const entries: Array<[string, any]> = Array.isArray(data)
    ? data.map((v, i) => [String(i), v])
    : Object.entries(data);
  for (const [key, info] of entries) {
    if (!info || typeof info !== 'object') continue;
    addDraft(drafts, file, pointerJoin('', key, 'name'), info.name, 'map', `地图列表 · 地图 #${key}`);
  }
}

async function extractMap(drafts: ScanDraft[], file: string, data: any) {
  if (!data || typeof data !== 'object') return;
  const mapName = typeof data.displayName === 'string' && data.displayName.trim() ? data.displayName : '';
  addDraft(drafts, file, '/displayName', data.displayName, 'map', '地图显示名');
  const events = data.events;
  if (!events || typeof events !== 'object') return;
  for (const [key, ev] of Object.entries<any>(events)) {
    if (!ev || !Array.isArray(ev.pages)) continue;
    const eventName = ev.name || ev.note || `EV${String(key).padStart(3, '0')}`;
    ev.pages.forEach((page: any, p: number) => {
      const list = page?.list;
      if (!Array.isArray(list)) return;
      const base = pointerJoin('/events', key, 'pages', p, 'list');
      const ctx = `地图${mapName ? `「${mapName}」` : ''} · 事件「${eventName}」· 第 ${p + 1} 页`;
      extractCommands(drafts, file, list, base, ctx);
    });
  }
}

export async function scanRpgMaker(root: string, ctx: EngineContext, variant: RpgVariant): Promise<ScanResult> {
  const dataRoot = await findRpgDataRoot(root, variant);
  const warnings: string[] = [];
  const drafts: ScanDraft[] = [];
  const fileHashes: Record<string, string> = {};
  let filesScanned = 0;

  const relOf = (abs: string) => toPosix(path.relative(root, abs));
  const handleFile = async (name: string, handler: (drafts: ScanDraft[], file: string, data: any) => void | Promise<void>) => {
    const full = path.join(dataRoot, name);
    if (!(await fileExists(full))) return;
    const data = await readJson(full);
    if (data === null) {
      warnings.push(`JSON 解析失败，已跳过：${name}`);
      return;
    }
    const before = drafts.length;
    await handler(drafts, relOf(full), data);
    filesScanned += 1;
    if (drafts.length > before) fileHashes[relOf(full)] = await hashFile(full);
  };

  await handleFile('System.json', extractSystem);
  await handleFile('Actors.json', extractActors);
  await handleFile('Classes.json', extractClasses);
  await handleFile('Skills.json', extractSkills);
  await handleFile('Items.json', (d, f, data) => extractItems(d, f, data, '道具'));
  await handleFile('Weapons.json', (d, f, data) => extractItems(d, f, data, '武器'));
  await handleFile('Armors.json', (d, f, data) => extractItems(d, f, data, '防具'));
  await handleFile('States.json', extractStates);
  await handleFile('Enemies.json', extractEnemies);
  await handleFile('Troops.json', extractTroops);
  await handleFile('CommonEvents.json', extractCommonEvents);
  await handleFile('MapInfos.json', extractMapInfos);

  // 地图文件
  let dataFiles: string[] = [];
  try {
    dataFiles = (await fsp.readdir(dataRoot)).filter((n) => /^Map\d+\.json$/i.test(n)).sort();
  } catch {
    dataFiles = [];
  }
  for (const name of dataFiles) {
    const full = path.join(dataRoot, name);
    const data = await readJson(full);
    if (data === null) {
      warnings.push(`JSON 解析失败，已跳过：${name}`);
      continue;
    }
    const before = drafts.length;
    await extractMap(drafts, relOf(full), data);
    filesScanned += 1;
    if (drafts.length > before) fileHashes[relOf(full)] = await hashFile(full);
  }

  const jsonCount = (await listFiles(root, { extensions: ['.json'], recursive: true, maxFiles: 3000 })).length;
  const detail = variant === 'rpgmaker-mv' ? 'RPG Maker MV · NW.js' : 'RPG Maker MZ · NW.js';

  return {
    engine: variant,
    engineDetail: detail,
    drafts,
    fileHashes,
    filesScanned,
    dataRoot,
    jsonCount,
    warnings,
  };
}

export async function patchRpgMakerFile(root: string, relFile: string, entries: StringEntry[]): Promise<void> {
  const abs = path.join(root, relFile);
  const { buffer } = await readFileSmart(abs);
  const rawText = buffer.toString('utf8');
  let data: any;
  try {
    data = JSON.parse(rawText.replace(/^\uFEFF/, ''));
  } catch (err: any) {
    throw new Error(`${relFile} 不是有效的 JSON：${err?.message ?? err}`);
  }
  for (const entry of entries) {
    if (entry.locator.type !== 'json-pointer') {
      throw new Error(`条目 ${entry.id} 的定位类型不是 JSON 指针`);
    }
    const ok = setByPointer(data, entry.locator.pointer, entry.translation);
    if (!ok) {
      throw new Error(`${relFile} 中找不到路径 ${entry.locator.pointer}，游戏文件可能已变更`);
    }
  }
  const { text } = serializeJsonLike(rawText, data);
  await fsp.writeFile(abs, text, 'utf8');
}

export async function findRpgExe(root: string): Promise<string | undefined> {
  for (const dir of [root, path.dirname(root)]) {
    try {
      const items = await fsp.readdir(dir, { withFileTypes: true });
      const exes = items
        .filter((d) => d.isFile() && /\.exe$/i.test(d.name))
        .map((d) => d.name)
        .filter((n) => !/unins|crash|vcredist|dxwebsetup|notification/i.test(n));
      const preferred = exes.find((n) => /^game\.exe$/i.test(n)) ?? exes[0];
      if (preferred) return path.join(dir, preferred);
    } catch {
      // ignore
    }
  }
  return undefined;
}
