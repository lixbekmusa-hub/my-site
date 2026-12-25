import type { LessonSectionId } from '../data/curriculumRegistry';
import type { StudyCategoryId } from '../data/studyResources';

export type DifficultyLevel = 'С нуля' | 'Средний' | 'Продвинутый';

export interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface NetworkNode {
  id: string;
  label: string;
  role: 'pc' | 'switch' | 'router' | 'firewall' | 'server';
  ip: string;
  x: number;
  y: number;
  status: 'safe' | 'active' | 'alert';
}

export interface SourceItem {
  id: string;
  title: string;
  url: string;
  domain: string;
  category: StudyCategoryId;
  difficulty: DifficultyLevel;
  tags: string[];
  icon: 'network' | 'shield' | 'terminal' | 'code' | 'layers' | 'github';
  estimatedReadTime: string;
  isFree: boolean;
  summary: string;
  audience?: string;
  githubRepo?: string;
}

export interface LessonProgressSummary {
  section: LessonSectionId;
  total: number;
  completed: number;
  percent: number;
}

export interface GitHubRepoStats {
  stars: number;
  forks: number;
  openIssues: number;
  language: string | null;
  pushedAt: string;
  description: string | null;
  avatarUrl: string | null;
  ownerLogin: string;
}

export interface GitHubCachePayload {
  fetchedAt: number;
  repos: Record<string, GitHubRepoStats>;
}
