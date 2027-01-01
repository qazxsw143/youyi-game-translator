/**
 * RPG Maker MV / MZ 实时挂钩脚本。
 * 通过 Chromium DevTools Protocol 注入页面：
 *  - 拦截 Window_Message.prototype.startMessage
 *  - 捕获当前对话、说话人、选项，发送给游译主进程
 *  - 短暂等待译文（最多 3.8 秒），命中后直接替换内存中的文本再显示；超时则先显示原文
 *  - 译文会按“说话人 + 原文 + 选项”缓存，下次出现同一对话时立即使用
 */
export function buildRpgMakerHookScript(): string {
  return `(function () {
  if (window.__yuyiInstalled) return 'already';
  var tried = 0;
  function hashString(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36) + '_' + str.length.toString(36);
  }
  function install() {
    tried++;
    if (typeof Window_Message === 'undefined' || !Window_Message.prototype || typeof Window_Message.prototype.startMessage !== 'function') {
      if (tried < 600) setTimeout(install, 250);
      return;
    }
    var origStart = Window_Message.prototype.startMessage;
    var pending = {};
    window.__yuyiCache = window.__yuyiCache || {};
    window.__yuyiInstalled = true;

    function send(obj) {
      try { if (typeof window.__yuyiSend === 'function') window.__yuyiSend(JSON.stringify(obj)); } catch (e) {}
    }
    function capture(gm) {
      var texts = Array.isArray(gm._text) ? gm._text.map(function (v) { return String(v); }) : [];
      var choices = Array.isArray(gm._choices) ? gm._choices.map(function (v) { return String(v); }) : [];
      var speaker = (gm._speakerName !== undefined && gm._speakerName !== null) ? gm._speakerName : (gm._name || '');
      return { texts: texts, choices: choices, speaker: String(speaker || '') };
    }
    function apply(gm, tr) {
      if (Array.isArray(tr.lines) && tr.lines.length > 0) gm._text = tr.lines.slice();
      else if (typeof tr.text === 'string') gm._text = tr.text.split('\\n');
      if (Array.isArray(tr.choices) && Array.isArray(gm._choices) && tr.choices.length === gm._choices.length) {
        gm._choices = tr.choices.slice();
      }
      if (typeof tr.speaker === 'string') {
        if ('_speakerName' in gm) gm._speakerName = tr.speaker;
        else if ('_name' in gm) gm._name = tr.speaker;
      }
    }
    function finish(id, tr) {
      var p = pending[id];
      if (!p) return;
      delete pending[id];
      clearTimeout(p.timer);
      if (tr) {
        window.__yuyiCache[id] = tr;
        apply(p.gm, tr);
      }
      origStart.apply(p.self, p.args);
    }
    window.__yuyiDeliver = function (id, payload) {
      var tr = null;
      try { tr = typeof payload === 'string' ? JSON.parse(payload) : payload; } catch (e) { tr = null; }
      if (!tr) { finish(id, null); return; }
      window.__yuyiCache[id] = tr;
      if (pending[id]) finish(id, tr);
    };
    window.__yuyiRelease = function (id) { finish(id, null); };
    window.__yuyiClearCache = function () { window.__yuyiCache = {}; };

    Window_Message.prototype.startMessage = function () {
      var gm = window.$gameMessage;
      if (!gm || !Array.isArray(gm._text) || gm._text.length === 0) return origStart.apply(this, arguments);
      try {
        var cap = capture(gm);
        var key = cap.speaker + '\\u0001' + cap.texts.join('\\n') + '\\u0001' + cap.choices.join('\\n');
        var id = 'd' + hashString(key);
        var cached = window.__yuyiCache[id];
        if (cached) { apply(gm, cached); return origStart.apply(this, arguments); }
        if (pending[id]) return;
        var entry = { self: this, args: arguments, gm: gm, timer: 0 };
        pending[id] = entry;
        entry.timer = setTimeout(function () { if (pending[id] === entry) finish(id, null); }, 3800);
        send({
          type: 'dialogue',
          id: id,
          speaker: cap.speaker,
          text: cap.texts.join('\\n'),
          lines: cap.texts,
          choices: cap.choices
        });
        return;
      } catch (e) {
        send({ type: 'error', message: String(e && e.message ? e.message : e) });
      }
      return origStart.apply(this, arguments);
    };
    var name = (window.Utils && window.Utils.RPGMAKER_NAME) || 'RPG Maker';
    var version = (window.Utils && window.Utils.RPGMAKER_VERSION) || '';
    send({ type: 'ready', engine: name + (version ? ' ' + version : '') });
  }
  install();
  return 'scheduled';
})()`;
}
