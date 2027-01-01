/**
 * Ren'Py 实时桥：写入 game/yuyi_live_bridge.rpy。
 * 通过 config.say_menu_text_filter 捕获每一条对话/菜单文本并应用缓存译文；
 * 首次出现时先显示原文并记录，主程序翻译后写入 cache.json，之后再次调用即返回译文。
 */
export function buildRenpyBridgeScript(): string {
  return `# 游译 Ren'Py 实时桥（由游译自动生成，可在应用内一键卸载）
init 999 python:
    import json as _yuyi_json, os as _yuyi_os, time as _yuyi_time

    _yuyi_live_dir = _yuyi_os.path.join(config.gamedir, "yuyi_live")
    if not _yuyi_os.path.isdir(_yuyi_live_dir):
        _yuyi_os.makedirs(_yuyi_live_dir)
    _yuyi_prev_filter = getattr(config, "say_menu_text_filter", None)
    _yuyi_state = {"mtime": None, "map": {}, "last_text": None, "last_ts": 0.0}

    def _yuyi_read_cache():
        try:
            path = _yuyi_os.path.join(_yuyi_live_dir, "cache.json")
            if _yuyi_os.path.isfile(path):
                mtime = _yuyi_os.path.getmtime(path)
                if mtime != _yuyi_state["mtime"]:
                    with open(path, "r", encoding="utf-8") as f:
                        data = _yuyi_json.load(f)
                    if isinstance(data, dict):
                        _yuyi_state["map"] = data
                    _yuyi_state["mtime"] = mtime
        except Exception:
            pass
        return _yuyi_state["map"]

    def _yuyi_filter(s):
        try:
            key = str(s)
            cache = _yuyi_read_cache()
            hit = cache.get(key)
            now = _yuyi_time.time()
            if _yuyi_state["last_text"] != key or now - _yuyi_state["last_ts"] > 0.6:
                _yuyi_state["last_text"] = key
                _yuyi_state["last_ts"] = now
                with open(_yuyi_os.path.join(_yuyi_live_dir, "captured.jsonl"), "a", encoding="utf-8") as f:
                    f.write(_yuyi_json.dumps({"ts": now, "text": key}, ensure_ascii=False) + "\\n")
            if hit:
                return hit
        except Exception:
            pass
        if _yuyi_prev_filter is not None:
            try:
                return _yuyi_prev_filter(s)
            except Exception:
                pass
        return s

    config.say_menu_text_filter = _yuyi_filter
`;
}

export const RENPY_BRIDGE_FILENAME = 'yuyi_live_bridge.rpy';
export const RENPY_LIVE_DIRNAME = 'yuyi_live';
