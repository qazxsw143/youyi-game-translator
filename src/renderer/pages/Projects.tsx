import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CircleAlert,
  FolderOpen,
  FolderSearch,
  Gamepad2,
  Info,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Wand2,
  FileCog,
  X,
} from 'lucide-react';
import type { PreviewResult, Project, SourceLang, TargetLang } from '../../shared/types';
import { SOURCE_LANG_LABELS, TARGET_LANG_LABELS } from '../../shared/types';
import { DEMO_PROJECTS } from '../../core/demo';
import { useApp } from '../context';
import { ENGINE_ACCENT, ENGINE_META, computeStats, coverageOf, cx, errorText, relativeTime, truncateMiddle } from '../lib';
import { EmptyState, PageHeader } from '../components/shell';
import { ConfirmDialog, EngineBadge, EngineIcon, Modal, Spinner } from '../components/ui';

const DEMO_BLURBS: Record<string, string> = {
  starlight: 'Ren\'Py 视觉小说示例：角色对话、选项分支与角色定义。',
  'mist-harbor': 'RPG Maker MV 示例：事件对话、数据库物品与系统文本。',
  'neon-drift': 'Unity 示例：本地化 CSV、JSON 文本与 StreamingAssets 文本。',
};

interface EditState {
  project: Project;
  name: string;
  exePath: string;
  languageFrom: SourceLang;
  languageTo: TargetLang;
}

export default function ProjectsPage() {
  const app = useApp();
  const { projects, project: activeProject, entries, createRequest } = app;

  // ---------- 新建项目 ----------
  const [createOpen, setCreateOpen] = useState(false);
  const [step, setStep] = useState<'pick' | 'preview'>('pick');
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [name, setName] = useState('');
  const [exePath, setExePath] = useState('');
  const [manualPath, setManualPath] = useState('');
  const [createBusy, setCreateBusy] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);

  const [edit, setEdit] = useState<EditState | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<Project | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState<string | null>(null);

  const openCreate = () => {
    setStep('pick');
    setPreview(null);
    setName('');
    setExePath('');
    setManualPath('');
    setCreateBusy(null);
    setCreateError(null);
    setCreateOpen(true);
  };

  useEffect(() => {
    if (createRequest > 0) openCreate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createRequest]);

  const pickFolder = async () => {
    setCreateError(null);
    setCreateBusy('folder');
    try {
      const res = await window.yuyi.selectGameFolder();
      if (res) applyPreview(res);
    } catch (err) {
      setCreateError(errorText(err));
    } finally {
      setCreateBusy(null);
    }
  };

  const pickExe = async () => {
    setCreateError(null);
    setCreateBusy('exe');
    try {
      const res = await window.yuyi.selectGameExe();
      if (res) applyPreview(res);
    } catch (err) {
      setCreateError(errorText(err));
    } finally {
      setCreateBusy(null);
    }
  };

  const applyPreview = (res: PreviewResult) => {
    setPreview(res);
    setName(res.suggestedName || '');
    setExePath(res.exePath || '');
    setStep('preview');
  };

  const detectManual = async () => {
    const target = manualPath.trim();
    if (!target) {
      setCreateError('请先填写或选择游戏目录 / 可执行文件路径。');
      return;
    }
    setCreateError(null);
    setCreateBusy('manual');
    try {
      const res = await window.yuyi.previewPath(target);
      applyPreview(res);
    } catch (err) {
      setCreateError(errorText(err));
    } finally {
      setCreateBusy(null);
    }
  };

  const browseCreateExe = async () => {
    try {
      const p = await window.yuyi.selectFile('选择游戏可执行文件（.exe）', ['exe']);
      if (p) setExePath(p);
    } catch (err) {
      setCreateError(errorText(err));
    }
  };

  const submitCreate = async () => {
    if (!preview) return;
    if (!name.trim()) {
      setCreateError('请填写项目名称。');
      return;
    }
    setCreateError(null);
    setCreateBusy('create');
    try {
      const res = await window.yuyi.createProject({ path: preview.path, name: name.trim(), exePath: exePath.trim() || undefined });
      await app.reload();
      setCreateOpen(false);
      app.notify('success', `项目「${res.project.name}」已创建`, `识别为 ${ENGINE_META[res.project.engine].label}，共提取 ${res.entries.length} 条文本。`);
      app.gotoLibrary('all');
    } catch (err) {
      setCreateError(errorText(err));
    } finally {
      setCreateBusy(null);
    }
  };

  // ---------- 编辑 ----------
  const openEdit = (p: Project) => {
    setEdit({ project: p, name: p.name, exePath: p.exePath ?? '', languageFrom: p.languageFrom, languageTo: p.languageTo });
  };

  const browseEditExe = async () => {
    if (!edit) return;
    try {
      const p = await window.yuyi.selectFile('选择游戏可执行文件（.exe）', ['exe']);
      if (p) setEdit({ ...edit, exePath: p });
    } catch (err) {
      app.notify('error', '选择文件失败', errorText(err));
    }
  };

  const submitEdit = async () => {
    if (!edit) return;
    if (!edit.name.trim()) {
      app.notify('warn', '项目名称不能为空');
      return;
    }
    setEditBusy(true);
    try {
      await window.yuyi.updateProject(edit.project.id, {
        name: edit.name.trim(),
        exePath: edit.exePath.trim(),
        languageFrom: edit.languageFrom,
        languageTo: edit.languageTo,
      });
      await app.reload();
      app.notify('success', '项目设置已保存');
      setEdit(null);
    } catch (err) {
      app.notify('error', '保存项目设置失败', errorText(err));
    } finally {
      setEditBusy(false);
    }
  };

  // ---------- 移除 / 重扫 / 切换 ----------
  const confirmRemove = async () => {
    if (!removeTarget) return;
    setRemoveBusy(true);
    try {
      await window.yuyi.removeProject(removeTarget.id);
      await app.reload();
      app.notify('success', `已从工作区移除「${removeTarget.name}」`, '游戏目录与原文件未被改动。');
      setRemoveTarget(null);
    } catch (err) {
      app.notify('error', '移除项目失败', errorText(err));
    } finally {
      setRemoveBusy(false);
    }
  };

  const doRescan = async (p: Project) => {
    setRowBusy(p.id);
    try {
      const res = await window.yuyi.rescanProject(p.id);
      await app.reload();
      app.notify('success', `「${p.name}」重新扫描完成`, `共 ${res.entries.length} 条文本，原有译文已按原文自动继承。`);
    } catch (err) {
      app.notify('error', '重新扫描失败', errorText(err));
    } finally {
      setRowBusy(null);
    }
  };

  const activate = async (p: Project) => {
    await app.selectProject(p.id);
    app.goto('dashboard');
  };

  const demoImported = (id: string) => projects.some((p) => p.id === id);
  const allDemosImported = DEMO_PROJECTS.every((m) => demoImported(m.projectId));

  return (
    <div className="page">
      <PageHeader
        eyebrow="游戏项目"
        title="游戏项目"
        subtitle="选择游戏目录即可自动识别引擎与文本形态；每个项目独立保存译文、术语与备份记录，写回前都会完整备份原文件。"
        actions={
          <>
            <button
              className="btn btn-ghost"
              disabled={allDemosImported}
              onClick={() => void app.importDemos()}
              title={allDemosImported ? '三个示例工程都已导入' : '导入全部示例工程'}
            >
              <Wand2 size={15} />
              {allDemosImported ? '示例已全部导入' : '导入示例工程'}
            </button>
            <button className="btn btn-primary" onClick={openCreate}>
              <Plus size={16} />
              新建项目
            </button>
          </>
        }
      />

      {projects.length === 0 ? (
        <div className="card" style={{ marginBottom: 18 }}>
          <EmptyState
            icon={<Gamepad2 size={24} />}
            title="还没有项目"
            desc="选择一个 Ren'Py、RPG Maker MV / MZ 或 Unity 游戏目录，游译会自动识别引擎并提取文本；也可以先导入示例工程体验完整流程。"
            actions={
              <>
                <button className="btn btn-primary" onClick={openCreate}>
                  <FolderSearch size={15} />
                  选择游戏目录
                </button>
                <button className="btn btn-ghost" onClick={() => void app.importDemos()}>
                  <Wand2 size={15} />
                  导入示例工程
                </button>
              </>
            }
          />
        </div>
      ) : (
        <div className="proj-grid" style={{ marginBottom: 22 }}>
          {projects.map((p) => {
            const isActive = p.id === activeProject?.id;
            const stats = isActive ? computeStats(entries) : p.stats ?? computeStats([]);
            const cov = coverageOf(stats);
            const accent = p.accent || ENGINE_ACCENT[p.engine];
            return (
              <div key={p.id} className={cx('card proj-card', isActive && 'is-current')} style={{ ['--proj-accent' as string]: accent }}>
                <div className="proj-top">
                  <EngineIcon engine={p.engine} size="lg" />
                  <div className="proj-title">
                    <div className="proj-name">
                      {p.name}
                      {isActive ? <span className="tag tag-current">当前项目</span> : null}
                      {p.isDemo ? <span className="tag tag-demo">示例工程</span> : null}
                    </div>
                    <div className="proj-tags">
                      <EngineBadge engine={p.engine} />
                      <span className="tag">
                        {SOURCE_LANG_LABELS[p.languageFrom]} → {TARGET_LANG_LABELS[p.languageTo]}
                      </span>
                      <span style={{ fontSize: 11.5, color: 'var(--text-4)' }}>最近更新 {relativeTime(p.updatedAt)}</span>
                    </div>
                  </div>
                </div>

                <div className="proj-path" title={p.path}>
                  {truncateMiddle(p.path, 62)}
                </div>

                <div>
                  <div className="proj-stats" style={{ marginBottom: 8 }}>
                    <div className="proj-metrics">
                      <div className="proj-metric">
                        <b>{stats.entries}</b>
                        <span>文本条目</span>
                      </div>
                      <div className="proj-metric">
                        <b>{stats.files}</b>
                        <span>文件</span>
                      </div>
                      <div className="proj-metric">
                        <b>{stats.applied}</b>
                        <span>已写回</span>
                      </div>
                    </div>
                    <div className="proj-cov">
                      <b>{Math.round(cov * 100)}%</b>
                      翻译覆盖
                    </div>
                  </div>
                  <div className="progress progress-teal" style={{ height: 6 }}>
                    <i style={{ width: `${Math.round(cov * 100)}%` }} />
                  </div>
                </div>

                <div className="proj-actions">
                  {isActive ? (
                    <button className="btn btn-ghost btn-sm" onClick={() => app.goto('dashboard')}>
                      <Check size={14} style={{ color: 'var(--green)' }} />
                      进入工作台
                    </button>
                  ) : (
                    <button className="btn btn-primary btn-sm" onClick={() => void activate(p)}>
                      <Check size={14} />
                      设为当前项目
                    </button>
                  )}
                  <button className="btn btn-ghost btn-sm" disabled={rowBusy === p.id} onClick={() => void doRescan(p)} title="重新扫描目录并继承已有译文（存在补丁时需先还原）">
                    {rowBusy === p.id ? <Spinner size={13} /> : <RefreshCw size={13} />}
                    重新扫描
                  </button>
                  <button className="btn btn-ghost btn-sm" onClick={() => openEdit(p)}>
                    <Pencil size={13} />
                    编辑
                  </button>
                  <span className="spacer" />
                  <button className="icon-btn" title="在资源管理器中打开目录" onClick={() => void window.yuyi.openPath(p.path).catch(() => app.notify('error', '无法打开目录', p.path))}>
                    <FolderOpen size={15} />
                  </button>
                  <button className="icon-btn icon-btn-danger" title="从工作区移除" onClick={() => setRemoveTarget(p)}>
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="card card-pad">
        <div className="card-head">
          <div className="card-head-left">
            <div className="card-icon card-icon-teal">
              <Sparkles size={16} />
            </div>
            <div>
              <div className="card-title">示例工程</div>
              <div className="card-desc">三个示例覆盖 Ren'Py、RPG Maker MV 与 Unity；导入后可完整体验提取、翻译、审校、写回与还原。</div>
            </div>
          </div>
        </div>
        <div className="demo-grid">
          {DEMO_PROJECTS.map((m) => {
            const imported = demoImported(m.projectId);
            const engine = m.kind === 'starlight' ? 'renpy' : m.kind === 'mist-harbor' ? 'rpgmaker-mv' : 'unity';
            return (
              <div key={m.kind} className="demo-card" style={{ ['--demo-glow' as string]: `${m.accent}33` }}>
                <EngineIcon engine={engine} size="md" />
                <h4>{m.title}</h4>
                <div className="demo-sub">{m.subtitle}</div>
                <p>{DEMO_BLURBS[m.kind]}</p>
                <button
                  className={cx('btn btn-sm', imported ? 'btn-ghost' : 'btn-outline')}
                  disabled={imported}
                  onClick={() => void app.importDemos(m.kind)}
                >
                  {imported ? (
                    <>
                      <Check size={14} style={{ color: 'var(--green)' }} />
                      已导入
                    </>
                  ) : (
                    <>
                      <Plus size={14} />
                      导入此示例
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* ---------------- 新建项目 ---------------- */}
      <Modal
        open={createOpen}
        title={step === 'pick' ? '新建项目 · 选择游戏' : '新建项目 · 确认识别结果'}
        subtitle={
          step === 'pick'
            ? '只读扫描，不会修改游戏目录中的任何文件。支持 Ren\'Py、RPG Maker MV / MZ 与 Unity。'
            : '确认引擎识别与项目信息后即可创建，游译会立即提取全部文本。'
        }
        onClose={() => {
          if (!createBusy) setCreateOpen(false);
        }}
        closable={!createBusy}
        width={620}
        footer={
          step === 'pick' ? (
            <button className="btn btn-ghost" onClick={() => setCreateOpen(false)} disabled={!!createBusy}>
              取消
            </button>
          ) : (
            <>
              <button className="btn btn-ghost" onClick={() => setStep('pick')} disabled={!!createBusy}>
                重新选择
              </button>
              <button className="btn btn-primary" onClick={() => void submitCreate()} disabled={!!createBusy || !preview}>
                {createBusy === 'create' ? <Spinner size={14} /> : <Sparkles size={15} />}
                创建项目并提取文本
              </button>
            </>
          )
        }
      >
        {step === 'pick' ? (
          <>
            <div className="create-options">
              <button className="create-option" onClick={() => void pickFolder()} disabled={!!createBusy}>
                <span className="create-option-icon">{createBusy === 'folder' ? <Spinner size={16} /> : <FolderSearch size={17} />}</span>
                <b>选择游戏文件夹</b>
                <span>推荐方式。选择游戏根目录，游译会自动定位 data、game 或 StreamingAssets 等目录。</span>
              </button>
              <button className="create-option" onClick={() => void pickExe()} disabled={!!createBusy}>
                <span className="create-option-icon">{createBusy === 'exe' ? <Spinner size={16} /> : <FileCog size={17} />}</span>
                <b>选择游戏可执行文件</b>
                <span>选择游戏的 .exe，游译会从所在目录向上查找资源，并同时记录启动程序（供实时挂钩使用）。</span>
              </button>
            </div>
            <div className="field">
              <label className="field-label">
                或直接粘贴路径
                <small>支持游戏根目录、game 目录、data 目录或 .exe 文件</small>
              </label>
              <div className="input-row">
                <input
                  className="input input-mono"
                  placeholder="例如 D:\\Games\\MyVisualNovel"
                  value={manualPath}
                  onChange={(e) => setManualPath(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void detectManual();
                  }}
                />
                <button className="btn btn-ghost" onClick={() => void detectManual()} disabled={!!createBusy}>
                  {createBusy === 'manual' ? <Spinner size={14} /> : <FolderSearch size={15} />}
                  识别
                </button>
              </div>
            </div>
            {createError ? <div className="modal-error">{createError}</div> : null}
            <div className="helper-box" style={{ marginTop: 14 }}>
              <Info size={15} />
              <span>
                不确定选哪个目录？大多数引擎选游戏根目录（含 .exe 的那一层）即可；如果误选了 <b>game</b> 或 <b>data</b> 子目录，游译会自动上移到项目根目录。
              </span>
            </div>
          </>
        ) : preview ? (
          <>
            <div className="preview-box">
              <div className="preview-engine">
                <EngineIcon engine={preview.engine} size="lg" />
                <div>
                  <b>
                    {ENGINE_META[preview.engine].label}
                    {preview.engine === 'generic' || preview.engine === 'rpgmaker-legacy' ? '' : ' · 已识别'}
                  </b>
                  <span>{preview.engineDetail}</span>
                </div>
              </div>
              <div className="field">
                <label className="field-label">项目目录</label>
                <div className="path-text" style={{ background: 'rgba(0,0,0,.25)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px' }}>
                  {preview.path}
                </div>
              </div>
              <div className="helper-box">
                <Info size={15} />
                <span>{preview.hint}</span>
              </div>
              {preview.engine === 'rpgmaker-legacy' ? (
                <div className="helper-box helper-box-warn">
                  <CircleAlert size={15} />
                  <span>旧版 RPG Maker（XP / VX / VX Ace）的 .rvdata 文本目前无法离线解析，创建后可能提取不到文本。建议先导入示例工程体验支持的引擎。</span>
                </div>
              ) : null}
              {preview.engine === 'generic' ? (
                <div className="helper-box helper-box-warn">
                  <CircleAlert size={15} />
                  <span>没有识别到受支持的引擎目录结构。你仍然可以创建项目，但可能提取不到文本；请确认选择的是游戏根目录。</span>
                </div>
              ) : null}
            </div>
            <div className="field-grid" style={{ marginTop: 14 }}>
              <div className="field">
                <label className="field-label">项目名称</label>
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="给这个项目起个名字" autoFocus />
              </div>
              <div className="field">
                <label className="field-label">
                  启动程序 <small>可选，用于实时挂钩</small>
                </label>
                <div className="input-row">
                  <input className="input input-mono" value={exePath} onChange={(e) => setExePath(e.target.value)} placeholder="游戏 .exe 路径（可留空）" />
                  <button className="btn btn-ghost" onClick={() => void browseCreateExe()} title="选择可执行文件">
                    <FolderOpen size={15} />
                  </button>
                </div>
              </div>
            </div>
            {createError ? <div className="modal-error">{createError}</div> : null}
          </>
        ) : null}
      </Modal>

      {/* ---------------- 编辑项目 ---------------- */}
      <Modal
        open={!!edit}
        title="编辑项目"
        subtitle={edit ? edit.project.name : undefined}
        onClose={() => {
          if (!editBusy) setEdit(null);
        }}
        closable={!editBusy}
        width={560}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setEdit(null)} disabled={editBusy}>
              取消
            </button>
            <button className="btn btn-primary" onClick={() => void submitEdit()} disabled={editBusy}>
              {editBusy ? <Spinner size={14} /> : <Check size={15} />}
              保存修改
            </button>
          </>
        }
      >
        {edit ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="field">
              <label className="field-label">项目名称</label>
              <input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} maxLength={60} />
            </div>
            <div className="field">
              <label className="field-label">
                启动程序 <small>实时挂钩与启动游戏时使用，可留空</small>
              </label>
              <div className="input-row">
                <input className="input input-mono" value={edit.exePath} onChange={(e) => setEdit({ ...edit, exePath: e.target.value })} placeholder="未设置" />
                <button className="btn btn-ghost" onClick={() => void browseEditExe()}>
                  <FolderOpen size={15} />
                </button>
                {edit.exePath ? (
                  <button className="icon-btn" onClick={() => setEdit({ ...edit, exePath: '' })} title="清空">
                    <X size={15} />
                  </button>
                ) : null}
              </div>
            </div>
            <div className="field-grid">
              <div className="field">
                <label className="field-label">源语言</label>
                <select className="select" value={edit.languageFrom} onChange={(e) => setEdit({ ...edit, languageFrom: e.target.value as SourceLang })}>
                  {(Object.keys(SOURCE_LANG_LABELS) as SourceLang[]).map((k) => (
                    <option key={k} value={k}>
                      {SOURCE_LANG_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="field-label">目标语言</label>
                <select className="select" value={edit.languageTo} onChange={(e) => setEdit({ ...edit, languageTo: e.target.value as TargetLang })}>
                  {(Object.keys(TARGET_LANG_LABELS) as TargetLang[]).map((k) => (
                    <option key={k} value={k}>
                      {TARGET_LANG_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field-hint">语言方向用于之后的翻译任务；已提取条目与已有译文不会改变。修改后请在翻译工作台重新选择语言并翻译。</div>
          </div>
        ) : null}
      </Modal>

      {/* ---------------- 移除确认 ---------------- */}
      <ConfirmDialog
        open={!!removeTarget}
        title="从工作区移除项目？"
        confirmLabel="移除项目"
        tone="danger"
        busy={removeBusy}
        onCancel={() => {
          if (!removeBusy) setRemoveTarget(null);
        }}
        onConfirm={() => void confirmRemove()}
        message={
          removeTarget ? (
            <>
              将移除项目 <b>「{removeTarget.name}」</b>，并清理游译保存的条目、备份索引与缓存。
              <br />
              不会删除或修改游戏目录中的任何文件。{removeTarget.stats && removeTarget.stats.applied > 0 ? (
                <>
                  <br />
                  <span style={{ color: '#ffafb7' }}>注意：该项目仍有 {removeTarget.stats.applied} 条译文已写回游戏文件，请先在补丁中心还原，否则原文件将保持被修改的状态。</span>
                </>
              ) : null}
            </>
          ) : null
        }
      />

    </div>
  );
}
