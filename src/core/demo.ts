import type { EntryStatus } from '../shared/types';

export type DemoKind = 'starlight' | 'mist-harbor' | 'neon-drift';

export interface DemoProjectMeta {
  kind: DemoKind;
  projectId: string;
  title: string;
  subtitle: string;
  exampleDir: string;
  engineLabel: string;
  accent: string;
  languageFrom: string;
  languageTo: string;
}

export const DEMO_PROJECTS: DemoProjectMeta[] = [
  {
    kind: 'starlight',
    projectId: 'demo-starlight',
    title: '星灯物语',
    subtitle: "Star Lantern · Ren'Py 视觉小说",
    exampleDir: 'starlight',
    engineLabel: "Ren'Py",
    accent: '#f6b45c',
    languageFrom: 'en',
    languageTo: 'zh-CN',
  },
  {
    kind: 'mist-harbor',
    projectId: 'demo-mist-harbor',
    title: '雾港旅店',
    subtitle: 'Mist Harbor Inn · RPG Maker MV',
    exampleDir: 'mist-harbor',
    engineLabel: 'RPG Maker MV',
    accent: '#63d7c4',
    languageFrom: 'en',
    languageTo: 'zh-CN',
  },
  {
    kind: 'neon-drift',
    projectId: 'demo-neon-drift',
    title: '霓虹漂移',
    subtitle: 'Neon Drift · Unity 文本资源',
    exampleDir: 'neon-drift',
    engineLabel: 'Unity',
    accent: '#ff7d8a',
    languageFrom: 'en',
    languageTo: 'zh-CN',
  },
];

export interface DemoSeed {
  source: string;
  translation: string;
  status: 'translated' | 'reviewed';
}

/** 预先翻译好的示例条目（导入示例工程时直接带入译文） */
export const DEMO_SEEDS: Record<DemoKind, DemoSeed[]> = {
  starlight: [
    { source: 'Sera', translation: '瑟拉', status: 'reviewed' },
    { source: 'Lumi', translation: '露米', status: 'reviewed' },
    { source: 'Old Keeper', translation: '老守灯人', status: 'reviewed' },
    {
      source: 'A sea of warm light drifts over the harbor, each lantern carrying a wish.',
      translation: '一片温暖的灯海漂浮在港湾上空，每一盏灯都载着一个心愿。',
      status: 'reviewed',
    },
    {
      source: "The lanterns are beautiful tonight... {w=0.4}aren't they?",
      translation: '今晚的灯火真美……{w=0.4}不是吗？',
      status: 'reviewed',
    },
    {
      source: 'They really are. I could watch them all night.',
      translation: '真的很美。我可以这样看上一整晚。',
      status: 'translated',
    },
    {
      source: 'I wished for something silly this year.',
      translation: '今年我许了一个傻傻的愿望。',
      status: 'reviewed',
    },
    {
      source: "Don't leave me hanging! What did you wish for?",
      translation: '别吊我胃口啦！你到底许了什么愿？',
      status: 'translated',
    },
    {
      source: "If I tell you, it won't come true. {i}Probably.{/i}",
      translation: '说出来就不灵了。{i}大概吧。{/i}',
      status: 'reviewed',
    },
    { source: "Sera! You're impossible.", translation: '瑟拉！真是拿你没办法。', status: 'translated' },
    {
      source: 'Every lantern remembers the hand that lit it, child.',
      translation: '孩子，每一盏灯都记得点亮它的那双手。',
      status: 'reviewed',
    },
    {
      source: 'Even the ones that burn out before dawn.',
      translation: '哪怕是在天亮前就熄灭的那些。',
      status: 'translated',
    },
    {
      source: 'Then we should light one more. For the ones still sailing home.',
      translation: '那我们就再点一盏。为那些还在归航的人。',
      status: 'reviewed',
    },
    {
      source: 'The old keeper smiled, and the lantern in his hand flared into a quiet gold.',
      translation: '老守灯人笑了，他手中的灯笼亮起一团沉静的金光。',
      status: 'translated',
    },
    { source: 'Look! The tide is turning.', translation: '快看！潮水转向了。', status: 'translated' },
    {
      source: 'They stepped onto the water, and the lanterns followed.',
      translation: '他们踏上了水面，灯火随行其后。',
      status: 'reviewed',
    },
  ],
  'mist-harbor': [
    { source: 'Mist Harbor Inn', translation: '雾港旅店', status: 'reviewed' },
    { source: 'G', translation: 'G', status: 'reviewed' },
    { source: 'Level', translation: '等级', status: 'reviewed' },
    { source: 'Lv', translation: '等级', status: 'reviewed' },
    { source: 'HP', translation: '生命', status: 'reviewed' },
    { source: 'MP', translation: '魔力', status: 'reviewed' },
    { source: 'Attack', translation: '攻击', status: 'reviewed' },
    { source: 'Guard', translation: '防御', status: 'reviewed' },
    { source: 'Always Dash', translation: '始终奔跑', status: 'reviewed' },
    { source: 'Command Remember', translation: '指令记忆', status: 'reviewed' },
    { source: 'Victory!', translation: '战斗胜利！', status: 'reviewed' },
    { source: 'Fire', translation: '火', status: 'reviewed' },
    { source: 'Ice', translation: '冰', status: 'reviewed' },
    { source: 'Water', translation: '水', status: 'reviewed' },
    { source: 'Arcane', translation: '奥术', status: 'reviewed' },
    { source: 'Staff', translation: '法杖', status: 'reviewed' },
    { source: 'Cloak', translation: '斗篷', status: 'reviewed' },
    { source: 'Weapon', translation: '武器', status: 'reviewed' },
    { source: 'Shield', translation: '盾牌', status: 'reviewed' },
    { source: 'Body', translation: '身体', status: 'reviewed' },
    { source: 'Bell Rung', translation: '钟已敲响', status: 'reviewed' },
    { source: 'Maren', translation: '玛伦', status: 'reviewed' },
    { source: 'The Kettle Keeper', translation: '茶壶守护者', status: 'reviewed' },
    {
      source: 'Maren runs the Mist Harbor Inn with a kettle in one hand and a lantern in the other.',
      translation: '玛伦经营着雾港旅店，一手提着茶壶，一手提着灯笼。',
      status: 'translated',
    },
    { source: 'Finn', translation: '芬恩', status: 'reviewed' },
    { source: 'Dockhand', translation: '码头杂工', status: 'translated' },
    { source: 'Lamplighter', translation: '点灯人', status: 'reviewed' },
    { source: 'Kindle', translation: '燃灯', status: 'reviewed' },
    {
      source: 'Coax a small flame back into a dying lantern.',
      translation: '让一簇微小的火苗重新在将熄的灯笼里燃起。',
      status: 'translated',
    },
    { source: 'Warm Stew', translation: '暖身炖汤', status: 'reviewed' },
    {
      source: 'A hearty bowl that chases the harbor chill away. Restores 200 HP.',
      translation: '一碗下肚，港口的寒气便被驱散。恢复 200 点生命。',
      status: 'translated',
    },
    { source: 'Lighthouse Key', translation: '灯塔钥匙', status: 'reviewed' },
    {
      source: 'A brass key worn smooth by salt and years.',
      translation: '一把被海盐与岁月磨得光滑的黄铜钥匙。',
      status: 'translated',
    },
    { source: 'Fog Lantern', translation: '驱雾提灯', status: 'reviewed' },
    {
      source: 'A lantern that burns steady even in the thickest mist.',
      translation: '即使在最浓的雾里也能稳定燃烧的提灯。',
      status: 'translated',
    },
    { source: 'Driftwood Staff', translation: '浮木法杖', status: 'reviewed' },
    { source: 'Oilskin Coat', translation: '油布外套', status: 'reviewed' },
    { source: 'Warmed', translation: '暖身', status: 'reviewed' },
    { source: 'Fog Sprite', translation: '雾灵', status: 'reviewed' },
    { source: 'Fog Sprites', translation: '雾灵群', status: 'reviewed' },
    { source: 'Dawn breaks over Mist Harbor.', translation: '晨光洒落雾港。', status: 'translated' },
    { source: 'Mist Harbor', translation: '雾港', status: 'reviewed' },
    { source: 'Harbor Inn', translation: '雾港旅店', status: 'reviewed' },
    { source: 'Old Lighthouse', translation: '旧灯塔', status: 'reviewed' },
  ],
  'neon-drift': [
    { source: 'Start Engine', translation: '启动引擎', status: 'reviewed' },
    { source: 'Continue', translation: '继续游戏', status: 'reviewed' },
    { source: 'Garage', translation: '车库', status: 'reviewed' },
    { source: 'Quit', translation: '退出游戏', status: 'translated' },
    { source: 'Nitro', translation: '氮气', status: 'reviewed' },
    { source: 'Lap {0}/{1}', translation: '第 {0}/{1} 圈', status: 'translated' },
    { source: 'Credits: {0}', translation: '点数：{0}', status: 'translated' },
    {
      source: 'Use [W][A][S][D] to steer. Hold [Shift] to drift.',
      translation: '使用 [W][A][S][D] 控制方向，按住 [Shift] 漂移。',
      status: 'translated',
    },
    {
      source: "I can tune the engine, but I can't promise she'll forgive you.",
      translation: '我可以帮你调校引擎，但可不敢保证她肯原谅你。',
      status: 'translated',
    },
    { source: 'Turbo Canister', translation: '涡轮增压罐', status: 'reviewed' },
    { source: 'Enemy ships on radar.', translation: '雷达上发现敌舰。', status: 'reviewed' },
    { source: 'Sector clear. Nicely drifted.', translation: '区域已清空。漂得漂亮。', status: 'translated' },
  ],
};

/** 示例工程中保持“未翻译”、供演示引擎翻译的条目 */
export const DEMO_PENDING: Record<DemoKind, Record<string, string>> = {
  starlight: {
    'Below the pier, thousands of reflections began to move against the current.':
      '码头下方，成千上万的倒影开始逆流而行。',
    'Do you hear that? Someone is singing.': '你听见了吗？有人在唱歌。',
    'A voice rose from the water — soft, ancient, and impossibly close.':
      '水面上响起一个声音——轻柔、古老，近得不可思议。',
    "It's the Star Lantern song. My grandmother used to hum it to me.":
      '那是《星灯谣》。我祖母从前常哼给我听。',
    'I thought it was only a lullaby.': '我还以为那只是一首摇篮曲。',
    'All songs start as lullabies. The lucky ones learn how to guide ships home.':
      '所有的歌都始于摇篮曲。幸运的那些，会学会如何引船归航。',
    'The melody wrapped around the harbor like a silver thread.': '旋律如银线般缠绕着整座港湾。',
    "Hold your lantern high, and don't let go. No matter what you see.":
      '把灯笼举高，别松手。无论你看见什么。',
    'What are we going to see?': '我们会看见什么？',
    'The dark water parted. A path of light opened between the waves, leading out to sea.':
      '漆黑的海水向两边分开，一条光之路在浪间展开，一直通向大海。',
    'Sera... is that a ship?': '瑟拉……那是一艘船吗？',
    'No. {w=0.5}It\'s everyone who ever wished upon these lights.':
      '不。{w=0.5}那是所有曾对着这些灯火许愿的人。',
    'Step onto the path of light.': '踏上光之路。',
    'Stay on the pier and keep singing.': '留在码头，继续歌唱。',
    'Blow out your lantern.': '吹灭你的灯笼。',
    'Together, then.': '那就一起走吧。',
    'Together.': '一起。',
    'Someone has to keep the song alive.': '总得有人把这支歌传下去。',
    'The harbor fell silent.': '整座港湾陷入寂静。',
    'The sea feels warm. Like holding a fresh cup of tea.': '海水是暖的，像捧着一杯刚沏好的热茶。',
    'Their voices rose with the tide, and the ship turned home.': '他们的歌声随潮水升起，那艘船调头归航。',
    'Far out on the water, a hundred lanterns answered.': '远方的海面上，百盏灯火遥遥相应。',
    "Wait— I didn't mean to...": '等等——我不是故意的……',
    'Far away, a single lantern answered from the dark.': '远处的黑暗中，一盏孤灯作出了回应。',
  },
  'mist-harbor': {
    Item: '道具',
    Escape: '逃跑',
    'Max HP': '最大生命',
    'Max MP': '最大魔力',
    Attack: '攻击力',
    Defense: '防御力',
    Possession: '持有物品',
    'Next %1': '下一级 %1',
    '%1 reached level %2!': '%1 升到了 %2 级！',
    "%1's Party": '%1 的队伍',
    '%1 emerged!': '%1 出现了！',
    Defeat: '战斗失败',
    'Obtained %1 ×%2!': '获得了 %1 ×%2！',
    Thunder: '雷',
    Inncraft: '旅店手艺',
    Dagger: '短剑',
    Apron: '围裙',
    Head: '头部',
    'Met Maren': '见过玛伦',
    'Lanterns Lit': '已点亮的灯笼',
    'Fog Level': '雾气浓度',
    'A young dockhand who knows every rope, knot, and secret in the harbor.':
      '年轻的码头杂工，对港口的每一根缆绳、每一个绳结和每一桩秘密都了如指掌。',
    "%1's lantern flares to life!": '%1 的灯笼重新亮了起来！',
    'The wick catches, and the dark steps back.': '灯芯燃起，黑暗退散。',
    'A length of pale driftwood humming with tide magic.': '一截苍白的浮木，低鸣着潮汐的魔力。',
    'Waxed canvas that shrugs off rain and sea spray.': '涂蜡的帆布，能挡开雨水与海浪。',
    '%1 is warmed to the bone.': '%1 从骨子里暖了起来。',
    '%1 feels the chill fade away.': '%1 感到寒意渐渐消散。',
    "%1's wounds ease in the warmth.": '%1 的伤口在暖意中舒缓。',
    '%1 is still glowing from the stew.': '%1 还带着炖汤带来的暖意。',
    'The fog peels back, and something small and bright blinks at you.':
      '雾气散开，一个娇小发亮的东西朝你眨了眨眼。',
    '\\C[5]Fog Sprite\\C[0] hums like rain on a tin roof.': '\\C[5]雾灵\\C[0]发出像雨点敲打铁皮屋顶般的低鸣。',
    '\\C[2]Maren\\C[0] stacks the chairs and hums an old sailing tune.':
      '\\C[2]玛伦\\C[0]叠起椅子，哼起一支古老的水手小调。',
    'Welcome to the Mist Harbor Inn, traveler.': '欢迎来到雾港旅店，旅行者。',
    'The fog rolled in early tonight, so the fire is extra warm.': '今晚雾来得早，所以炉火烧得格外旺。',
    'Rest here as long as you need.': '想歇多久就歇多久。',
    'Take a room for the night.': '住一晚。',
    'Ask about the lighthouse.': '打听灯塔的事。',
    'Just passing through.': '只是路过。',
    '\\C[2]Room three\\C[0] is at the top of the stairs. Mind the loose board.':
      '\\C[2]三号房\\C[0]在楼梯尽头。小心那块松动的木板。',
    'Old Bell': '老钟',
    'The old bell tolls \\V[1] times across the water.': '老钟的钟声越过水面，回荡了 \\V[1] 下。',
    'A lantern flickers in the \\C[3]east window\\C[0] of the inn.':
      '\\C[3]东侧窗户\\C[0]里，一盏灯笼忽明忽暗。',
    'Mist gathers around the pier. You feel \\N[1] watching from the doorway.':
      '雾气在码头边聚拢。你感觉 \\N[1] 正从门口注视着你。',
    'North: Old Lighthouse        South: Harbor Inn': '北：旧灯塔        南：雾港旅店',
    'Please do not feed the fog.': '请勿投喂雾气。',
  },
  'neon-drift': {
    Settings: '设置',
    SPEED: '速度',
    'Your tires are shot. Pull into the garage before the next run.':
      '你的轮胎已经磨废了。下一场比赛前先开进车库。',
    'Careful out there, rookie. The rain washed half the track away.': '小心点，新人。大雨把一半的赛道都冲毁了。',
    'You drift like a delivery truck. Try again when you find some nerve.':
      '你这漂移像在开送货卡车。等你有胆了再来一次吧。',
    'A pressurised canister of nitrous oxide. One good squeeze is all you get.':
      '一罐加压的一氧化二氮。只能痛快地喷上一次。',
    "Engine's dead. Call the tow truck.": '引擎熄火了。叫拖车吧。',
    'Nitro empty!': '氮气耗尽！',
    'Checkpoint reached. Keep the combo alive.': '已通过检查点。保持连击不断。',
    'S RANK — Untouchable!': 'S 级 —— 无人能及！',
    'A RANK — Clean run.': 'A 级 —— 干净利落的一局。',
    'Time bonus: +{0} credits': '时间奖励：+{0} 点数',
    'Tip: Release the accelerator before you turn in. Weight transfer does the rest.':
      '提示：入弯前先松开油门，剩下的交给重心转移。',
    'Tip: A clean drift fills your Nitro gauge faster than a sloppy one.':
      '提示：干净的漂移比拖泥带水的漂移更快攒满氮气。',
    'Tip: Rain slicks the track. Brake earlier than you think you need to.':
      '提示：雨水让赛道湿滑，刹车要比你觉得需要的更早。',
    "Tip: Follow the rival's tire marks through the flooded dockyard.":
      '提示：在积水浸透的船坞里，跟着对手的胎痕走。',
  },
};

let cachedDictionary: Record<string, { translation: string; kind: DemoKind }> | null = null;

export function getDemoDictionary(): Record<string, { translation: string; kind: DemoKind }> {
  if (cachedDictionary) return cachedDictionary;
  const map: Record<string, { translation: string; kind: DemoKind }> = {};
  (Object.keys(DEMO_PENDING) as DemoKind[]).forEach((kind) => {
    for (const [source, translation] of Object.entries(DEMO_PENDING[kind])) {
      if (!map[source]) map[source] = { translation, kind };
    }
  });
  (Object.keys(DEMO_SEEDS) as DemoKind[]).forEach((kind) => {
    for (const seed of DEMO_SEEDS[kind]) {
      if (!map[seed.source]) map[seed.source] = { translation: seed.translation, kind };
    }
  });
  cachedDictionary = map;
  return map;
}

export function demoTranslateText(source: string): string | undefined {
  return getDemoDictionary()[source]?.translation;
}

export function buildSeedMap(kind: DemoKind): Map<string, DemoSeed> {
  const map = new Map<string, DemoSeed>();
  for (const seed of DEMO_SEEDS[kind]) {
    if (!map.has(seed.source)) map.set(seed.source, seed);
  }
  return map;
}

export function demoStatusFor(kind: DemoKind, source: string): EntryStatus | null {
  return buildSeedMap(kind).get(source)?.status ?? null;
}
