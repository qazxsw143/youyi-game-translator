import test from 'node:test';
import assert from 'node:assert/strict';
import { extractProtectedTokens, validateTranslation } from '../src/shared/validate';
import { protectTokens, restoreTokens } from '../src/core/tokens';

test('Ren\'Py 文本标签与插值被识别并校验', () => {
  const src = 'Hello {w=0.4}[player], welcome to {color=#fff}Star Lantern{/color}.';
  const tokens = extractProtectedTokens(src, 'renpy');
  assert.deepEqual(tokens, ['{w=0.4}', '[player]', '{color=#fff}', '{/color}']);
  assert.equal(validateTranslation(src, '你好 {w=0.4}[player]，欢迎来到{color=#fff}星灯{/color}。', 'renpy').length, 0);
  const bad = validateTranslation(src, '你好 [player]，欢迎来到星灯。', 'renpy');
  assert.ok(bad.some((m) => m.code === 'missing_tokens' && m.level === 'error'));
  assert.ok(bad[0].message.includes('{w=0.4}'));
});

test('RPG Maker 控制符与 %1 占位符被识别', () => {
  const src = '\\C[2]Maren\\C[0] gives %1 a \\V[3] lantern.';
  const tokens = extractProtectedTokens(src, 'rpgmaker-mv');
  assert.deepEqual(tokens, ['\\C[2]', '\\C[0]', '%1', '\\V[3]']);
  assert.equal(validateTranslation(src, '\\C[2]玛伦\\C[0]把 \\V[3] 盏灯交给 %1。', 'rpgmaker-mz').length, 0);
  assert.ok(validateTranslation(src, '玛伦把灯交给 %1。', 'rpgmaker-mv').some((m) => m.code === 'missing_tokens'));
  assert.ok(validateTranslation(src, '\\C[2]玛伦\\C[0] 把 %1 的 \\V[3] 灯给了 %1。', 'rpgmaker-mv').some((m) => m.code === 'extra_tokens'));
});

test('Unity 占位符与富文本标签被识别', () => {
  const src = '<color=#ff0>Lap {0}/{1}</color> — %s, {{count}} left';
  const tokens = extractProtectedTokens(src, 'unity');
  assert.deepEqual(tokens, ['<color=#ff0>', '{0}', '{1}', '</color>', '%s', '{{count}}']);
  assert.equal(
    validateTranslation(src, '<color=#ff0>第 {0}/{1} 圈</color> — %s，还剩 {{count}}', 'unity').length,
    0,
  );
  const bad = validateTranslation(src, '<color=#ff0>第 0/1 圈</color> — %s，还剩很多', 'unity');
  assert.ok(bad.some((m) => m.message.includes('{0}') && m.message.includes('{1}') && m.message.includes('{{count}}')));
});

test('私有区占位符保护与还原', () => {
  const text = 'Hello {0}, meet {name} and %s, {{count}}!';
  const p = protectTokens(text, 'unity');
  assert.equal(p.tokens.length, 4);
  assert.ok(!p.text.includes('{0}'));
  assert.equal(restoreTokens(p.text, p.tokens), text);
  // 模拟传统引擎在占位符两侧加空格/改写文字
  const fake = '你好 ' + p.text.slice(6);
  const restored = restoreTokens(fake, p.tokens);
  assert.ok(restored.includes('{0}'));
  assert.ok(restored.includes('{name}'));
  assert.ok(restored.includes('%s'));
  assert.ok(restored.includes('{{count}}'));
});

test('空译文与忽略状态', () => {
  assert.equal(validateTranslation('Hello', '   ', 'generic')[0].code, 'empty');
  assert.equal(validateTranslation('Plain text', '纯文本', 'generic').length, 0);
});
