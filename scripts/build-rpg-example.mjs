// 生成「雾港旅店」RPG Maker MV 示例数据（仅示例数据，不包含引擎运行时）
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('examples/mist-harbor');
const dataDir = path.join(root, 'www', 'data');
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(path.join(root, 'www', 'js'), { recursive: true });

const write = (name, data) => {
  fs.writeFileSync(path.join(dataDir, name), JSON.stringify(data), 'utf8');
};

write('System.json', {
  gameTitle: 'Mist Harbor Inn',
  currencyUnit: 'G',
  terms: {
    basic: ['Level', 'Lv', 'HP', 'HP', 'MP', 'MP'],
    commands: ['Attack', 'Guard', 'Item', 'Escape'],
    params: ['Max HP', 'Max MP', 'Attack', 'Defense'],
    messages: {
      alwaysDash: 'Always Dash',
      commandRemember: 'Command Remember',
      possession: 'Possession',
      expNext: 'Next %1',
      levelUp: '%1 reached level %2!',
      partyName: "%1's Party",
      emergeBattle: '%1 emerged!',
      victory: 'Victory!',
      defeat: 'Defeat',
      obtainItem: 'Obtained %1 ×%2!',
    },
  },
  elements: ['', 'Fire', 'Ice', 'Thunder', 'Water'],
  skillTypes: ['', 'Arcane', 'Inncraft'],
  weaponTypes: ['', 'Staff', 'Dagger'],
  armorTypes: ['', 'Cloak', 'Apron'],
  equipTypes: ['', 'Weapon', 'Shield', 'Head', 'Body'],
  switches: ['', 'Bell Rung', 'Met Maren'],
  variables: ['', 'Lanterns Lit', 'Fog Level'],
});

write('Actors.json', [
  null,
  {
    id: 1,
    name: 'Maren',
    nickname: 'The Kettle Keeper',
    profile: 'Maren runs the Mist Harbor Inn with a kettle in one hand and a lantern in the other.',
  },
  {
    id: 2,
    name: 'Finn',
    nickname: 'Dockhand',
    profile: 'A young dockhand who knows every rope, knot, and secret in the harbor.',
  },
]);

write('Classes.json', [null, { id: 1, name: 'Lamplighter' }]);

write('Skills.json', [
  null,
  {
    id: 1,
    name: 'Kindle',
    description: 'Coax a small flame back into a dying lantern.',
    message1: "%1's lantern flares to life!",
    message2: 'The wick catches, and the dark steps back.',
  },
]);

write('Items.json', [
  null,
  {
    id: 1,
    name: 'Warm Stew',
    description: 'A hearty bowl that chases the harbor chill away. Restores 200 HP.',
  },
  {
    id: 2,
    name: 'Lighthouse Key',
    description: 'A brass key worn smooth by salt and years.',
  },
  {
    id: 3,
    name: 'Fog Lantern',
    description: 'A lantern that burns steady even in the thickest mist.',
  },
]);

write('Weapons.json', [
  null,
  {
    id: 1,
    name: 'Driftwood Staff',
    description: 'A length of pale driftwood humming with tide magic.',
  },
]);

write('Armors.json', [
  null,
  {
    id: 1,
    name: 'Oilskin Coat',
    description: 'Waxed canvas that shrugs off rain and sea spray.',
  },
]);

write('States.json', [
  null,
  {
    id: 1,
    name: 'Warmed',
    message1: '%1 is warmed to the bone.',
    message2: '%1 feels the chill fade away.',
    message3: "%1's wounds ease in the warmth.",
    message4: '%1 is still glowing from the stew.',
  },
]);

write('Enemies.json', [null, { id: 1, name: 'Fog Sprite' }]);

write('Troops.json', [
  null,
  {
    id: 1,
    name: 'Fog Sprites',
    pages: [
      {
        list: [
          { code: 101, indent: 0, parameters: ['', 0, 0, 2] },
          { code: 401, indent: 0, parameters: ['The fog peels back, and something small and bright blinks at you.'] },
          { code: 401, indent: 0, parameters: ['\\C[5]Fog Sprite\\C[0] hums like rain on a tin roof.'] },
          { code: 0, indent: 0, parameters: [] },
        ],
      },
    ],
  },
]);

write('CommonEvents.json', [
  null,
  {
    id: 1,
    name: 'Dawn Bell',
    list: [
      { code: 101, indent: 0, parameters: ['', 0, 0, 2, 'Maren'] },
      { code: 401, indent: 0, parameters: ['Dawn breaks over Mist Harbor.'] },
      { code: 401, indent: 0, parameters: ['\\C[2]Maren\\C[0] stacks the chairs and hums an old sailing tune.'] },
      { code: 0, indent: 0, parameters: [] },
    ],
  },
]);

write('MapInfos.json', [
  null,
  { id: 1, name: 'Mist Harbor' },
  { id: 2, name: 'Harbor Inn' },
  { id: 3, name: 'Old Lighthouse' },
]);

write('Map001.json', {
  displayName: 'Mist Harbor',
  events: {
    1: {
      id: 1,
      name: 'Maren',
      pages: [
        {
          list: [
            { code: 101, indent: 0, parameters: ['', 0, 0, 2] },
            { code: 401, indent: 0, parameters: ['Welcome to the Mist Harbor Inn, traveler.'] },
            { code: 401, indent: 0, parameters: ['The fog rolled in early tonight, so the fire is extra warm.'] },
            { code: 401, indent: 0, parameters: ['Rest here as long as you need.'] },
            {
              code: 102,
              indent: 0,
              parameters: [['Take a room for the night.', 'Ask about the lighthouse.', 'Just passing through.'], 2, 0, 2, 0],
            },
            { code: 402, indent: 0, parameters: [0, 'Take a room'] },
            { code: 401, indent: 0, parameters: ['\\C[2]Room three\\C[0] is at the top of the stairs. Mind the loose board.'] },
            { code: 0, indent: 0, parameters: [] },
          ],
        },
      ],
    },
    2: {
      id: 2,
      name: 'Harbor Bell',
      pages: [
        {
          list: [
            { code: 101, indent: 0, parameters: ['', 0, 0, 2, 'Old Bell'] },
            { code: 401, indent: 0, parameters: ['The old bell tolls \\V[1] times across the water.'] },
            { code: 401, indent: 0, parameters: ['A lantern flickers in the \\C[3]east window\\C[0] of the inn.'] },
            { code: 401, indent: 0, parameters: ['Mist gathers around the pier. You feel \\N[1] watching from the doorway.'] },
            { code: 0, indent: 0, parameters: [] },
          ],
        },
      ],
    },
    3: {
      id: 3,
      name: 'Signpost',
      pages: [
        {
          list: [
            { code: 101, indent: 0, parameters: ['', 0, 0, 2] },
            { code: 405, indent: 0, parameters: ['North: Old Lighthouse        South: Harbor Inn'] },
            { code: 405, indent: 0, parameters: ['Please do not feed the fog.'] },
            { code: 0, indent: 0, parameters: [] },
          ],
        },
      ],
    },
  },
});

fs.writeFileSync(path.join(root, 'www', 'js', 'rpg_core.js'), '// RPG Maker MV core (sample placeholder)\n', 'utf8');
console.log('Generated RPG Maker MV sample at', root);
