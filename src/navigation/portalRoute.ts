import { useEffect, useState } from 'react';
import type { NavSection } from '../components/Sidebar';
import type { StudyCategoryId } from '../data/studyResources';

export type HealthRouteTab = 'food' | 'scanner' | 'body' | 'face' | 'training';
export type SettingsRouteTab = 'theme' | 'audio' | 'animations' | 'ai' | 'backup';

export type StudyRouteTab = StudyCategoryId | `custom-${string}`;

export type PortalRoute =
  | { section: Exclude<NavSection, 'study' | 'notes' | 'health' | 'settings'> }
  | { section: 'notes'; noteId?: string }
  | { section: 'health'; tab?: HealthRouteTab }
  | { section: 'settings'; tab?: SettingsRouteTab }
  | { section: 'study'; tab: StudyRouteTab; lessonId?: string };

const studyTabs: ReadonlySet<string> = new Set(['networks', 'cybersec', 'linux', 'code', 'devops', 'github']);
const healthTabs: ReadonlySet<string> = new Set(['food', 'scanner', 'body', 'face', 'training']);
const settingsTabs: ReadonlySet<string> = new Set(['theme', 'audio', 'animations', 'ai', 'backup']);

function isStudyTab(value: string): value is StudyRouteTab {
  return studyTabs.has(value) || /^custom-[a-z0-9_-]{3,48}$/i.test(value);
}

function normalizeHealthTab(raw: string): HealthRouteTab | undefined {
  if (raw === 'food-scan') return 'scanner';
  return healthTabs.has(raw) ? (raw as HealthRouteTab) : undefined;
}

function normalizeSettingsTab(raw: string): SettingsRouteTab | undefined {
  if (raw === 'agents') return 'ai';
  return settingsTabs.has(raw) ? (raw as SettingsRouteTab) : undefined;
}

export function readPortalRoute(pathname: string): PortalRoute {
  const [, section, tab = '', lessonId, ...extra] = pathname.replace(/\/+$/, '').split('/');
  if (section === 'study') {
    if (!isStudyTab(tab)) return { section: 'study', tab: 'networks' };
    return { section, tab, lessonId: !extra.length && tab !== 'github' ? lessonId : undefined };
  }
  if (section === 'notes') {
    return { section, noteId: /^[a-z\d:_-]{1,150}$/i.test(tab) ? tab : undefined };
  }
  if (section === 'health' && !lessonId) {
    return { section: 'health', tab: normalizeHealthTab(tab) };
  }
  if (section === 'settings' && !lessonId) {
    return { section: 'settings', tab: normalizeSettingsTab(tab) };
  }
  if (
    !tab &&
    !lessonId &&
    (section === 'daily' ||
      section === 'practice' ||
      section === 'profile' ||
      section === 'goals' ||
      section === 'setup' ||
      section === 'interview')
  ) {
    return { section };
  }
  return { section: 'overview' };
}

export function portalHref(route: PortalRoute): string {
  if (route.section === 'overview') return '/';
  if (route.section === 'notes') return route.noteId ? `/notes/${route.noteId}` : '/notes';
  if (route.section === 'health') return route.tab ? `/health/${route.tab}` : '/health';
  if (route.section === 'settings') return route.tab ? `/settings/${route.tab}` : '/settings';
  if (route.section !== 'study') return `/${route.section}`;
  const directory = `/study/${route.tab}`;
  return route.lessonId ? `${directory}/${route.lessonId}` : directory;
}

export function usePortalRoute() {
  const [route, setRoute] = useState(() => readPortalRoute(window.location.pathname));

  useEffect(() => {
    const onPopState = () => setRoute(readPortalRoute(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (next: PortalRoute) => {
    const href = portalHref(next);
    if (window.location.pathname === href) return;
    window.history.pushState(null, '', href);
    setRoute(next);
  };

  return { route, navigate };
}
