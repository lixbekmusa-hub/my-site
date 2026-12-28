import { CODE_GO_META, CODE_NETMIKO_META, CODE_PYTHON_META } from './codeLessons';
import {
  CYBERSEC_ANALYSIS_META,
  CYBERSEC_ATTACKS_META,
  CYBERSEC_BASICS_META,
} from './cybersecLessons';
import {
  DEVOPS_CICD_META,
  DEVOPS_DOCKER_META,
  DEVOPS_GIT_META,
  DEVOPS_K8S_META,
} from './devopsLessons';
import type { CompactLesson } from './compactLessonTypes';
import { LINUX_LESSON_META } from './linuxLesson';
import { MIKROTIK_LESSON_META } from './mikrotikLesson';
import { CODE_PACK } from './packs/codePack';
import { CYBERSEC_PACK } from './packs/cybersecPack';
import { DEVOPS_PACK } from './packs/devopsPack';
import { LINUX_PACK } from './packs/linuxPack';
import { NETWORKS_PACK } from './packs/networksPack';
import { ROUTER_LESSON_META } from './routerLesson';
import type { StudyCategoryId } from './studyResources';

export type LessonSectionId = Exclude<StudyCategoryId, 'github'>;

export interface ReadyLessonItem {
  id: string;
  section: LessonSectionId;
  order: number;
  title: string;
  level: 'С нуля' | 'Средний' | 'Продвинутый';
  duration: string;
  summary: string;
  objective?: string;
  tags: string[];
}

export interface PlannedTopicItem {
  title: string;
  level: 'С нуля' | 'Средний' | 'Продвинутый';
  note: string;
}

export const ALL_COMPACT_LESSONS: CompactLesson[] = [
  ...NETWORKS_PACK,
  ...CYBERSEC_PACK,
  ...LINUX_PACK,
  ...CODE_PACK,
  ...DEVOPS_PACK,
];

export const COMPACT_LESSONS_BY_ID: Record<string, CompactLesson> = Object.fromEntries(
  ALL_COMPACT_LESSONS.map((lesson) => [lesson.id, lesson])
);

const HANDCRAFTED_LESSONS: ReadyLessonItem[] = [
  {
    id: ROUTER_LESSON_META.id,
    section: 'networks',
    order: 1,
    title: ROUTER_LESSON_META.title,
    level: ROUTER_LESSON_META.level,
    duration: ROUTER_LESSON_META.duration,
    summary: ROUTER_LESSON_META.summary,
    tags: ROUTER_LESSON_META.tags,
  },
  {
    id: MIKROTIK_LESSON_META.id,
    section: 'networks',
    order: 2,
    title: MIKROTIK_LESSON_META.title,
    level: MIKROTIK_LESSON_META.level,
    duration: MIKROTIK_LESSON_META.duration,
    summary: MIKROTIK_LESSON_META.summary,
    tags: MIKROTIK_LESSON_META.tags,
  },
  {
    id: CYBERSEC_BASICS_META.id,
    section: 'cybersec',
    order: 1,
    title: CYBERSEC_BASICS_META.title,
    level: CYBERSEC_BASICS_META.level,
    duration: CYBERSEC_BASICS_META.duration,
    summary: CYBERSEC_BASICS_META.summary,
    tags: CYBERSEC_BASICS_META.tags,
  },
  {
    id: CYBERSEC_ATTACKS_META.id,
    section: 'cybersec',
    order: 2,
    title: CYBERSEC_ATTACKS_META.title,
    level: CYBERSEC_ATTACKS_META.level,
    duration: CYBERSEC_ATTACKS_META.duration,
    summary: CYBERSEC_ATTACKS_META.summary,
    tags: CYBERSEC_ATTACKS_META.tags,
  },
  {
    id: CYBERSEC_ANALYSIS_META.id,
    section: 'cybersec',
    order: 3,
    title: CYBERSEC_ANALYSIS_META.title,
    level: CYBERSEC_ANALYSIS_META.level,
    duration: CYBERSEC_ANALYSIS_META.duration,
    summary: CYBERSEC_ANALYSIS_META.summary,
    tags: CYBERSEC_ANALYSIS_META.tags,
  },
  {
    id: LINUX_LESSON_META.id,
    section: 'linux',
    order: 1,
    title: LINUX_LESSON_META.title,
    level: LINUX_LESSON_META.level,
    duration: LINUX_LESSON_META.duration,
    summary: LINUX_LESSON_META.summary,
    objective: LINUX_LESSON_META.objective,
    tags: LINUX_LESSON_META.tags,
  },
  {
    id: CODE_PYTHON_META.id,
    section: 'code',
    order: 1,
    title: CODE_PYTHON_META.title,
    level: CODE_PYTHON_META.level,
    duration: CODE_PYTHON_META.duration,
    summary: CODE_PYTHON_META.summary,
    tags: CODE_PYTHON_META.tags,
  },
  {
    id: CODE_NETMIKO_META.id,
    section: 'code',
    order: 2,
    title: CODE_NETMIKO_META.title,
    level: CODE_NETMIKO_META.level,
    duration: CODE_NETMIKO_META.duration,
    summary: CODE_NETMIKO_META.summary,
    tags: CODE_NETMIKO_META.tags,
  },
  {
    id: CODE_GO_META.id,
    section: 'code',
    order: 3,
    title: CODE_GO_META.title,
    level: CODE_GO_META.level,
    duration: CODE_GO_META.duration,
    summary: CODE_GO_META.summary,
    tags: CODE_GO_META.tags,
  },
  {
    id: DEVOPS_GIT_META.id,
    section: 'devops',
    order: 1,
    title: DEVOPS_GIT_META.title,
    level: DEVOPS_GIT_META.level,
    duration: DEVOPS_GIT_META.duration,
    summary: DEVOPS_GIT_META.summary,
    tags: DEVOPS_GIT_META.tags,
  },
  {
    id: DEVOPS_DOCKER_META.id,
    section: 'devops',
    order: 2,
    title: DEVOPS_DOCKER_META.title,
    level: DEVOPS_DOCKER_META.level,
    duration: DEVOPS_DOCKER_META.duration,
    summary: DEVOPS_DOCKER_META.summary,
    tags: DEVOPS_DOCKER_META.tags,
  },
  {
    id: DEVOPS_K8S_META.id,
    section: 'devops',
    order: 3,
    title: DEVOPS_K8S_META.title,
    level: DEVOPS_K8S_META.level,
    duration: DEVOPS_K8S_META.duration,
    summary: DEVOPS_K8S_META.summary,
    tags: DEVOPS_K8S_META.tags,
  },
  {
    id: DEVOPS_CICD_META.id,
    section: 'devops',
    order: 4,
    title: DEVOPS_CICD_META.title,
    level: DEVOPS_CICD_META.level,
    duration: DEVOPS_CICD_META.duration,
    summary: DEVOPS_CICD_META.summary,
    tags: DEVOPS_CICD_META.tags,
  },
];

export const READY_LESSONS: ReadyLessonItem[] = [
  ...HANDCRAFTED_LESSONS,
  ...ALL_COMPACT_LESSONS.map((lesson) => ({
    id: lesson.id,
    section: lesson.section,
    order: lesson.order,
    title: lesson.title,
    level: lesson.level,
    duration: lesson.duration,
    summary: lesson.summary,
    objective: lesson.objective,
    tags: lesson.tags,
  })),
];

export const PLANNED_TOPICS: Record<LessonSectionId, PlannedTopicItem[]> = {
  networks: [],
  cybersec: [],
  linux: [],
  code: [],
  devops: [],
};
