import { useEffect, useState } from 'react';
import type { NavSection } from '../components/Sidebar';
import type { StudyCategoryId } from '../data/studyResources';

export type PortalRoute =
  | { section: Exclude<NavSection, 'study' | 'notes'> }
  | { section: 'notes'; noteId?: string }
  | { section: 'study'; tab: StudyCategoryId; lessonId?: string };

const studyTabs: ReadonlySet<string> = new Set(['networks', 'cybersec', 'linux', 'code', 'devops', 'github']);

function isStudyTab(value: string): value is StudyCategoryId {
  return studyTabs.has(value);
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
  if (
    !tab &&
    !lessonId &&
    (section === 'daily' ||
      section === 'practice' ||
      section === 'profile' ||
      section === 'goals' ||
      section === 'settings' ||
      section === 'health' ||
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
