import React, { useEffect, useMemo, useState } from 'react';
import {
  BookMarked,
  Check,
  FileSpreadsheet,
  Info,
  Pencil,
  Plus,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { GlossaryTerm } from '../../shared/types';
import { useApp } from '../context';
import { cx, errorText, formatDateTime } from '../lib';
import { EmptyState, PageHeader } from '../components/shell';
import { ConfirmDialog, Spinner, Toggle } from '../components/ui';

interface EditState {
  id: string;
  source: string;
  target: string;
  note: string;
  caseSensitive: boolean;
}

export default function GlossaryPage() {
  const app = useApp();
  const { glossary } = app;

  const [source, setSource] = useState('');
  const [target, setTarget] = useState('');
  const [note, setNote] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState<EditState | null>(null);
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<GlossaryTerm | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // 术语被外部刷新（导入、删除）时，如果正在编辑的条目已不存在则退出编辑
  useEffect(() => {
    if (edit && !glossary.some((g) => g.id === edit.id)) setEdit(null);
  }, [glossary, edit]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = [...glossary].sort((a, b) => b.createdAt - a.createdAt);
    if (!q) return list;
    return list.filter((g) => `${g.source}\n${g.target}\n${g.note ?? ''}`.toLowerCase().includes(q));
  }, [glossary, search]);

  const duplicate = useMemo(() => {
    const src = source.trim().toLowerCase();
    if (!src) return null;
    return glossary.find((g) => g.source.trim().toLowerCase() === src) ?? null;
  }, [glossary, source]);

  const addTerm = async () => {
    if (adding) return;
    if (!source.trim() || !target.trim()) {
      setFormError('请同时填写原文与译文。');
      return;
    }
    setFormError(null);
    setAdding(true);
    try {
      await window.yuyi.addGlossary({ source: source.trim(), target: target.trim(), note: note.trim() || undefined, caseSensitive });
      await app.refreshGlossary();
      app.notify('success', `已添加术语「${source.trim()} → ${target.trim()}」`);
      setSource('');
      setTarget('');
      setNote('');
      setCaseSensitive(false);
    } catch (err) {
      const msg = errorText(err);
      setFormError(msg);
      app.notify('error', '添加术语失败', msg);
    } finally {
      setAdding(false);
    }
  };

  const importCsv = async () => {
    if (importing) return;
    setImporting(true);
    try {
      const res = await window.yuyi.importGlossaryCsv();
      if (res.canceled) return;
      await app.refreshGlossary();
      app.notify('success', `术语表导入完成：新增 ${res.added} 条，更新 ${res.updated} 条`, res.added + res.updated === 0 ? '文件中没有可导入的有效行（前两列需为原文与译文）。' : undefined);
    } catch (err) {
      app.notify('error', '导入术语表失败', errorText(err));
    } finally {
      setImporting(false);
    }
  };

  const startEdit = (g: GlossaryTerm) => {
    setEdit({ id: g.id, source: g.source, target: g.target, note: g.note ?? '', caseSensitive: !!g.caseSensitive });
  };

  const saveEdit = async () => {
    if (!edit || rowBusy) return;
    if (!edit.source.trim() || !edit.target.trim()) {
      app.notify('warn', '原文与译文均不能为空');
      return;
    }
    setRowBusy(edit.id);
    try {
      await window.yuyi.updateGlossary(edit.id, {
        source: edit.source.trim(),
        target: edit.target.trim(),
        note: edit.note.trim(),
        caseSensitive: edit.caseSensitive,
      });
      await app.refreshGlossary();
      app.notify('success', '术语已更新');
      setEdit(null);
    } catch (err) {
      app.notify('error', '更新术语失败', errorText(err));
    } finally {
      setRowBusy(null);
    }
  };

  const toggleCase = async (g: GlossaryTerm) => {
    if (rowBusy) return;
    setRowBusy(g.id);
    try {
      await window.yuyi.updateGlossary(g.id, { caseSensitive: !g.caseSensitive });
      await app.refreshGlossary();
    } catch (err) {
      app.notify('error', '更新术语失败', errorText(err));
    } finally {
      setRowBusy(null);
    }
  };

  const confirmRemove = async () => {
    if (!removeTarget || removeBusy) return;
    setRemoveBusy(true);
    try {
      await window.yuyi.deleteGlossary(removeTarget.id);
      await app.refreshGlossary();
      app.notify('success', `已删除术语「${removeTarget.source}」`);
      setRemoveTarget(null);
    } catch (err) {
      app.notify('error', '删除术语失败', errorText(err));
    } finally {
      setRemoveBusy(false);
    }
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="术语库"
        title="术语库"
        subtitle="锁定人名、地名、技能与专有名词的译法，让整部作品的译名保持一致。术语随翻译批次按命中情况自动注入大模型提示词。"
        actions={
          <>
            <button className="btn btn-ghost" onClick={() => void importCsv()} disabled={importing}>
              {importing ? <Spinner size={14} /> : <FileSpreadsheet size={15} />}
              导入 CSV
            </button>
          </>
        }
      />

      <div className="card gloss-composer">
        <div className="composer-grid">
          <div className="field">
            <label className="field-label">
              原文术语
              {duplicate ? <small style={{ color: 'var(--amber-strong)' }}>已存在，添加将覆盖原译文</small> : <small>游戏中的原始写法</small>}
            </label>
            <input
              className="input"
              placeholder="例如 Silver Lantern"
              value={source}
              onChange={(e) => {
                setSource(e.target.value);
                setFormError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void addTerm();
              }}
              maxLength={120}
            />
          </div>
          <div className="field">
            <label className="field-label">
              统一译文
              <small>始终使用的译法</small>
            </label>
            <input
              className="input"
              placeholder="例如 银灯旅店"
              value={target}
              onChange={(e) => {
                setTarget(e.target.value);
                setFormError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void addTerm();
              }}
              maxLength={120}
            />
          </div>
          <div className="field">
            <label className="field-label">
              备注 <small>可选，例如性别、身份、首次出现章节</small>
            </label>
            <input className="input" placeholder="例如：主角名，男性，全篇统一" value={note} onChange={(e) => setNote(e.target.value)} maxLength={160} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="composer-toggle" title="开启后仅当原文大小写完全一致时才命中">
              <Toggle checked={caseSensitive} onChange={setCaseSensitive} />
              区分大小写
            </div>
            <button className="btn btn-primary" onClick={() => void addTerm()} disabled={adding}>
              {adding ? <Spinner size={14} /> : <Plus size={16} />}
              添加术语
            </button>
          </div>
        </div>
        {formError ? <div className="modal-error" style={{ marginTop: 12 }}>{formError}</div> : null}
      </div>

      <div className="gloss-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' }}>
          <span className="pill pill-count">
            <BookMarked size={12} />
            共 {glossary.length} 条术语
          </span>
          {search.trim() ? (
            <span style={{ fontSize: 12.5, color: 'var(--text-3)' }}>
              匹配到 <b style={{ color: 'var(--text-2)' }}>{filtered.length}</b> 条
            </span>
          ) : (
            <span style={{ fontSize: 12.5, color: 'var(--text-3)' }}>不区分大小写时，原文任意大小写形式都会命中</span>
          )}
        </div>
        <div className="search-box gloss-search">
          <Search size={14} />
          <input className="input" placeholder="搜索术语原文、译文或备注…" value={search} onChange={(e) => setSearch(e.target.value)} />
          {search ? (
            <button
              className="icon-btn"
              style={{ position: 'absolute', right: 2, top: '50%', transform: 'translateY(-50%)', width: 26, height: 26, flexBasis: 26 }}
              onClick={() => setSearch('')}
              aria-label="清空搜索"
            >
              <X size={13} />
            </button>
          ) : null}
        </div>
      </div>

      {glossary.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<BookMarked size={24} />}
            title="术语库还是空的"
            desc="在上方填写原文与统一译法即可添加；也可以导入 CSV 文件（前两列为原文与译文，可带表头，支持 UTF-8）。添加后，翻译时命中这些术语的批次会自动带上它们。"
          />
        </div>
      ) : filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Search size={22} />}
            title="没有匹配的术语"
            desc={`没有找到包含「${search.trim()}」的术语。`}
            actions={
              <button className="btn btn-ghost btn-sm" onClick={() => setSearch('')}>
                清空搜索
              </button>
            }
          />
        </div>
      ) : (
        <div className="gloss-table-wrap">
          <table className="gloss-table">
            <thead>
              <tr>
                <th className="col-src">原文</th>
                <th className="col-tr">统一译文</th>
                <th className="col-note">备注</th>
                <th className="col-case">区分大小写</th>
                <th className="col-ops">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((g) => {
                const isEditing = edit?.id === g.id;
                const busyRow = rowBusy === g.id;
                if (isEditing && edit) {
                  return (
                    <tr key={g.id} style={{ background: 'rgba(246,180,92,.055)' }}>
                      <td>
                        <input className="input" value={edit.source} onChange={(e) => setEdit({ ...edit, source: e.target.value })} maxLength={120} autoFocus />
                      </td>
                      <td>
                        <input className="input" value={edit.target} onChange={(e) => setEdit({ ...edit, target: e.target.value })} maxLength={120} />
                      </td>
                      <td>
                        <input className="input" value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} placeholder="备注（可选）" maxLength={160} />
                      </td>
                      <td>
                        <Toggle checked={edit.caseSensitive} onChange={(v) => setEdit({ ...edit, caseSensitive: v })} />
                      </td>
                      <td>
                        <div className="ops">
                          <button className="icon-btn" title="保存修改" disabled={busyRow} onClick={() => void saveEdit()} style={{ color: 'var(--green)' }}>
                            {busyRow ? <Spinner size={13} /> : <Save size={16} />}
                          </button>
                          <button className="icon-btn" title="取消编辑" disabled={busyRow} onClick={() => setEdit(null)}>
                            <X size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                }
                return (
                  <tr key={g.id}>
                    <td className="col-src">{g.source}</td>
                    <td className="col-tr">{g.target}</td>
                    <td className="col-note">
                      {g.note ? g.note : <span style={{ color: 'var(--text-4)' }}>—</span>}
                      <div style={{ fontSize: 11, color: 'var(--text-4)', marginTop: 2 }}>添加于 {formatDateTime(g.createdAt)}</div>
                    </td>
                    <td>
                      <Toggle checked={!!g.caseSensitive} onChange={() => void toggleCase(g)} disabled={busyRow} />
                      <span className="case-label">{g.caseSensitive ? '精确' : '忽略'}</span>
                    </td>
                    <td>
                      <div className="ops">
                        <button className="icon-btn" title="编辑术语" disabled={busyRow} onClick={() => startEdit(g)}>
                          <Pencil size={15} />
                        </button>
                        <button className="icon-btn icon-btn-danger" title="删除术语" disabled={busyRow} onClick={() => setRemoveTarget(g)}>
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="helper-box" style={{ marginTop: 16 }}>
        <Info size={15} />
        <span>
          <b>术语如何生效：</b>批量翻译时，游译只会把当前批次实际命中的术语注入大模型提示词（OpenAI 兼容引擎），并优先保证这些词按统一译法输出；未命中的术语不会占用上下文。已写回条目的译文不会被自动改写，修改术语后请重新翻译或手动校正相关条目。
        </span>
      </div>

      <ConfirmDialog
        open={!!removeTarget}
        title="删除这条术语？"
        tone="danger"
        confirmLabel="删除术语"
        busy={removeBusy}
        onCancel={() => {
          if (!removeBusy) setRemoveTarget(null);
        }}
        onConfirm={() => void confirmRemove()}
        message={
          removeTarget ? (
            <>
              将删除术语 <b>「{removeTarget.source}」→「{removeTarget.target}」</b>。之后的翻译批次不会再注入这条术语，已经生成的译文不受影响。
            </>
          ) : null
        }
      />
    </div>
  );
}
