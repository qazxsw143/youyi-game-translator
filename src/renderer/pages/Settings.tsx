import React, { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  CircleAlert,
  Eye,
  EyeOff,
  FolderOpen,
  Globe2,
  Info,
  KeyRound,
  Languages,
  PlugZap,
  RotateCcw,
  Save,
  Server,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import type {
  BaiduConfig,
  DeepLConfig,
  LibreTranslateConfig,
  OpenAIConfig,
  Settings,
  SourceLang,
  TargetLang,
  TranslationEngineId,
} from '../../shared/types';
import { SOURCE_LANG_LABELS, TARGET_LANG_LABELS } from '../../shared/types';
import { useApp } from '../context';
import {
  OPENAI_PRESETS,
  TRANS_ENGINE_META,
  TRANSLATION_ENGINES,
  cx,
  engineReadiness,
  errorText,
} from '../lib';
import { PageHeader } from '../components/shell';
import { EngineBadge, Spinner, Toggle, TransEngineBadge } from '../components/ui';

interface TestState {
  engine: TranslationEngineId;
  status: 'loading' | 'ok' | 'fail';
  translated?: string;
  error?: string;
  latencyMs?: number;
}

export default function SettingsPage() {
  const app = useApp();
  const { settings, info } = app;

  const [draft, setDraft] = useState<Settings>(settings);
  const [saving, setSaving] = useState(false);
  const [testState, setTestState] = useState<TestState | null>(null);
  const [reveal, setReveal] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setDraft(settings);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  useEffect(() => {
    setTestState(null);
  }, [draft.engine]);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(settings), [draft, settings]);

  const patchOpenAI = (patch: Partial<OpenAIConfig>) =>
    setDraft((d) => ({ ...d, engines: { ...d.engines, openai: { ...d.engines.openai, ...patch } } }));
  const patchDeepL = (patch: Partial<DeepLConfig>) =>
    setDraft((d) => ({ ...d, engines: { ...d.engines, deepl: { ...d.engines.deepl, ...patch } } }));
  const patchLibre = (patch: Partial<LibreTranslateConfig>) =>
    setDraft((d) => ({ ...d, engines: { ...d.engines, libretranslate: { ...d.engines.libretranslate, ...patch } } }));
  const patchBaidu = (patch: Partial<BaiduConfig>) =>
    setDraft((d) => ({ ...d, engines: { ...d.engines, baidu: { ...d.engines.baidu, ...patch } } }));
  const patchGoogle = (enabled: boolean) =>
    setDraft((d) => ({ ...d, engines: { ...d.engines, google: { ...d.engines.google, enabled } } }));

  const toggleReveal = (key: string) => setReveal((r) => ({ ...r, [key]: !r[key] }));

  const activePreset = useMemo(() => {
    const cur = draft.engines.openai.baseUrl.trim();
    if (!cur) return 'custom';
    const hit = OPENAI_PRESETS.find((p) => p.id !== 'custom' && p.baseUrl === cur);
    return hit ? hit.id : 'custom';
  }, [draft.engines.openai.baseUrl]);

  const applyPreset = (id: string) => {
    const p = OPENAI_PRESETS.find((x) => x.id === id);
    if (!p) return;
    patchOpenAI({ baseUrl: p.baseUrl, model: p.model });
  };

  const testEngine = async () => {
    if (testState?.status === 'loading') return;
    const engine = draft.engine;
    setTestState({ engine, status: 'loading' });
    try {
      const res = await window.yuyi.testEngine({ engine, settings: draft });
      setTestState({
        engine,
        status: res.ok ? 'ok' : 'fail',
        translated: res.translated,
        error: res.error,
        latencyMs: res.latencyMs,
      });
    } catch (err) {
      setTestState({ engine, status: 'fail', error: errorText(err) });
    }
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    const saved = await app.saveSettings(draft);
    setSaving(false);
    if (saved) {
      setDraft(saved);
      app.notify('success', '设置已保存', `当前翻译引擎：${TRANS_ENGINE_META[saved.engine].name}${saved.engine === 'demo' ? '（离线演示）' : ''}`);
    }
  };

  const browseSdk = async () => {
    try {
      const dir = await window.yuyi.selectDirectory('选择 Ren\u2019Py SDK 目录（包含 renpy.exe 或 renpy.py）');
      if (dir) setDraft((d) => ({ ...d, renpySdkPath: dir }));
    } catch (err) {
      app.notify('error', '选择目录失败', errorText(err));
    }
  };

  const currentMeta = TRANS_ENGINE_META[draft.engine];
  const openai = draft.engines.openai;
  const deepl = draft.engines.deepl;
  const libre = draft.engines.libretranslate;
  const baidu = draft.engines.baidu;

  return (
    <div className="page">
      <PageHeader
        eyebrow="设置"
        title="设置"
        subtitle="配置翻译引擎、语言偏好、请求参数与 Ren'Py SDK。API Key 等凭证会经系统安全存储加密后保存在本机数据目录，不会随项目导出。"
        actions={
          <>
            {dirty ? (
              <button className="btn btn-ghost" onClick={() => setDraft(settings)} disabled={saving}>
                <RotateCcw size={14} />
                放弃更改
              </button>
            ) : null}
            <button className="btn btn-primary" onClick={() => void save()} disabled={saving || !dirty} title={dirty ? '保存全部设置' : '当前没有未保存的更改'}>
              {saving ? <Spinner size={14} /> : <Save size={15} />}
              保存设置
            </button>
          </>
        }
      />

      <div className="settings-wrap">
        {/* ---------- 1. 默认翻译引擎 ---------- */}
        <section className="card card-pad">
          <div className="settings-section-title">
            <span className="step-tag">01</span>
            <Languages size={17} style={{ color: 'var(--amber)' }} />
            翻译引擎
          </div>
          <div className="settings-section-sub">选择默认使用的翻译引擎；在翻译工作台也可以随时切换。每批翻译开始前会读取这里保存的配置。</div>
          <div className="trans-engines" style={{ marginBottom: 0 }}>
            {TRANSLATION_ENGINES.map((id) => {
              const meta = TRANS_ENGINE_META[id];
              const r = engineReadiness(id, draft);
              const active = draft.engine === id;
              return (
                <button
                  key={id}
                  className={cx('trans-engine', active && 'is-active')}
                  style={{ ['--eng-color' as string]: meta.color }}
                  onClick={() => setDraft((d) => ({ ...d, engine: id }))}
                  aria-pressed={active}
                >
                  <div className="trans-engine-top">
                    <span className="trans-eng-glyph">{meta.glyph}</span>
                  </div>
                  <div className="trans-engine-name">{meta.name}</div>
                  <div className="trans-engine-sub">{meta.sub}</div>
                  <div className={cx('trans-engine-status', r.ready ? 'is-ok' : 'is-warn')}>
                    <i />
                    {r.label} · {r.hint}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* ---------- 2. 引擎参数 ---------- */}
        <section className="card card-pad">
          <div className="card-head" style={{ marginBottom: 8 }}>
            <div className="settings-section-title" style={{ marginBottom: 0 }}>
              <span className="step-tag">02</span>
              <SlidersHorizontal size={17} style={{ color: 'var(--amber)' }} />
              {currentMeta.name} · 参数配置
            </div>
            <TransEngineBadge engine={draft.engine} active />
          </div>
          <div className="settings-section-sub" style={{ marginBottom: 16 }}>
            {draft.engine === 'openai' && '兼容所有 OpenAI Chat Completions 协议的服务。建议使用支持 JSON 输出的模型；若模型不支持 JSON 模式，游译会自动降级解析纯文本与逐条补译。'}
            {draft.engine === 'deepl' && '使用 DeepL 官方翻译 API（api-free.deepl.com 或 api.deepl.com）。请填写对应账号的 Authentication Key。'}
            {draft.engine === 'google' && '使用 Google 翻译的免费网页接口，无需 API Key，适合轻量测试。受网络环境影响，部分网络环境可能无法访问。'}
            {draft.engine === 'libretranslate' && '支持公共实例或自托管的 LibreTranslate 服务（默认端口 5000）。自托管时可将地址改为 http://127.0.0.1:5000。'}
            {draft.engine === 'baidu' && '使用百度翻译开放平台的通用文本翻译 API（fanyi-api.baidu.com）。请填写自己账号的 APP ID 与密钥；签名在本地计算，密钥仅保存在本机。标准版 QPS 为 1，游译会自动合并文本并节流重试。'}
            {draft.engine === 'offline' && '使用随应用附带的离线神经翻译模型（OPUS-MT 量化 ONNX，本地 CPU 推理），全程不联网。当前支持英语、日语原文翻译为简体中文：日语经英文中转；常见界面短语优先走内置词表，其它文本由模型翻译。'}
            {draft.engine === 'demo' && '完全离线的演示引擎，内置三个示例工程全部文本的示例译文，不需要任何配置与网络。'}
          </div>

          {draft.engine === 'openai' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="field">
                <label className="field-label">
                  快速预设
                  <small>点击填入 Base URL 与模型名，API Key 保留不变</small>
                </label>
                <div className="preset-row">
                  {OPENAI_PRESETS.map((p) => (
                    <button key={p.id} className={cx('preset-chip', activePreset === p.id && 'is-active')} onClick={() => applyPreset(p.id)}>
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>
              <div className="field-grid">
                <div className="field">
                  <label className="field-label">Base URL</label>
                  <input
                    className="input input-mono"
                    value={openai.baseUrl}
                    onChange={(e) => patchOpenAI({ baseUrl: e.target.value })}
                    placeholder="https://api.openai.com/v1"
                    spellCheck={false}
                  />
                  <div className="field-hint">填到 /v1 即可，游译会自动拼接 /chat/completions。LM Studio 默认地址为 http://127.0.0.1:1234/v1，可在上方快速预设中一键填入。</div>
                </div>
                <div className="field">
                  <label className="field-label">模型名称</label>
                  <input
                    className="input input-mono"
                    value={openai.model}
                    onChange={(e) => patchOpenAI({ model: e.target.value })}
                    placeholder="gpt-4o-mini"
                    spellCheck={false}
                  />
                  <div className="field-hint">例如 deepseek-chat、gpt-4o-mini、qwen-plus、本地 Ollama / LM Studio 模型名。</div>
                </div>
              </div>
              <div className="field-grid">
                <div className="field">
                  <label className="field-label">
                    API Key
                    <small>本地模型（localhost / 127.0.0.1）可留空</small>
                  </label>
                  <div className="input-affix">
                    <input
                      className="input input-mono"
                      type={reveal.openai ? 'text' : 'password'}
                      value={openai.apiKey}
                      onChange={(e) => patchOpenAI({ apiKey: e.target.value })}
                      placeholder="sk-..."
                      spellCheck={false}
                      autoComplete="off"
                    />
                    <button className="icon-btn" onClick={() => toggleReveal('openai')} title={reveal.openai ? '隐藏' : '显示'} tabIndex={-1}>
                      {reveal.openai ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                  <div className="field-hint">以密码形式加密保存在本机；界面上不会回显明文，除非点击眼睛图标。</div>
                </div>
                <div className="field">
                  <label className="field-label">
                    每批条数
                    <small>1–30，默认 10</small>
                  </label>
                  <input
                    className="input"
                    type="number"
                    min={1}
                    max={30}
                    value={openai.batchSize}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      patchOpenAI({ batchSize: Number.isFinite(n) ? Math.min(30, Math.max(1, Math.round(n))) : 10 });
                    }}
                  />
                  <div className="field-hint">每批发送的文本条数越多越省请求，但单批失败影响范围更大；建议 8–15。</div>
                </div>
              </div>
            </div>
          ) : null}

          {draft.engine === 'deepl' ? (
            <div className="field-grid">
              <div className="field">
                <label className="field-label">
                  DeepL API Key
                  <small>免费版 Key 通常以 :fx 结尾</small>
                </label>
                <div className="input-affix">
                  <input
                    className="input input-mono"
                    type={reveal.deepl ? 'text' : 'password'}
                    value={deepl.apiKey}
                    onChange={(e) => patchDeepL({ apiKey: e.target.value })}
                    placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx:fx"
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <button className="icon-btn" onClick={() => toggleReveal('deepl')} title={reveal.deepl ? '隐藏' : '显示'} tabIndex={-1}>
                    {reveal.deepl ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                <div className="field-hint">游译会根据 Key 是否以 :fx 结尾自动选择免费版 / 专业版接口地址。</div>
              </div>
            </div>
          ) : null}

          {draft.engine === 'google' ? (
            <div className="switch-row">
              <div className="switch-info">
                <b>启用 Google 免费翻译</b>
                <span>使用非官方的 translate.googleapis.com 公共接口，无需密钥；请求频率过高时可能被暂时限流。</span>
              </div>
              <Toggle checked={draft.engines.google.enabled} onChange={patchGoogle} />
            </div>
          ) : null}

          {draft.engine === 'libretranslate' ? (
            <div className="field-grid">
              <div className="field">
                <label className="field-label">服务地址</label>
                <input
                  className="input input-mono"
                  value={libre.url}
                  onChange={(e) => patchLibre({ url: e.target.value })}
                  placeholder="https://libretranslate.com 或 http://127.0.0.1:5000"
                  spellCheck={false}
                />
                <div className="field-hint">填写服务根地址即可，游译会自动调用 /translate。</div>
              </div>
              <div className="field">
                <label className="field-label">
                  API Key
                  <small>可选，公共实例可能要求</small>
                </label>
                <div className="input-affix">
                  <input
                    className="input input-mono"
                    type={reveal.libre ? 'text' : 'password'}
                    value={libre.apiKey}
                    onChange={(e) => patchLibre({ apiKey: e.target.value })}
                    placeholder="可留空"
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <button className="icon-btn" onClick={() => toggleReveal('libre')} title={reveal.libre ? '隐藏' : '显示'} tabIndex={-1}>
                    {reveal.libre ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                <div className="field-hint">自托管服务通常无需 Key；游译会保留受保护片段的占位符。</div>
              </div>
            </div>
          ) : null}

          {draft.engine === 'baidu' ? (
            <div className="field-grid">
              <div className="field">
                <label className="field-label">
                  APP ID
                  <small>百度翻译开放平台 · 开发者信息</small>
                </label>
                <input
                  className="input input-mono"
                  value={baidu.appId}
                  onChange={(e) => patchBaidu({ appId: e.target.value })}
                  placeholder="例如 20240101000000001"
                  spellCheck={false}
                  autoComplete="off"
                />
                <div className="field-hint">在 fanyi-api.baidu.com 注册并开通「通用文本翻译」后，在管理控制台查看 APP ID。</div>
              </div>
              <div className="field">
                <label className="field-label">
                  密钥（Secret Key）
                  <small>仅保存在本机，界面不明文显示</small>
                </label>
                <div className="input-affix">
                  <input
                    className="input input-mono"
                    type={reveal.baidu ? 'text' : 'password'}
                    value={baidu.secretKey}
                    onChange={(e) => patchBaidu({ secretKey: e.target.value })}
                    placeholder="填写应用对应的密钥"
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <button className="icon-btn" onClick={() => toggleReveal('baidu')} title={reveal.baidu ? '隐藏' : '显示'} tabIndex={-1}>
                    {reveal.baidu ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                <div className="field-hint">签名在本地用 MD5(appid + query + salt + 密钥) 生成；免费标准版有字符额度与 1 QPS 限制。</div>
              </div>
            </div>
          ) : null}

          {draft.engine === 'offline' ? (
            <div className="helper-box">
              <Sparkles size={15} />
              <span>
                离线模型随应用附带（约 230 MB），首次翻译前加载需 1–3 秒。支持源语言「英语 / 日语 / 自动识别」→ 目标语言「简体中文」；长句由 OPUS-MT 小模型翻译，质量适合辅助理解与离线兜底，正式本地化建议仍用大模型或 DeepL 审校。术语表与受保护占位符同样生效。
              </span>
            </div>
          ) : null}

          {draft.engine === 'demo' ? (
            <div className="helper-box">
              <Sparkles size={15} />
              <span>
                演示引擎适合首次体验：导入「星灯物语」「雾港旅店」「霓虹漂移」后，可离线完成翻译 → 审校 → 写回 → 还原的完整流程。词库之外的文本会原样返回，不会真正翻译。
              </span>
            </div>
          ) : null}

          <div className="test-row">
            <button className="btn btn-teal btn-sm" onClick={() => void testEngine()} disabled={testState?.status === 'loading'}>
              {testState?.status === 'loading' ? <Spinner size={13} /> : <PlugZap size={14} />}
              测试连接
            </button>
            <span style={{ fontSize: 12.5, color: 'var(--text-3)' }}>
              发送一句示例文本「Hello, adventurer! Welcome to the Silver Lantern Inn.」，使用上方尚未保存的草稿参数测试。
            </span>
          </div>
          {testState ? (
            testState.status === 'loading' ? (
              <div className="test-result test-loading">
                <Spinner size={14} />
                <span>正在测试 {TRANS_ENGINE_META[testState.engine].name} 的连接与翻译结果…</span>
              </div>
            ) : testState.status === 'ok' ? (
              <div className="test-result test-ok">
                <CheckCircle2 size={15} />
                <span>
                  <b>连接成功</b> · 耗时 {testState.latencyMs ?? 0} ms
                  <br />
                  示例译文：{testState.translated}
                </span>
              </div>
            ) : (
              <div className="test-result test-fail">
                <CircleAlert size={15} />
                <span>
                  <b>测试失败</b> · 耗时 {testState.latencyMs ?? 0} ms
                  <br />
                  {testState.error || '未知错误，请检查参数与网络。'}
                </span>
              </div>
            )
          ) : null}
        </section>

        {/* ---------- 3. 语言偏好 ---------- */}
        <section className="card card-pad">
          <div className="settings-section-title">
            <span className="step-tag">03</span>
            <Globe2 size={17} style={{ color: 'var(--amber)' }} />
            语言偏好
          </div>
          <div className="settings-section-sub">用于新建项目时的默认语言方向；已有项目可在「游戏项目 → 编辑」中单独设置。</div>
          <div className="field-grid">
            <div className="field">
              <label className="field-label">默认源语言</label>
              <select className="select" value={draft.defaultSource} onChange={(e) => setDraft((d) => ({ ...d, defaultSource: e.target.value as SourceLang }))}>
                {(Object.keys(SOURCE_LANG_LABELS) as SourceLang[]).map((k) => (
                  <option key={k} value={k}>
                    {SOURCE_LANG_LABELS[k]}
                  </option>
                ))}
              </select>
              <div className="field-hint">自动识别会提示引擎自行判断原文语言，适合混有少量其它语言的文本。</div>
            </div>
            <div className="field">
              <label className="field-label">默认目标语言</label>
              <select className="select" value={draft.defaultTarget} onChange={(e) => setDraft((d) => ({ ...d, defaultTarget: e.target.value as TargetLang }))}>
                {(Object.keys(TARGET_LANG_LABELS) as TargetLang[]).map((k) => (
                  <option key={k} value={k}>
                    {TARGET_LANG_LABELS[k]}
                  </option>
                ))}
              </select>
              <div className="field-hint">Unity 项目的 XUnity 译文文件会命名为 yuyi_&lt;目标语言&gt;.txt。</div>
            </div>
          </div>
        </section>

        {/* ---------- 4. 高级与实时挂钩 ---------- */}
        <section className="card card-pad">
          <div className="settings-section-title">
            <span className="step-tag">04</span>
            <Server size={17} style={{ color: 'var(--amber)' }} />
            请求、实时挂钩与 Ren'Py SDK
          </div>
          <div className="settings-section-sub">控制网络请求行为、实时捕获是否自动翻译，以及 Ren'Py 补丁后的自动编译。</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="switch-row">
              <div className="switch-info">
                <b>实时挂钩自动翻译新文本</b>
                <span>开启后，游戏运行时捕获到词库 / 文本库中没有译文的文本，会立即用当前引擎翻译并写入缓存或译文文件；关闭则只收集与统计。</span>
              </div>
              <Toggle checked={draft.liveAutoTranslate} onChange={(v) => setDraft((d) => ({ ...d, liveAutoTranslate: v }))} />
            </div>
            <div className="field-grid">
              <div className="field">
                <label className="field-label">
                  单次请求超时
                  <small>5–300 秒，当前 {draft.requestTimeoutMs} 毫秒</small>
                </label>
                <input
                  className="input"
                  type="number"
                  min={5}
                  max={300}
                  value={Math.round(draft.requestTimeoutMs / 1000)}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    const sec = Number.isFinite(n) ? Math.min(300, Math.max(5, Math.round(n))) : 45;
                    setDraft((d) => ({ ...d, requestTimeoutMs: sec * 1000 }));
                  }}
                />
                <div className="field-hint">超时与 429 / 5xx 会自动按指数退避重试；鉴权失败（401 / 403）不会重试。</div>
              </div>
              <div className="field">
                <label className="field-label">
                  Ren'Py SDK 路径
                  <small>可选，安装 / 还原补丁后自动编译</small>
                </label>
                <div className="input-row">
                  <input
                    className="input input-mono"
                    value={draft.renpySdkPath ?? ''}
                    onChange={(e) => setDraft((d) => ({ ...d, renpySdkPath: e.target.value }))}
                    placeholder="例如 D:\\renpy-8.2.3-sdk"
                    spellCheck={false}
                  />
                  <button className="btn btn-ghost" onClick={() => void browseSdk()} title="选择 Ren'Py SDK 目录">
                    <FolderOpen size={15} />
                  </button>
                  {draft.renpySdkPath ? (
                    <button className="icon-btn" onClick={() => setDraft((d) => ({ ...d, renpySdkPath: '' }))} title="清空路径">
                      <X size={15} />
                    </button>
                  ) : null}
                </div>
                <div className="field-hint">填写包含 renpy.exe 的 SDK 根目录。Ren'Py 游戏含 .rpyc 时，写回补丁与安装实时桥后会自动调用 renpy.exe &lt;项目&gt; compile。</div>
              </div>
            </div>
          </div>
        </section>

        {/* ---------- 5. 数据与关于 ---------- */}
        <section className="card card-pad">
          <div className="settings-section-title">
            <span className="step-tag">05</span>
            <ShieldCheck size={17} style={{ color: 'var(--amber)' }} />
            数据与关于
          </div>
          <div className="settings-section-sub">项目索引、译文、术语、备份与设置都保存在本机数据目录；凭证字段使用系统安全存储（或本地编码回退）保护。</div>
          <div className="info-list">
            <div className="info-row">
              <div className="info-k">数据目录</div>
              <div className="info-v">
                <span className="path-text">{info?.dataDir || '—'}</span>
                <button className="btn btn-ghost btn-sm" onClick={() => void window.yuyi.openDataDir()} style={{ marginLeft: 'auto' }}>
                  <FolderOpen size={13} />
                  打开
                </button>
              </div>
            </div>
            <div className="info-row">
              <div className="info-k">示例工程</div>
              <div className="info-v">
                <span className="path-text">{info?.examplesDir || '—'}</span>
              </div>
            </div>
            <div className="info-row">
              <div className="info-k">版本</div>
              <div className="info-v">
                <span>游译 v{info?.version ?? '1.0.0'}</span>
                <span className="tag">Electron · Windows x64</span>
                <EngineBadge engine="renpy" subtle />
                <EngineBadge engine="rpgmaker-mv" subtle />
                <EngineBadge engine="unity" subtle />
              </div>
            </div>
          </div>
          <div className="helper-box" style={{ marginTop: 14 }}>
            <KeyRound size={15} />
            <span>
              凭证只保存在本机：系统安全存储可用时以 <b>enc:</b> 前缀加密保存，否则退化为 <b>b64:</b> 前缀的本地编码（仅用于避免明文显示，不等同于加密）。界面与日志不会输出完整 Key；请勿把数据目录分享给不可信的人。
            </span>
          </div>
        </section>

        <div className={cx('save-bar', dirty && 'is-dirty')}>
          <div className={cx('save-bar-info', dirty && 'is-dirty')}>
            {dirty ? (
              <>
                <Info size={15} />
                有尚未保存的更改（当前选择：{currentMeta.name}）
              </>
            ) : (
              <>
                <CheckCircle2 size={15} style={{ color: 'var(--green)' }} />
                所有更改已保存 · 当前翻译引擎：{currentMeta.name}
              </>
            )}
          </div>
          <div className="save-bar-actions">
            {dirty ? (
              <button className="btn btn-ghost" onClick={() => setDraft(settings)} disabled={saving}>
                <RotateCcw size={14} />
                放弃更改
              </button>
            ) : null}
            <button className="btn btn-primary" onClick={() => void save()} disabled={saving || !dirty}>
              {saving ? <Spinner size={14} /> : <Save size={15} />}
              保存设置
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
