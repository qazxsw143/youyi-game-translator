import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { EngineId, TranslationEngineId } from '../../shared/types';
import { ENGINE_META, TRANS_ENGINE_META, cx } from '../lib';

export function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <div className="logo-mark" style={{ width: size, height: size, borderRadius: size * 0.3 }}>
      <span style={{ fontSize: size * 0.56 }}>译</span>
      <i className="logo-spark" />
    </div>
  );
}

export function EngineIcon({ engine, size = 'md' }: { engine: EngineId; size?: 'sm' | 'md' | 'lg' }) {
  const meta = ENGINE_META[engine];
  return (
    <span
      className={cx('engine-icon', `engine-icon-${size}`)}
      style={{ background: meta.soft, color: meta.color, borderColor: `${meta.color}33` }}
    >
      <span className="engine-icon-glyph">{meta.glyph}</span>
    </span>
  );
}

export function EngineBadge({ engine, subtle = false }: { engine: EngineId; subtle?: boolean }) {
  const meta = ENGINE_META[engine];
  return (
    <span
      className={cx('engine-badge', subtle && 'engine-badge-subtle')}
      style={{ color: meta.color, background: meta.soft, borderColor: `${meta.color}36` }}
    >
      <i style={{ background: meta.color }} />
      {meta.label}
    </span>
  );
}

export function TransEngineBadge({ engine, active = false }: { engine: TranslationEngineId; active?: boolean }) {
  const meta = TRANS_ENGINE_META[engine];
  return (
    <span
      className={cx('engine-badge', active && 'engine-badge-active')}
      style={{ color: meta.color, background: meta.soft, borderColor: `${meta.color}36` }}
    >
      <i style={{ background: meta.color }} />
      {meta.name}
    </span>
  );
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  width = 560,
  closable = true,
  className,
}: {
  open: boolean;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
  closable?: boolean;
  className?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && closable) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, closable, onClose]);

  if (!open) return null;
  // 通过 Portal 挂载到 body，避免被页面动画 / 变换过的祖先元素影响 fixed 定位
  return createPortal(
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && closable && onClose()}>
      <div className={cx('modal-card', className)} style={{ width }} role="dialog" aria-modal="true">
        <div className="modal-head">
          <div>
            <h3>{title}</h3>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          {closable ? (
            <button className="icon-btn" onClick={onClose} aria-label="关闭">
              <X size={17} />
            </button>
          ) : null}
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = '确认',
  cancelLabel = '取消',
  tone = 'primary',
  busy = false,
  onConfirm,
  onCancel,
  children,
}: {
  open: boolean;
  title: string;
  message?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger' | 'success';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
}) {
  return (
    <Modal
      open={open}
      title={title}
      onClose={onCancel}
      width={480}
      closable={!busy}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button className={cx('btn', tone === 'danger' ? 'btn-danger' : tone === 'success' ? 'btn-success' : 'btn-primary')} onClick={onConfirm} disabled={busy}>
            {busy ? <Spinner size={14} /> : null}
            {confirmLabel}
          </button>
        </>
      }
    >
      {message ? <div className="confirm-message">{message}</div> : null}
      {children}
    </Modal>
  );
}

export function Toggle({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      className={cx('toggle', checked && 'toggle-on')}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}

export function ProgressBar({
  value,
  tone = 'amber',
  height = 6,
  className,
}: {
  value: number;
  tone?: 'amber' | 'teal' | 'rose' | 'slate';
  height?: number;
  className?: string;
}) {
  const pct = Math.max(0, Math.min(100, value * 100));
  return (
    <div className={cx('progress', `progress-${tone}`, className)} style={{ height }}>
      <i style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Spinner({ size = 16 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} aria-hidden="true" />;
}

export function SegmentedProgress({ stats }: { stats: { reviewed: number; translated: number; untranslated: number; ignored: number; entries: number } }) {
  const total = Math.max(1, stats.entries);
  return (
    <div className="seg-progress" aria-label="翻译进度">
      {stats.reviewed > 0 ? <i className="seg-reviewed" style={{ width: `${(stats.reviewed / total) * 100}%` }} /> : null}
      {stats.translated > 0 ? <i className="seg-translated" style={{ width: `${(stats.translated / total) * 100}%` }} /> : null}
      {stats.untranslated > 0 ? <i className="seg-untranslated" style={{ width: `${(stats.untranslated / total) * 100}%` }} /> : null}
      {stats.ignored > 0 ? <i className="seg-ignored" style={{ width: `${(stats.ignored / total) * 100}%` }} /> : null}
    </div>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}
