import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { buildRpgMakerHookScript } from '../src/core/live/rpgmakerHookScript';

interface Harness {
  window: any;
  context: any;
  messages: any[];
  timers: Array<{ id: number; fn: () => void; ms: number; cleared: boolean }>;
  runTimers: () => void;
}

function createHarness() {
  const messages: any[] = [];
  const timers: Array<{ id: number; fn: () => void; ms: number; cleared: boolean }> = [];
  const window: any = {};
  function FakeWindowMessage(this: any) {
    this.origCalls = 0;
  }
  FakeWindowMessage.prototype.startMessage = function () {
    this.origCalls += 1;
    this.startedText = window.$gameMessage._text.slice();
    this.startedChoices = (window.$gameMessage._choices || []).slice();
  };
  window.Window_Message = FakeWindowMessage;
  window.window = window;
  window.globalThis = window;
  window.Utils = { RPGMAKER_NAME: 'RPG Maker MV', RPGMAKER_VERSION: '1.6.2' };
  window.__yuyiSend = (payload: string) => messages.push(JSON.parse(payload));
  window.setTimeout = (fn: () => void, ms: number) => {
    const id = timers.length + 1;
    timers.push({ id, fn, ms, cleared: false });
    return id;
  };
  window.clearTimeout = (id: number) => {
    const t = timers.find((x) => x.id === id);
    if (t) t.cleared = true;
  };
  window.$gameMessage = {
    _text: ['The lanterns are beautiful tonight... {w=0.4}aren\'t they?'],
    _choices: ['Step onto the path of light.', 'Stay on the pier.'],
    _speakerName: 'Sera',
  };
  const context = vm.createContext(window);
  return { window, context, messages, timers } as unknown as Harness & { window: any; context: any };
}

function start(h: any, text: string[], choices: string[] = [], speaker = 'Sera') {
  h.window.$gameMessage = { _text: [...text], _choices: [...choices], _speakerName: speaker };
  const inst = new h.window.Window_Message();
  const ret = inst.startMessage();
  return { inst, ret };
}

test('RPG Maker 挂钩：拦截对话，等待译文后回填并放行', () => {
  const h = createHarness() as any;
  const out = vm.runInContext(buildRpgMakerHookScript(), h.context);
  assert.equal(out, 'scheduled');
  assert.equal(h.window.__yuyiInstalled, true);
  assert.equal(h.messages[0].type, 'ready');
  assert.match(h.messages[0].engine, /RPG Maker MV/);

  const { inst } = start(h, ["The lanterns are beautiful tonight... {w=0.4}aren't they?"], ['Step onto the path of light.', 'Stay on the pier.']);
  assert.equal(inst.origCalls, 0, '等待译文期间不应急着显示原文');
  const evt = h.messages.find((m: any) => m.type === 'dialogue');
  assert.ok(evt);
  assert.equal(evt.speaker, 'Sera');
  assert.equal(evt.text, "The lanterns are beautiful tonight... {w=0.4}aren't they?");
  assert.deepEqual(evt.choices, ['Step onto the path of light.', 'Stay on the pier.']);

  h.window.__yuyiDeliver(
    evt.id,
    JSON.stringify({
      lines: ['今晚的灯火真美……{w=0.4}不是吗？'],
      choices: ['踏上光之路。', '留在码头。'],
      speaker: '瑟拉',
    }),
  );
  assert.equal(inst.origCalls, 1);
  assert.deepEqual([...inst.startedText], ['今晚的灯火真美……{w=0.4}不是吗？']);
  assert.deepEqual([...inst.startedChoices], ['踏上光之路。', '留在码头。']);
  assert.equal(h.window.$gameMessage._speakerName, '瑟拉');

  // 同一对话再次出现：直接命中缓存，不再等待、不再发送捕获事件
  const before = h.messages.filter((m: any) => m.type === 'dialogue').length;
  const second = start(h, ["The lanterns are beautiful tonight... {w=0.4}aren't they?"], ['Step onto the path of light.', 'Stay on the pier.']);
  assert.equal(second.inst.origCalls, 1);
  assert.deepEqual([...second.inst.startedText], ['今晚的灯火真美……{w=0.4}不是吗？']);
  assert.equal(h.messages.filter((m: any) => m.type === 'dialogue').length, before);
});

test('RPG Maker 挂钩：超时回退原文，迟到的译文只写入缓存', () => {
  const h = createHarness() as any;
  vm.runInContext(buildRpgMakerHookScript(), h.context);
  const { inst } = start(h, ['Do you hear that? Someone is singing.'], [], '');
  assert.equal(inst.origCalls, 0);
  const evt = h.messages.find((m: any) => m.type === 'dialogue');
  const waitTimer = h.timers.find((t: any) => t.ms === 3800 && !t.cleared);
  assert.ok(waitTimer, '应设置 3.8 秒等待定时器');
  waitTimer.fn();
  assert.equal(inst.origCalls, 1);
  assert.deepEqual([...inst.startedText], ['Do you hear that? Someone is singing.']);

  // 译文迟到：不再放行第二次，只缓存
  h.window.__yuyiDeliver(evt.id, JSON.stringify({ lines: ['你听见了吗？有人在唱歌。'] }));
  assert.equal(inst.origCalls, 1);
  const again = start(h, ['Do you hear that? Someone is singing.'], [], '');
  assert.equal(again.inst.origCalls, 1);
  assert.deepEqual([...again.inst.startedText], ['你听见了吗？有人在唱歌。']);
});

test('RPG Maker 挂钩：release 立即放行；多行文本逐行替换', () => {
  const h = createHarness() as any;
  vm.runInContext(buildRpgMakerHookScript(), h.context);
  const a = start(h, ['Line one.', 'Line two.'], [], 'Maren');
  assert.equal(a.inst.origCalls, 0);
  const e1 = h.messages.filter((m: any) => m.type === 'dialogue').pop();
  h.window.__yuyiRelease(e1.id);
  assert.equal(a.inst.origCalls, 1);
  assert.deepEqual([...a.inst.startedText], ['Line one.', 'Line two.']);

  const b = start(h, ['Line one.', 'Line two.'], [], 'Maren');
  const e2 = h.messages.filter((m: any) => m.type === 'dialogue').pop();
  h.window.__yuyiDeliver(e2.id, JSON.stringify({ text: '第一行。\n第二行。', choices: [] }));
  assert.equal(b.inst.origCalls, 1);
  assert.deepEqual([...b.inst.startedText], ['第一行。', '第二行。']);
});

test('RPG Maker 挂钩：消息为空时直接透传，脚本可重复注入', () => {
  const h = createHarness() as any;
  vm.runInContext(buildRpgMakerHookScript(), h.context);
  h.window.$gameMessage = { _text: [], _choices: [], _speakerName: '' };
  const inst = new h.window.Window_Message();
  inst.startMessage();
  assert.equal(inst.origCalls, 1);
  const again = vm.runInContext(buildRpgMakerHookScript(), h.context);
  assert.equal(again, 'already');
});
