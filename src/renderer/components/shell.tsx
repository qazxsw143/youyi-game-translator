import React, { useEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  BookMarked,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  FolderOpen,
  Gamepad2,
  Info,
  LayoutDashboard,
  Library,
  Minus,
  PackageCheck,
  Radio,
  Settings as SettingsIcon,
  Sparkles,
  Square,
  Copy,
  TriangleAlert,
  X,
  Zap,
} from 'lucide-react';
import type { EngineId, Project } from '../../shared/types';
import type { PageId } from '../lib';
import { ENGINE_META, cx } from '../lib';
import type { ToastItem } from '../context';
import { EngineIcon, LogoMark } from './ui';

export function TitleBar({
  version,
  project,
  maximized,
  onControl,
}: {
  version: string;
  project: Project | null;
  maximized: boolean;
  onControl: (action: 'minimize' | 'maximize' | 'close') => void;
}) {
  return (
    <header className="titlebar">
      <div className="tb-left">
        <div className="tb-brand">
          <LogoMark size={22} />
          <span className="tb-name">游译</span>
          <span className="tb-version">v{version}</span>
        </div>
        <span className="tb-sep" />
        <div className="tb-workspace">
          {project ? (
            <>
              <span>当前项目</span>
              <b>{project.name}</b>
            </>
          ) : (
            <span>游戏翻译工作台</span>
          )}
        </div>
      </div>
      <div className="tb-controls">
        <button className="tb-btn" onClick={() => onControl('minimize')} aria-label="最小化" title="最小化">
          <Minus size={15} />
        </button>
        <button
          className="tb-btn"
          onClick={() => onControl('maximize')}
          aria-label={maximized ? '还原' : '最大化'}
          title={maximized ? '还原' : '最大化'}
        >
          {maximized ? <Copy size={13} /> : <Square size={12} />}
        </button>
        <button className="tb-btn tb-btn-close" onClick={() => onControl('close')} aria-label="关闭" title="关闭">
          <X size={16} />
        </button>
      </div>
    </header>
  );
}

interface NavItemDef {
  id: PageId;
  label: string;
  icon: LucideIcon;
  badge?: 'pending' | 'entries' | 'applied' | 'live' | 'glossary';
}

const NAV_GROUPS: Array<{ label: string; items: NavItemDef[] }> = [
  {
    label: '工作台',
    items: [{ id: 'dashboard', label: '仪表盘', icon: LayoutDashboard }],
  },
  {
    label: '翻译流程',
    items: [
      { id: 'projects', label: '游戏项目', icon: Gamepad2 },
      { id: 'library', label: '文本库', icon: Library, badge: 'entries' },
      { id: 'translate', label: '翻译工作台', icon: Sparkles, badge: 'pending' },
      { id: 'patches', label: '补丁中心', icon: PackageCheck, badge: 'applied' },
    ],
  },
  {
    label: '工具',
    items: [
      { id: 'live', label: '实时挂钩', icon: Radio, badge: 'live' },
      { id: 'glossary', label: '术语库', icon: BookMarked, badge: 'glossary' },
      { id: 'settings', label: '设置', icon: SettingsIcon },
    ],
  },
];

export function Sidebar({
  projects,
  project,
  page,
  entriesCount,
  pendingCount,
  appliedCount,
  glossaryCount,
  liveRunning,
  onNavigate,
  onSelectProject,
}: {
  projects: Project[];
  project: Project | null;
  page: PageId;
  entriesCount: number;
  pendingCount: number;
  appliedCount: number;
  glossaryCount: number;
  liveRunning: boolean;
  onNavigate: (page: PageId) => void;
  onSelectProject: (id: string) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const badgeFor = (kind: NavItemDef['badge']): React.ReactNode => {
    switch (kind) {
      case 'entries':
        return entriesCount > 0 ? <span className="nav-badge">{entriesCount}</span> : null;
      case 'pending':
        return pendingCount > 0 ? <span className="nav-badge nav-badge-amber">{pendingCount}</span> : null;
      case 'applied':
        return appliedCount > 0 ? <span className="nav-badge nav-badge-green">{appliedCount}</span> : null;
      case 'glossary':
        return glossaryCount > 0 ? <span className="nav-badge">{glossaryCount}</span> : null;
      case 'live':
        return liveRunning ? (
          <span className="nav-badge nav-badge-green">
            <span className="dot dot-pulse" style={{ display: 'inline-block', marginRight: 4, verticalAlign: 1 }} />
            运行中
          </span>
        ) : null;
      default:
        return null;
    }
  };

  return (
    <aside className="sidebar">
      <div className="side-project" ref={menuRef}>
        {project ? (
          <button className="side-project-btn" onClick={() => setMenuOpen((v) => !v)} title="切换项目">
            <EngineIcon engine={project.engine} size="sm" />
            <div className="side-project-info">
              <div className="side-project-name">{project.name}</div>
              <div className="side-project-engine">
                <i style={{ background: ENGINE_META[project.engine].color }} />
                {ENGINE_META[project.engine].label}
                {project.isDemo ? ' · 示例' : ''}
              </div>
            </div>
            <ChevronDown size={15} color="#7f8ea4" style={{ transform: menuOpen ? 'rotate(180deg)' : 'none', transition: 'transform .16s' }} />
          </button>
        ) : (
          <button className="side-project-btn" onClick={() => onNavigate('projects')}>
            <span className="engine-icon engine-icon-sm" style={{ background: 'rgba(140,160,190,.12)', color: '#9fb0c6', borderColor: 'rgba(140,160,190,.2)' }}>
              +
            </span>
            <div className="side-project-info">
              <div className="side-project-name">尚未选择项目</div>
              <div className="side-project-engine">点击新建或导入示例</div>
            </div>
          </button>
        )}
        {menuOpen ? (
          <div className="side-project-menu">
            {projects.map((p) => (
              <button
                key={p.id}
                className={cx('side-project-item', p.id === project?.id && 'is-active')}
                onClick={() => {
                  setMenuOpen(false);
                  onSelectProject(p.id);
                }}
              >
                <EngineIcon engine={p.engine} size="sm" />
                <span>{p.name}</span>
                {p.id === project?.id ? <Check size={14} /> : null}
              </button>
            ))}
            <div style={{ height: 1, background: 'var(--border)', margin: '5px 4px' }} />
            <button
              className="side-project-item"
              onClick={() => {
                setMenuOpen(false);
                onNavigate('projects');
              }}
            >
              <FolderOpen size={15} />
              <span>管理全部项目…</span>
            </button>
          </div>
        ) : null}
      </div>

      <nav className="side-nav">
        {NAV_GROUPS.map((group) => (
          <React.Fragment key={group.label}>
            <div className="side-section-label">{group.label}</div>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = page === item.id;
              return (
                <button
                  key={item.id}
                  className={cx('nav-item', active && 'is-active')}
                  onClick={() => onNavigate(item.id)}
                  aria-current={active ? 'page' : undefined}
                >
                  <span className="nav-icon">
                    <Icon size={17} strokeWidth={active ? 2.3 : 1.9} />
                  </span>
                  <span className="nav-label">{item.label}</span>
                  {badgeFor(item.badge)}
                </button>
              );
            })}
          </React.Fragment>
        ))}
      </nav>

      <div className="side-foot">
        <div className="side-tip">
          <div className="side-tip-title">
            <Zap size={13} />
            离线 + 实时，两步走
          </div>
          <div className="side-tip-text">
            先批量提取、翻译并写回补丁；需要时再开启实时挂钩，核对运行中的译文并收集漏翻文本。
          </div>
        </div>
        <button className="side-foot-link" onClick={() => void window.yuyi.openDataDir()} title="打开本地数据目录">
          <FolderOpen size={14} />
          打开数据目录
        </button>
      </div>
    </aside>
  );
}

const TOAST_ICON = {
  success: CircleCheck,
  error: CircleAlert,
  warn: TriangleAlert,
  info: Info,
} as const;

export function Toasts({ items, onDismiss }: { items: ToastItem[]; onDismiss: (id: number) => void }) {
  if (items.length === 0) return null;
  return (
    <div className="toasts" aria-live="polite">
      {items.map((t) => {
        const Icon = TOAST_ICON[t.tone];
        return (
          <div key={t.id} className={cx('toast', `toast-${t.tone}`)}>
            <Icon size={18} className="toast-icon" />
            <div className="toast-body">
              <div className="toast-msg">{t.message}</div>
              {t.detail ? <div className="toast-detail">{t.detail}</div> : null}
            </div>
            <button className="icon-btn" style={{ width: 24, height: 24, flexBasis: 24 }} onClick={() => onDismiss(t.id)} aria-label="关闭提示">
              <X size={13} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
  icon,
}: {
  eyebrow?: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <div className="page-head">
      <div className="page-head-left">
        {eyebrow ? (
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            {eyebrow}
          </div>
        ) : null}
        <h1 className="page-title">
          {icon}
          {title}
        </h1>
        {subtitle ? <p className="page-sub">{subtitle}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  desc,
  actions,
}: {
  icon: React.ReactNode;
  title: string;
  desc?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <div className="empty-title">{title}</div>
      {desc ? <div className="empty-desc">{desc}</div> : null}
      {actions ? <div className="empty-actions">{actions}</div> : null}
    </div>
  );
}

export function EngineGlyph({ engine, size = 36 }: { engine: EngineId; size?: number }) {
  const meta = ENGINE_META[engine];
  return (
    <span
      className="engine-icon-glyph"
      style={{
        display: 'inline-grid',
        placeItems: 'center',
        width: size,
        height: size,
        borderRadius: size * 0.3,
        background: meta.soft,
        color: meta.color,
        border: `1px solid ${meta.color}33`,
        fontWeight: 800,
        fontSize: size * 0.36,
        flex: '0 0 auto',
      }}
    >
      {meta.glyph}
    </span>
  );
}
