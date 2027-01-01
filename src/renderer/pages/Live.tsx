import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Boxes,
  CheckCircle2,
  CircleAlert,
  Download,
  Eye,
  FolderOpen,
  Info,
  Languages,
  Play,
  Radio,
  RefreshCw,
  ShieldCheck,
  Square,
  Trash2,
  Unplug,
  Wrench,
  Zap,
} from 'lucide-react';
import type { LiveEvent, LiveMode, LiveStatus, Project, UnityBridgeInfo, UnityRuntimeStatus } from '../../shared/types';
import { TARGET_LANG_LABELS } from '../../shared/types';
import { useApp } from '../context';
import { cx, errorText, formatClock, relativeTime, snippet } from '../lib';
import { EmptyState, PageHeader } from '../components/shell';
import { ConfirmDialog, EngineBadge, EngineIcon, Spinner, Toggle } from '../components/ui';

const MODE_TITLES: Record<LiveMode, string> = {
  rpgmaker: 'RPG Maker MV / MZ · 运行时文本钩子',
  renpy: "Ren'Py · 文本过滤器桥接",
  unity: 'Unity · XUnity.AutoTranslator 译文桥',
};

function modeOf(project: Project): LiveMode | null {
  switch (project.engine) {
    case 'renpy':
      return 'renpy';
    case 'rpgmaker-mv':
    case 'rpgmaker-mz':
      return 'rpgmaker';
    case 'unity':
      return 'unity';
    default:
      return null;
  }
}

function describeState(state: LiveStatus['state'] | undefined, detail?: string): string {
  if (detail) return detail;
  switch (state) {
    case 'running':
      return '正在监听游戏运行时文本。';
    case 'starting':
      return '正在准备实时挂钩…';
    case 'stopped':
      return '挂钩已停止，游戏进程保持运行。';
    case 'error':
      return '启动失败，请查看下方事件或重试。';
    default:
      return '尚未启动。准备就绪后点击左侧按钮开始。';
  }
}

function FeedIcon({ type }: { type: LiveEvent['type'] }) {
  switch (type) {
    case 'translated':
      return <Languages size={15} />;
    case 'captured':
      return <Eye size={15} />;
    case 'ready':
      return <CheckCircle2 size={15} />;
    case 'error':
      return <CircleAlert size={15} />;
    default:
      return <Info size={15} />;
  }
}

const FEED_LABEL: Record<LiveEvent['type'], string> = {
  system: '系统',
  captured: '捕获原文',
  translated: '已翻译',
  error: '错误',
  ready: '就绪',
};

export default function LivePage() {
  const app = useApp();
  const { project, settings, liveStatus } = app;
  const pid = project?.id ?? null;

  const [exeInput, setExeInput] = useState('');
  const [portInput, setPortInput] = useState(() => {
    try {
      return window.localStorage.getItem('yuyi.live.port') || '9222';
    } catch {
      return '9222';
    }
  });
  const [attachOnly, setAttachOnly] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [renpyMsg, setRenpyMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [runtime, setRuntime] = useState<UnityRuntimeStatus | null>(null);
  const [bridgeInfo, setBridgeInfo] = useState<UnityBridgeInfo | null>(null);
  const [confirmUninstallRuntime, setConfirmUninstallRuntime] = useState(false);

  const pidRef = useRef<string | null>(pid);
  pidRef.current = pid;

  const loadRuntime = async (projectId: string, engine: string) => {
    if (engine !== 'unity') {
      setRuntime(null);
      setBridgeInfo(null);
      return;
    }
    try {
      const [rt, br] = await Promise.all([window.yuyi.liveUnityRuntime(projectId), window.yuyi.liveUnityBridgeInfo()]);
      if (pidRef.current === projectId) {
        setRuntime(rt);
        setBridgeInfo(br);
      }
    } catch {
      // 检测失败不阻塞页面，仍可手动选择译文目录
    }
  };

  // 项目切换时同步表单
  useEffect(() => {
    setExeInput(project?.exePath ?? '');
    setAttachOnly(false);
    setActionError(null);
    setRenpyMsg(null);
    setRuntime(null);
    setBridgeInfo(null);
    setConfirmUninstallRuntime(false);
    if (pid && project?.engine === 'unity') void loadRuntime(pid, project.engine);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid, project?.exePath, project?.engine]);

  useEffect(() => {
    if (pid) void app.refreshLive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid]);

  const status = liveStatus && liveStatus.projectId === pid ? liveStatus : null;
  const mode = project ? modeOf(project) : null;
  const running = status?.state === 'running' || status?.state === 'starting';

  const events = useMemo(() => {
    const list = status?.events ?? [];
    return [...list].reverse();
  }, [status?.events]);

  if (!project || !pid) {
    return (
      <div className="page">
        <PageHeader eyebrow="实时挂钩" title="实时挂钩" subtitle="在游戏运行时核对译文、收集漏翻文本；只读捕获，不改写游戏内存。" />
        <div className="card">
          <EmptyState
            icon={<Radio size={24} />}
            title="尚未选择项目"
            desc="请先创建或选择一个 Ren'Py、RPG Maker MV / MZ 或 Unity 项目，再开启实时挂钩。"
            actions={
              <button className="btn btn-primary" onClick={() => app.goto('projects')}>
                前往游戏项目
              </button>
            }
          />
        </div>
      </div>
    );
  }

  const refresh = async () => {
    await app.refreshLive();
    if (pid && project?.engine === 'unity') await loadRuntime(pid, project.engine);
  };

  const guard = async (key: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    setActionError(null);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  };

  const doStart = async (m: LiveMode, extra?: { port?: number; exePath?: string; attachOnly?: boolean }) => {
    await guard('start', async () => {
      try {
        const res = await window.yuyi.liveStart({ projectId: pid, mode: m, ...extra });
        app.setLiveStatus(res);
        app.notify('success', '实时挂钩已启动', res.detail || undefined);
      } catch (err) {
        const msg = errorText(err);
        setActionError(msg);
        app.notify('error', '启动实时挂钩失败', msg);
        await refresh();
      }
    });
  };

  const doStop = async () => {
    await guard('stop', async () => {
      try {
        const res = await window.yuyi.liveStop(pid);
        app.setLiveStatus(res);
        app.notify('info', '已停止实时挂钩', '游戏进程保持运行，可继续正常游玩。');
      } catch (err) {
        const msg = errorText(err);
        setActionError(msg);
        app.notify('error', '停止实时挂钩失败', msg);
      }
    });
  };

  const doStartRpg = () => {
    const portNum = Number(portInput);
    if (!Number.isInteger(portNum) || portNum < 1024 || portNum > 65535) {
      setActionError('调试端口需为 1024–65535 之间的整数，例如 9222。');
      return;
    }
    try {
      window.localStorage.setItem('yuyi.live.port', String(portNum));
    } catch {
      // ignore
    }
    void doStart('rpgmaker', { port: portNum, exePath: exeInput.trim() || undefined, attachOnly });
  };

  const browseRpgExe = async () => {
    try {
      const p = await window.yuyi.selectFile('选择 RPG Maker 游戏可执行文件（.exe）', ['exe']);
      if (p) {
        setExeInput(p);
        // 同时记入项目，方便下次启动与项目卡片展示
        try {
          await window.yuyi.updateProject(pid, { exePath: p });
          await app.reload();
        } catch {
          // 记录失败不影响本次启动
        }
      }
    } catch (err) {
      app.notify('error', '选择可执行文件失败', errorText(err));
    }
  };

  const doInstallRenpy = async () => {
    await guard('install', async () => {
      try {
        const res = await window.yuyi.liveInstallRenpy(pid);
        setRenpyMsg({ ok: res.ok, message: res.message });
        app.notify(res.ok ? 'success' : 'warn', res.ok ? '实时桥已安装' : '实时桥安装未完成', res.message);
        await refresh();
      } catch (err) {
        const msg = errorText(err);
        setActionError(msg);
        app.notify('error', '安装 Ren\u2019Py 实时桥失败', msg);
      }
    });
  };

  const doUninstallRenpy = async () => {
    await guard('uninstall', async () => {
      try {
        const res = await window.yuyi.liveUninstallRenpy(pid);
        setRenpyMsg({ ok: res.ok, message: res.message });
        app.notify('info', res.installed ? '已卸载实时桥' : '已卸载实时桥并清除缓存', res.message);
        await refresh();
      } catch (err) {
        const msg = errorText(err);
        setActionError(msg);
        app.notify('error', '卸载 Ren\u2019Py 实时桥失败', msg);
      }
    });
  };

  const doChooseUnityDir = async () => {
    await guard('choose', async () => {
      try {
        const res = await window.yuyi.liveChooseUnityDir(pid);
        if (res.canceled) return;
        if (res.status) app.setLiveStatus(res.status);
        await app.reload();
        app.notify('success', '已设置 Unity 译文目录', res.status?.unityDir);
      } catch (err) {
        const msg = errorText(err);
        setActionError(msg);
        app.notify('error', '设置译文目录失败', msg);
      }
    });
  };

  const doInstallUnityRuntime = async () => {
    await guard('runtime-install', async () => {
      try {
        const res = await window.yuyi.liveUnityInstallRuntime(pid);
        setRuntime(res);
        app.notify('success', '运行时组件已安装', `${res.loaderVersion ?? res.requiredLoader} + ${res.xunityVersion ?? res.requiredXunity}`);
        await refresh();
      } catch (err) {
        const msg = errorText(err);
        setActionError(msg);
        app.notify('error', '安装运行时组件失败', msg);
        await refresh();
      }
    });
  };

  const doUninstallUnityRuntime = async () => {
    setConfirmUninstallRuntime(false);
    await guard('runtime-uninstall', async () => {
      try {
        const res = await window.yuyi.liveUnityUninstallRuntime(pid);
        setRuntime(res);
        app.notify('info', '已卸载运行时组件', '加载器、XUnity.AutoTranslator 及游译写入的配置已从游戏目录移除。');
        await refresh();
      } catch (err) {
        const msg = errorText(err);
        setActionError(msg);
        app.notify('error', '卸载运行时组件失败', msg);
      }
    });
  };

  const heroClass = status?.state === 'running' ? 'is-running' : status?.state === 'starting' ? 'is-starting' : status?.state === 'error' ? 'is-error' : '';
  const stateTitle = !mode
    ? '当前引擎不支持实时挂钩'
    : status?.state === 'running'
      ? `${MODE_TITLES[mode].split(' · ')[0]} 实时挂钩运行中`
      : status?.state === 'starting'
        ? '正在启动实时挂钩…'
        : status?.state === 'error'
          ? '实时挂钩出错'
          : status?.state === 'stopped'
            ? '实时挂钩已停止'
            : '实时挂钩尚未启动';

  const steps: Array<{ title: string; desc: React.ReactNode }> =
    mode === 'rpgmaker'
      ? [
          {
            title: '启动或附加游戏',
            desc: '以 Chromium 远程调试端口（--remote-debugging-port）启动游戏，或附加到已开启该端口的实例；不会改动游戏文件或可执行程序。',
          },
          {
            title: '注入文本钩子',
            desc: '通过调试协议注入只读脚本，拦截对话框与选项的绘制函数；命中译文缓存时，直接把文本替换为中文再显示。',
          },
          {
            title: '漏翻收集与缓存',
            desc: '未命中缓存时先显示原文并送入翻译引擎，译文写入会话缓存，同一句再次出现时立即以中文显示。',
          },
        ]
      : mode === 'renpy'
        ? [
            {
              title: '安装 Ren\u2019Py 实时桥',
              desc: '在 game/ 目录写入 yuyi_live_bridge.rpy，通过 config.say_menu_text_filter 捕获文本并返回译文；会保留你已有的文本过滤器。',
            },
            {
              title: '启动游戏并开始监听',
              desc: '桥接脚本把游戏运行时捕获的对话追加到 game/yuyi_live/captured.jsonl；游译每 0.5 秒增量读取并去重。',
            },
            {
              title: '写入译文缓存',
              desc: '翻译结果写入 game/yuyi_live/cache.json，同一句文本下一次显示时直接呈现中文（首次捕获的这一句保持原文）。',
            },
          ]
        : [
            {
              title: '一键安装运行时组件',
              desc: '点击下方“一键安装运行时组件”，游译会自动准备加载器（IL2CPP 游戏为 MelonLoader，Mono 游戏为 BepInEx）与 XUnity.AutoTranslator（IL2CPP 使用支持 Il2CppTMPro 的兼容版，可捕获 TextMeshPro 文本），并附带 TMP 中文字体回退资源（游戏字体缺中文字形时不再显示为方块），连同 IL2CPP 代码生成所需的依赖一起预置到游戏目录，并把 XUnity 的翻译端点指向本机翻译桥——无需手动下载或改配置。',
            },
            {
              title: '开始监听并启动游戏',
              desc: '保持游译运行，先点“开始监听”再启动游戏。XUnity 捕获到的每条文本会实时发回本机翻译桥，用当前引擎与术语表翻译后写入 yuyi_<目标语言>.txt；IL2CPP 游戏首次启动会生成互操作程序集，通常需要等待 30–90 秒。',
            },
            {
              title: '实时翻译与缓存',
              desc: '译文即时显示在游戏里，同时缓存到 yuyi 译文文件与会话缓存；同一句文本之后直接命中缓存，漏翻文本会进入实时事件流与文本库。',
            },
          ];

  return (
    <div className="page">
      <PageHeader
        eyebrow="实时挂钩"
        title="实时挂钩"
        subtitle="在游戏运行时核对译文、收集漏翻文本。所有方式都只读取并旁路捕获文本，不会向游戏进程写入内存或修改可执行文件。"
        actions={
          <>
            <button className="btn btn-ghost" onClick={() => void refresh()} disabled={busy === 'refresh'}>
              <RefreshCw size={15} />
              刷新状态
            </button>
            {running ? (
              <button className="btn btn-danger-ghost" onClick={() => void doStop()} disabled={!!busy}>
                {busy === 'stop' ? <Spinner size={14} /> : <Square size={14} />}
                停止挂钩
              </button>
            ) : null}
          </>
        }
      />

      {!mode ? (
        <>
          <div className="live-hero">
            <div className="live-hero-top">
              <div className="live-state">
                <div className="live-state-orb">
                  <Unplug size={22} />
                </div>
                <div>
                  <div className="live-state-title">当前引擎不支持实时挂钩</div>
                  <div className="live-state-detail">
                    项目使用 {project.engineDetail}，实时挂钩目前仅支持 Ren'Py、RPG Maker MV / MZ 与 Unity（XUnity.AutoTranslator）。你仍然可以使用离线流程：提取文本 → 翻译 → 审校 → 写回补丁。
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div className="card">
            <EmptyState
              icon={<ShieldCheck size={24} />}
              title="离线流程同样完整"
              desc="对于旧版 RPG Maker 或未识别的引擎，游译仍提供文本库审校、术语库、多引擎翻译与带备份的补丁写回。"
              actions={
                <>
                  <button className="btn btn-primary" onClick={() => app.goto('translate')}>
                    <Languages size={15} />
                    前往翻译工作台
                  </button>
                  <button className="btn btn-ghost" onClick={() => app.goto('library')}>
                    打开文本库
                  </button>
                </>
              }
            />
          </div>
        </>
      ) : (
        <>
          <div className={cx('live-hero', heroClass)}>
            <div className="live-hero-top">
              <div className="live-state">
                <div className="live-state-orb">
                  {running ? <Radio size={22} /> : status?.state === 'error' ? <CircleAlert size={22} /> : <Activity size={22} />}
                </div>
                <div>
                  <div className="live-state-title">
                    {stateTitle}
                    {running ? <span className="status-badge status-reviewed">运行中</span> : null}
                    {status?.state === 'error' ? <span className="status-badge status-ignored" style={{ color: '#ff9aa4', background: 'var(--red-soft)', borderColor: 'rgba(255,107,122,.3)' }}>出错</span> : null}
                  </div>
                  <div className="live-state-detail">
                    {MODE_TITLES[mode]} · {describeState(status?.state, status?.detail)}
                  </div>
                </div>
              </div>
              <EngineBadge engine={project.engine} />
            </div>
            <div className="live-counters">
              <div className="live-counter live-counter-teal">
                <b>{status?.captured ?? 0}</b>
                <span>捕获文本</span>
              </div>
              <div className="live-counter live-counter-amber">
                <b>{status?.translated ?? 0}</b>
                <span>已翻译并写入</span>
              </div>
              <div className="live-counter live-counter-red">
                <b>{status?.failed ?? 0}</b>
                <span>未命中 / 失败</span>
              </div>
              <div className="live-counter">
                <b>{status?.events.length ?? 0}</b>
                <span>事件记录</span>
              </div>
              {status?.port ? (
                <div className="live-counter">
                  <b style={{ fontFamily: 'var(--mono)', fontSize: 18 }}>{status.port}</b>
                  <span>调试端口</span>
                </div>
              ) : null}
              {status?.unityFile ? (
                <div className="live-counter" style={{ minWidth: 0 }}>
                  <b style={{ fontFamily: 'var(--mono)', fontSize: 13, wordBreak: 'break-all' }}>{status.unityFile.split(/[\\/]/).slice(-1)[0]}</b>
                  <span>译文写入文件</span>
                </div>
              ) : null}
            </div>
          </div>

          {actionError ? (
            <div className="helper-box helper-box-danger" style={{ marginBottom: 16 }}>
              <CircleAlert size={16} />
              <span style={{ flex: 1, userSelect: 'text' }}>{actionError}</span>
              <button className="link-btn" onClick={() => setActionError(null)}>
                关闭
              </button>
            </div>
          ) : null}

          <div className="live-grid">
            {/* 左：控制与说明 */}
            <div className="stack">
              <div className="card card-pad">
                <div className="card-head">
                  <div className="card-head-left">
                    <div className="card-icon card-icon-teal">
                      <Wrench size={16} />
                    </div>
                    <div>
                      <div className="card-title">启动与配置</div>
                      <div className="card-desc">{MODE_TITLES[mode]}</div>
                    </div>
                  </div>
                  <span className={cx('job-status', running ? 'is-running' : status?.state === 'error' ? 'is-error' : '')}>
                    {running ? <span className="dot dot-pulse" /> : null}
                    {status?.state === 'running' ? '运行中' : status?.state === 'starting' ? '启动中' : status?.state === 'error' ? '出错' : status?.state === 'stopped' ? '已停止' : '空闲'}
                  </span>
                </div>

                {mode === 'rpgmaker' ? (
                  <div className="live-form">
                    <div className="field">
                      <label className="field-label">
                        游戏可执行文件
                        <small>留空时自动在项目目录与 data 上级查找 .exe</small>
                      </label>
                      <div className="input-row">
                        <input
                          className="input input-mono"
                          value={exeInput}
                          onChange={(e) => setExeInput(e.target.value)}
                          placeholder="例如 D:\\Games\\MyGame\\Game.exe"
                          disabled={running}
                        />
                        <button className="btn btn-ghost" onClick={() => void browseRpgExe()} disabled={running || !!busy} title="选择 .exe 并记入项目">
                          <FolderOpen size={15} />
                          选择
                        </button>
                      </div>
                    </div>
                    <div className="field-grid">
                      <div className="field">
                        <label className="field-label">
                          远程调试端口
                          <small>默认 9222</small>
                        </label>
                        <input
                          className="input input-mono"
                          value={portInput}
                          onChange={(e) => setPortInput(e.target.value.replace(/[^\d]/g, '').slice(0, 5))}
                          placeholder="9222"
                          disabled={running}
                        />
                      </div>
                      <div className="field">
                        <label className="field-label">启动方式</label>
                        <div className="switch-row" style={{ padding: '5px 10px' }}>
                          <div className="switch-info">
                            <b style={{ fontSize: 12.5 }}>仅附加到已运行的游戏</b>
                            <span>不自动启动进程，仅连接已开放调试端口的实例</span>
                          </div>
                          <Toggle checked={attachOnly} onChange={setAttachOnly} disabled={running} />
                        </div>
                      </div>
                    </div>
                    <div className="helper-box">
                      <Info size={15} />
                      <span>
                        {attachOnly
                          ? `将直接连接 127.0.0.1:${portInput || '9222'} 上已开启调试端口的游戏页面，不会启动新进程。`
                          : `游译会以 --remote-debugging-port=${portInput || '9222'} --remote-allow-origins=* 启动游戏并自动附加；若该端口已有可调试页面，则直接附加。`}
                      </span>
                    </div>
                    <div className="job-actions" style={{ marginTop: 0 }}>
                      {running ? (
                        <button className="btn btn-danger-ghost" onClick={() => void doStop()} disabled={!!busy}>
                          {busy === 'stop' ? <Spinner size={14} /> : <Square size={14} />}
                          停止挂钩
                        </button>
                      ) : (
                        <>
                          <button className="btn btn-primary" onClick={doStartRpg} disabled={!!busy}>
                            {busy === 'start' ? <Spinner size={15} /> : <Play size={15} />}
                            {attachOnly ? '附加到游戏' : '启动游戏并挂钩'}
                          </button>
                          <button className="btn btn-ghost" onClick={() => void refresh()} disabled={!!busy}>
                            <RefreshCw size={14} />
                            检测端口状态
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ) : null}

                {mode === 'renpy' ? (
                  <div className="live-form">
                    <div className="switch-row">
                      <div className="switch-info">
                        <b>
                          实时桥状态：
                          {status?.renpyInstalled ? <span style={{ color: 'var(--green)' }}>已安装</span> : <span style={{ color: 'var(--amber-strong)' }}>未安装</span>}
                        </b>
                        <span className="path-text" style={{ marginTop: 3, display: 'block' }}>
                          {project.path}\game\yuyi_live_bridge.rpy
                        </span>
                      </div>
                      {status?.renpyInstalled ? (
                        <span className="status-badge status-reviewed">已就绪</span>
                      ) : (
                        <span className="status-badge status-untranslated">待安装</span>
                      )}
                    </div>
                    {renpyMsg ? (
                      <div className={cx('helper-box', renpyMsg.ok ? 'helper-box-success' : 'helper-box-warn')}>
                        {renpyMsg.ok ? <CheckCircle2 size={15} /> : <CircleAlert size={15} />}
                        <span style={{ userSelect: 'text' }}>{renpyMsg.message}</span>
                      </div>
                    ) : null}
                    {!settings.renpySdkPath ? (
                      <div className="helper-box helper-box-warn">
                        <CircleAlert size={15} />
                        <span>
                          尚未配置 Ren'Py SDK 路径。若游戏目录里只有 .rpyc 而没有可识别的 .rpy，安装桥后需要重新编译才会生效；可在
                          <button className="link-btn" style={{ margin: '0 3px' }} onClick={() => app.goto('settings')}>
                            设置
                          </button>
                          中填写 SDK 路径，之后安装 / 还原会自动编译。
                        </span>
                      </div>
                    ) : (
                      <div className="helper-box">
                        <Info size={15} />
                        <span>已配置 Ren'Py SDK：安装实时桥时会自动调用 renpy.exe 编译脚本。</span>
                      </div>
                    )}
                    <div className="job-actions" style={{ marginTop: 0 }}>
                      {running ? (
                        <button className="btn btn-danger-ghost" onClick={() => void doStop()} disabled={!!busy}>
                          {busy === 'stop' ? <Spinner size={14} /> : <Square size={14} />}
                          停止监听
                        </button>
                      ) : (
                        <button className="btn btn-primary" onClick={() => void doStart('renpy')} disabled={!!busy || !status?.renpyInstalled} title={status?.renpyInstalled ? '开始监听 captured.jsonl 并翻译新捕获的文本' : '请先安装实时桥'}>
                          {busy === 'start' ? <Spinner size={15} /> : <Play size={15} />}
                          开始监听
                        </button>
                      )}
                      {!status?.renpyInstalled ? (
                        <button className="btn btn-teal" onClick={() => void doInstallRenpy()} disabled={!!busy}>
                          {busy === 'install' ? <Spinner size={14} /> : <Wrench size={15} />}
                          安装实时桥
                        </button>
                      ) : (
                        <button className="btn btn-ghost" onClick={() => void doUninstallRenpy()} disabled={!!busy}>
                          {busy === 'uninstall' ? <Spinner size={14} /> : <Trash2 size={15} />}
                          卸载实时桥
                        </button>
                      )}
                      <button className="btn btn-ghost" onClick={() => void refresh()} disabled={!!busy}>
                        <RefreshCw size={14} />
                        刷新状态
                      </button>
                    </div>
                    {running ? (
                      <div className="field-hint">监听中：请启动（或重启）游戏并进入对话，新捕获的文本会自动送到这里翻译并写入缓存。</div>
                    ) : null}
                  </div>
                ) : null}

                {mode === 'unity' ? (
                  <div className="live-form">
                    <div className="unity-runtime-box">
                      <div className="unity-runtime-head">
                        <div className="unity-runtime-icon">
                          <Boxes size={17} />
                        </div>
                        <div className="unity-runtime-title">
                          <b>
                            运行时组件（{runtime?.provider === 'bepinex' ? 'BepInEx' : 'MelonLoader'} + XUnity.AutoTranslator）
                          </b>
                          <span>
                            {runtime
                              ? runtime.ready
                                ? `${runtime.installedByYuyi ? '已由游译安装并就绪' : '已就绪'} · ${runtime.backend === 'unknown' ? 'Unity' : runtime.backend}${runtime.arch !== 'unknown' ? ` · ${runtime.arch}` : ''}`
                                : runtime.xunityInstalled && runtime.xunityTmpCompat === false
                                  ? `XUnity 需更新为兼容版 · 识别为 ${runtime.backend === 'unknown' ? '未知后端' : runtime.backend}${runtime.arch !== 'unknown' ? ` · ${runtime.arch}` : ''}`
                                  : `未安装 · 识别为 ${runtime.backend === 'unknown' ? '未知后端' : runtime.backend}${runtime.arch !== 'unknown' ? ` · ${runtime.arch}` : ''}`
                              : '正在检测运行时状态…'}
                          </span>
                        </div>
                        <div className="unity-runtime-actions">
                          {runtime && !runtime.ready ? (
                            <button
                              className="btn btn-primary btn-sm"
                              onClick={() => void doInstallUnityRuntime()}
                              disabled={!!busy}
                              title={`自动下载并部署 ${runtime.provider === 'bepinex' ? 'BepInEx' : 'MelonLoader'} 与 XUnity.AutoTranslator`}
                            >
                              {busy === 'runtime-install' ? <Spinner size={13} /> : <Download size={14} />}
                              {busy === 'runtime-install' ? '正在下载并安装…' : '一键安装运行时组件'}
                            </button>
                          ) : null}
                          {runtime && runtime.ready && runtime.installedByYuyi ? (
                            <button
                              className="btn btn-danger-ghost btn-sm"
                              onClick={() => setConfirmUninstallRuntime(true)}
                              disabled={!!busy || running}
                              title={running ? '请先停止监听再卸载' : '移除游译安装的运行时组件'}
                            >
                              {busy === 'runtime-uninstall' ? <Spinner size={13} /> : <Trash2 size={14} />}
                              卸载组件
                            </button>
                          ) : null}
                        </div>
                      </div>
                      {runtime ? (
                        <div className="unity-runtime-meta">
                          <div>
                            <span>脚本后端</span>
                            <b>
                              {runtime.backend === 'unknown' ? '未识别' : runtime.backend}
                              {runtime.arch !== 'unknown' ? ` · ${runtime.arch}` : ''}
                            </b>
                          </div>
                          <div>
                            <span>{runtime.provider === 'bepinex' ? 'BepInEx' : 'MelonLoader'}</span>
                            <b className={runtime.loaderInstalled ? 'is-ok' : 'is-missing'} title={runtime.loaderVersion}>
                              {runtime.loaderInstalled ? '已安装' : '未安装'}
                            </b>
                          </div>
                          <div>
                            <span>XUnity.AutoTranslator</span>
                            <b
                              className={runtime.xunityInstalled && runtime.xunityTmpCompat !== false ? 'is-ok' : 'is-missing'}
                              title={runtime.warning ?? runtime.xunityVersion}
                            >
                              {runtime.xunityInstalled ? (runtime.xunityTmpCompat === false ? '需更新' : '已安装') : '未安装'}
                            </b>
                          </div>
                          <div>
                            <span>本地翻译桥</span>
                            <b className={bridgeInfo?.running ? 'is-ok' : 'is-missing'}>
                              {bridgeInfo?.running
                                ? `运行中 · ${bridgeInfo.baseUrl.replace(/^https?:\/\//, '')}`
                                : '未运行'}
                            </b>
                          </div>
                        </div>
                      ) : null}
                      {runtime && !runtime.ready ? (
                        <div className="helper-box" style={{ marginTop: 10 }}>
                          <Info size={15} />
                          <span>
                            点击“一键安装”后，游译会部署 <b>{runtime.requiredLoader}</b> 与{' '}
                            <b>{runtime.requiredXunity}</b>
                            {runtime.backend === 'IL2CPP'
                              ? '（兼容版 XUnity 与 TMP 中文字体随应用附带，可捕获 TextMeshPro 对话与菜单并避免中文显示为方块；首次还需联网下载 Cpp2IL、Unity 依赖程序集与 .NET 运行时，约 75 MB，之后使用本地缓存）'
                              : '（约 2 MB，之后使用本地缓存）'}
                            ，部署到游戏目录并写入服务配置：
                            游戏运行时 XUnity 捕获到的文本会实时发回本机翻译桥，用当前引擎（
                            <b>{engineName(settings.engine)}</b>）与术语表翻译，结果写入{' '}
                            <b style={{ fontFamily: 'var(--mono)', fontSize: 11.5 }}>yuyi_{project.languageTo}.txt</b>。
                            {runtime.backend === 'IL2CPP'
                              ? ' IL2CPP 游戏首次启动会生成互操作程序集（约 30–90 秒），之后的启动会直接复用生成结果。'
                              : ''}
                            {runtime.backend === 'unknown'
                              ? ' 未能判断脚本后端（未找到 GameAssembly.dll 或 Mono 托管程序集），自动安装可能不适用。'
                              : ''}
                          </span>
                        </div>
                      ) : null}
                      {runtime && runtime.ready ? (
                        <div className="helper-box" style={{ marginTop: 10 }}>
                          <Info size={15} />
                          <span>
                            组件已就绪{bridgeInfo?.running ? `，翻译桥地址 ${bridgeInfo.baseUrl}/translate` : ''}。请保持游译运行，
                            点击下方“开始监听”后再启动游戏；首次启动（尤其是 IL2CPP 游戏）会生成互操作程序集，通常等待 30–90 秒。
                            当前翻译引擎：<b>{engineName(settings.engine)}</b>
                            {settings.engine === 'demo' ? '（演示引擎仅内置示例词库，真实游戏请先在“设置”中配置可用引擎）' : ''}。
                          </span>
                        </div>
                      ) : null}
                      {runtime && runtime.warning ? (
                        <div className="helper-box helper-box-warn" style={{ marginTop: 10 }}>
                          <CircleAlert size={15} />
                          <span>{runtime.warning}</span>
                        </div>
                      ) : null}
                    </div>
                    <div className="switch-row">
                      <div className="switch-info">
                        <b>
                          XUnity 译文目录：
                          {status?.unityDetected ? <span style={{ color: 'var(--green)' }}>已发现</span> : <span style={{ color: 'var(--amber-strong)' }}>未检测到</span>}
                        </b>
                        <span className="path-text" style={{ marginTop: 3, display: 'block', wordBreak: 'break-all' }}>
                          {status?.unityDir || '尚未检测到 XUnity 译文目录（AutoTranslator/Translation/<语言>/Text 或 BepInEx/Translation/<语言>/Text）'}
                        </span>
                      </div>
                      <button className="btn btn-ghost btn-sm" onClick={() => void doChooseUnityDir()} disabled={!!busy || running}>
                        {busy === 'choose' ? <Spinner size={13} /> : <FolderOpen size={14} />}
                        选择译文目录
                      </button>
                    </div>
                    {!status?.unityDetected ? (
                      <div className="helper-box helper-box-warn">
                        <CircleAlert size={15} />
                        <span>
                          未检测到 XUnity.AutoTranslator 的译文目录。点击上方“一键安装运行时组件”即可自动完成；或手动安装后选择
                          <b style={{ fontFamily: 'var(--mono)', fontSize: 11.5 }}> AutoTranslator\Translation\&lt;语言&gt;\Text </b>
                          （MelonLoader 版）或
                          <b style={{ fontFamily: 'var(--mono)', fontSize: 11.5 }}> BepInEx\Translation\&lt;语言&gt;\Text </b>
                          （BepInEx 版）目录。
                          <button
                            className="link-btn"
                            style={{ marginLeft: 4 }}
                            onClick={() => void window.yuyi.openExternal('https://github.com/bbepis/XUnity.AutoTranslator').catch(() => app.notify('error', '无法打开链接'))}
                          >
                            了解 XUnity.AutoTranslator
                          </button>
                        </span>
                      </div>
                    ) : (
                      <div className="helper-box">
                        <Info size={15} />
                        <span>
                          监听开始后新写入 <b style={{ fontFamily: 'var(--mono)', fontSize: 11.5 }}>_AutoGeneratedTranslations.txt</b> 的文本；译文写入{' '}
                          <b style={{ fontFamily: 'var(--mono)', fontSize: 11.5 }}>{status?.unityFile?.split(/[\\/]/).slice(-1)[0] || `yuyi_${project.languageTo}.txt`}</b>
                          （目标语言 {TARGET_LANG_LABELS[project.languageTo]}）。写入后需在游戏中重载译文或重启游戏才会生效。
                        </span>
                      </div>
                    )}
                    <div className="job-actions" style={{ marginTop: 0 }}>
                      {running ? (
                        <button className="btn btn-danger-ghost" onClick={() => void doStop()} disabled={!!busy}>
                          {busy === 'stop' ? <Spinner size={14} /> : <Square size={14} />}
                          停止监听
                        </button>
                      ) : (
                        <button
                          className="btn btn-primary"
                          onClick={() => void doStart('unity')}
                          disabled={!!busy || !status?.unityDetected}
                          title={status?.unityDetected ? '开始监听新的 XUnity 捕获行' : '请先安装 XUnity 或手动选择译文目录'}
                        >
                          {busy === 'start' ? <Spinner size={15} /> : <Play size={15} />}
                          开始监听
                        </button>
                      )}
                      <button className="btn btn-ghost" onClick={() => void refresh()} disabled={!!busy}>
                        <RefreshCw size={14} />
                        重新检测目录
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="card card-pad">
                <div className="card-head">
                  <div className="card-head-left">
                    <div className="card-icon card-icon-blue">
                      <Zap size={16} />
                    </div>
                    <div>
                      <div className="card-title">工作方式</div>
                      <div className="card-desc">翻译复用当前引擎与术语表；实时翻译失败时不会影响游戏继续运行。</div>
                    </div>
                  </div>
                </div>
                <div className="info-steps">
                  {steps.map((s, i) => (
                    <div key={i} className="info-step">
                      <span className="info-step-num">{i + 1}</span>
                      <div className="info-step-body">
                        <b>{s.title}</b>
                        <span>{s.desc}</span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="divider" />
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', fontSize: 12.5, color: 'var(--text-3)' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <ShieldCheck size={14} style={{ color: 'var(--teal)' }} />
                    只读捕获，不注入恶意代码、不改写内存
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    当前翻译引擎：
                    <b style={{ color: 'var(--text-2)' }}>{engineName(settings.engine)}</b>
                    <button className="link-btn" onClick={() => app.goto('settings')}>
                      切换
                    </button>
                  </span>
                </div>
              </div>
            </div>

            {/* 右：实时捕获流 */}
            <div className="card card-pad">
              <div className="card-head">
                <div className="card-head-left">
                  <div className="card-icon card-icon-rose">
                    <Radio size={16} />
                  </div>
                  <div>
                    <div className="card-title">实时捕获流</div>
                    <div className="card-desc">最新事件显示在最上方；捕获文本、译文与系统提示都会实时出现在这里（最多保留 300 条）。</div>
                  </div>
                </div>
                {running ? (
                  <span className="job-status is-running">
                    <span className="dot dot-pulse" />
                    实时
                  </span>
                ) : (
                  <span className="card-hint">最近事件 {status?.events.length ? relativeTime(status.events[status.events.length - 1].ts) : '—'}</span>
                )}
              </div>

              {events.length === 0 ? (
                <EmptyState
                  icon={<Radio size={24} />}
                  title="还没有捕获到文本"
                  desc={
                    mode === 'rpgmaker'
                      ? '点击「启动游戏并挂钩」后进入游戏对话，捕获的原文与译文会实时显示在这里。'
                      : mode === 'renpy'
                        ? status?.renpyInstalled
                          ? '点击「开始监听」并启动游戏，进入对话后捕获的文本会显示在这里。'
                          : '请先安装 Ren\u2019Py 实时桥并开始监听，再启动游戏。'
                        : '请配置 XUnity 译文目录并开始监听，然后在游戏中触发对话或界面文本。'
                  }
                />
              ) : (
                <div className="live-feed">
                  {events.map((ev) => (
                    <div key={ev.id} className={cx('feed-item', `feed-${ev.type}`)}>
                      <div className="feed-icon">
                        <FeedIcon type={ev.type} />
                      </div>
                      <div className="feed-body">
                        <div className="feed-meta">
                          <span className="feed-type">{FEED_LABEL[ev.type]}</span>
                          {ev.speaker ? <span className="entry-speaker">{ev.speaker}</span> : null}
                          {ev.engine ? <span style={{ fontFamily: 'var(--mono)', fontSize: 11 }}>{ev.engine}</span> : null}
                          <span className="feed-time">{formatClock(ev.ts)}</span>
                        </div>
                        {ev.source ? <div className="feed-source">{ev.source}</div> : null}
                        {ev.translation ? (
                          <div className="feed-trans">
                            <Languages size={13} />
                            <span>{ev.translation}</span>
                          </div>
                        ) : null}
                        {ev.choices && ev.choices.length > 0 ? (
                          <>
                            <div className="feed-choices-title">选项</div>
                            <div className="feed-choices">
                              {ev.choices.map((c, i) => (
                                <span key={i} className="feed-choice">
                                  {c}
                                </span>
                              ))}
                            </div>
                          </>
                        ) : null}
                        {ev.message && (ev.type === 'system' || ev.type === 'error' || ev.type === 'ready') ? (
                          <div className="feed-trans" style={{ color: ev.type === 'error' ? '#ff9aa4' : 'var(--text-3)' }}>
                            <Info size={13} />
                            <span style={{ color: 'inherit' }}>{ev.message}</span>
                          </div>
                        ) : null}
                        {ev.message && (ev.type === 'captured' || ev.type === 'translated') && ev.message !== '捕获文本' ? (
                          <div className="feed-trans" style={{ color: 'var(--text-3)', fontSize: 12 }}>
                            <Info size={12} />
                            <span style={{ color: 'inherit' }}>{ev.message}</span>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirmUninstallRuntime}
        title="卸载 Unity 运行时组件？"
        message={
          <>
            将移除游译安装的加载器（IL2CPP 游戏为 MelonLoader，Mono 游戏为 BepInEx）与 XUnity.AutoTranslator（包括运行时生成的缓存、日志与已缓存的译文）；若加载器原本由你手动安装，则只移除游译加入的 XUnity 文件并恢复原配置。游戏本体文件不受影响，之后仍可重新“一键安装”。
          </>
        }
        confirmLabel="卸载组件"
        tone="danger"
        busy={busy === 'runtime-uninstall'}
        onConfirm={() => void doUninstallUnityRuntime()}
        onCancel={() => setConfirmUninstallRuntime(false)}
      />
    </div>
  );
}

function engineName(id: string): string {
  switch (id) {
    case 'openai':
      return '大模型 API';
    case 'deepl':
      return 'DeepL';
    case 'google':
      return 'Google 免费翻译';
    case 'libretranslate':
      return 'LibreTranslate';
    default:
      return '演示引擎（离线）';
  }
}
