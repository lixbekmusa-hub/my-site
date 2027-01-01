import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import {
  Activity, BookOpen, Dna, Github, House, Menu, MessagesSquare, Moon, NotebookPen, PanelLeftClose,
  PanelLeftOpen, Rocket, Settings, Shield, Sun, Target, Terminal, User, X, Zap, ZapOff,
} from 'lucide-react';

const ITEM_GROUPS = [
  {
    id: 'command',
    label: 'Пульт',
    items: [
      { id: 'overview', label: 'Обзор', icon: House },
      { id: 'daily', label: 'Мониторинг дня', icon: Activity },
      { id: 'goals', label: 'График и Цели', icon: Target },
    ],
  },
  {
    id: 'bio',
    label: 'Тело и Био',
    items: [
      { id: 'health', label: 'Здоровье', icon: Dna },
      { id: 'profile', label: 'Характеристика', icon: User },
    ],
  },
  {
    id: 'growth',
    label: 'Развитие',
    items: [
      { id: 'study', label: 'Учёба', icon: BookOpen },
      { id: 'practice', label: 'Практика', icon: Terminal },
      { id: 'notes', label: 'Заметки', icon: NotebookPen },
      { id: 'interview', label: 'Собеседование', icon: MessagesSquare },
    ],
  },
  {
    id: 'system',
    label: 'Система',
    items: [
      { id: 'setup', label: 'Установка', icon: Rocket },
      { id: 'settings', label: 'Настройки', icon: Settings },
    ],
  },
] as const;

export type NavSection = typeof ITEM_GROUPS[number]['items'][number]['id'];

interface SidebarProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  onOpenCode: () => void;
  darkMode: boolean;
  onToggleTheme: () => void;
  motionDisabled: boolean;
  reducedMotion: boolean;
  onToggleMotion: () => void;
}

const COLLAPSED_KEY = 'netguard_sidebar_collapsed';

function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

function SidebarLinks({
  activeSection, onNavigate, onOpenCode, darkMode, onToggleTheme,
  motionDisabled, reducedMotion, onToggleMotion,
}: SidebarProps) {
  return (
    <>
      <nav
        className="ng-sidebar-links"
        aria-label="Основная навигация"
      >
        {ITEM_GROUPS.map((group) => (
          <div key={group.id} className="ng-sidebar-group" role="group" aria-label={group.label}>
            <div className="ng-sidebar-group-label" aria-hidden="true">
              {group.label}
            </div>
            {group.items.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-current={id === activeSection ? 'page' : undefined}
                aria-label={label}
                title={label}
                onClick={() => onNavigate(id)}
              >
                <Icon size={20} aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        ))}
      </nav>
      <div className="ng-sidebar-actions">
        <button type="button" onClick={onToggleTheme} aria-pressed={darkMode} aria-label="Тёмная тема" title="Тёмная тема">
          {darkMode ? <Moon size={20} aria-hidden="true" /> : <Sun size={20} aria-hidden="true" />}
          <span>Тёмная тема</span>
        </button>
        <button
          type="button"
          onClick={onToggleMotion}
          disabled={reducedMotion}
          aria-pressed={motionDisabled}
          aria-label="Выключить анимации"
          title={reducedMotion ? 'Движение ограничено настройкой устройства' : 'Выключить анимации'}
        >
          {motionDisabled ? <ZapOff size={20} aria-hidden="true" /> : <Zap size={20} aria-hidden="true" />}
          <span>Без анимаций</span>
        </button>
        <button type="button" onClick={onOpenCode} aria-label="GitHub · исходный код NetGuard" title="GitHub · исходный код">
          <Github size={20} aria-hidden="true" />
          <span>GitHub</span>
        </button>
      </div>
    </>
  );
}

export function Sidebar(props: SidebarProps) {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const dialog = useRef<HTMLDialogElement>(null);
  const swipe = useRef<{ id: number; x: number; y: number } | null>(null);

  useEffect(() => {
    const desktop = matchMedia('(min-width: 64rem)');
    const closeOnDesktop = () => {
      if (desktop.matches) dialog.current?.close();
    };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, []);

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0');
    } catch {
      // The panel can still be collapsed during this visit.
    }
  };

  const close = () => {
    swipe.current = null;
    dialog.current?.close();
  };

  const selectOnMobile = (section: NavSection) => {
    close();
    props.onNavigate(section);
  };

  const startSwipe = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === 'touch' && event.isPrimary) {
      swipe.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    }
  };

  const endSwipe = (event: PointerEvent<HTMLElement>) => {
    const start = swipe.current;
    swipe.current = null;
    if (start?.id !== event.pointerId) return;
    const distance = start.x - event.clientX;
    if (distance >= 64 && distance > Math.abs(start.y - event.clientY) * 1.4) {
      event.preventDefault();
      close();
    }
  };

  return (
    <>
      <aside className="ng-sidebar ng-sidebar-desktop" data-collapsed={collapsed} aria-label="Боковая панель NetGuard">
        <div className="ng-sidebar-head">
          <button className="ng-brand" type="button" title="NetGuard · Обзор" aria-label="NetGuard · Обзор" onClick={() => props.onNavigate('overview')}>
            <Shield size={20} aria-hidden="true" />
            <span>NetGuard</span>
          </button>
          <button
            className="ng-sidebar-control"
            type="button"
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Развернуть панель' : 'Свернуть панель'}
            title={collapsed ? 'Развернуть панель' : 'Свернуть панель'}
            onClick={toggle}
          >
            {collapsed ? <PanelLeftOpen size={20} aria-hidden="true" /> : <PanelLeftClose size={20} aria-hidden="true" />}
          </button>
        </div>
        <SidebarLinks {...props} />
      </aside>

      <div className="ng-mobile-menu">
        <button
          type="button"
          className="ng-sidebar-control"
          aria-label="Открыть меню"
          aria-haspopup="dialog"
          aria-controls="netguard-mobile-nav"
          onClick={() => dialog.current?.showModal()}
        >
          <Menu size={22} aria-hidden="true" />
        </button>
      </div>

      <dialog
        id="netguard-mobile-nav"
        ref={dialog}
        className="ng-mobile-dialog"
        aria-label="Меню NetGuard"
        onClick={(event) => { if (event.target === event.currentTarget) close(); }}
        onClose={() => { swipe.current = null; }}
      >
        <div className="ng-sidebar ng-sidebar-mobile" onPointerDown={startSwipe} onPointerUp={endSwipe} onPointerCancel={() => { swipe.current = null; }}>
          <div className="ng-sidebar-head">
            <button className="ng-brand" type="button" title="NetGuard · Обзор" onClick={() => selectOnMobile('overview')}>
              <Shield size={20} aria-hidden="true" />
              <span>NetGuard</span>
            </button>
            <button type="button" className="ng-sidebar-control" autoFocus onClick={close} aria-label="Закрыть меню">
              <X size={22} aria-hidden="true" />
            </button>
          </div>
          <SidebarLinks {...props} onNavigate={selectOnMobile} onOpenCode={() => { close(); props.onOpenCode(); }} />
        </div>
      </dialog>
    </>
  );
}
