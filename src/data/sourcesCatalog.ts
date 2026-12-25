import type { DifficultyLevel, SourceItem } from '../types';
import {
  INITIAL_STUDY_RESOURCES,
  type StudyCategoryId,
  type StudyResource,
} from './studyResources';

const ICON_BY_CATEGORY: Record<StudyCategoryId, SourceItem['icon']> = {
  networks: 'network',
  cybersec: 'shield',
  linux: 'terminal',
  code: 'code',
  devops: 'layers',
  github: 'github',
};

const READ_TIME_BY_LEVEL: Record<DifficultyLevel, string> = {
  'С нуля': '15–30 мин',
  Средний: '30–60 мин',
  Продвинутый: '60+ мин',
};

export function toSourceItem(resource: StudyResource): SourceItem {
  return {
    id: resource.id,
    title: resource.title,
    url: resource.url,
    domain: resource.domain,
    category: resource.category,
    difficulty: resource.level,
    tags: resource.tags,
    icon: ICON_BY_CATEGORY[resource.category],
    estimatedReadTime: READ_TIME_BY_LEVEL[resource.level],
    isFree: resource.access === 'Бесплатно',
    summary: resource.description,
    audience: resource.audience,
    githubRepo: resource.githubRepo,
  };
}

export const SOURCES_CATALOG: SourceItem[] = INITIAL_STUDY_RESOURCES.map(toSourceItem);

function scoreFuzzyMatch(haystack: string, query: string): number {
  if (!query) return 1;
  const h = haystack.toLowerCase();
  const q = query.toLowerCase().trim();
  if (!q) return 1;

  if (h.includes(q)) {
    return h.startsWith(q) ? 100 : 75;
  }

  // Token match
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && tokens.every((tok) => h.includes(tok))) {
    return 60;
  }

  // Subsequence fuzzy match
  let qi = 0;
  let score = 0;
  for (let hi = 0; hi < h.length && qi < q.length; hi += 1) {
    if (h[hi] === q[qi]) {
      score += 1;
      qi += 1;
    }
  }
  return qi === q.length ? score : 0;
}

export function fuzzySearchSources(
  items: SourceItem[],
  query: string,
  category?: StudyCategoryId,
  difficulty?: 'Все' | DifficultyLevel
): SourceItem[] {
  const q = query.trim().toLowerCase();
  const scored: Array<{ item: SourceItem; score: number }> = [];

  for (const item of items) {
    if (category && item.category !== category) continue;
    if (difficulty && difficulty !== 'Все' && item.difficulty !== difficulty) continue;

    if (!q) {
      scored.push({ item, score: 1 });
      continue;
    }

    const titleScore = scoreFuzzyMatch(item.title, q) * 2;
    const domainScore = scoreFuzzyMatch(item.domain, q) * 1.5;
    const tagScore = item.tags.reduce(
      (max, tag) => Math.max(max, scoreFuzzyMatch(tag, q) * 1.8),
      0
    );
    const summaryScore = scoreFuzzyMatch(item.summary, q);
    const best = Math.max(titleScore, domainScore, tagScore, summaryScore);

    if (best >= Math.min(q.length, 3)) {
      scored.push({ item, score: best });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((entry) => entry.item);
}
