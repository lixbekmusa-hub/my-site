import type { GoalItem } from '../data/initialGoals';
import type { FoodLogEntry } from '../components/health/healthStorage';
import type { NoteRecord } from '../features/notes/notesTypes';

export type ActivityCategory =
  | 'study'
  | 'practice'
  | 'health'
  | 'hydration'
  | 'notes'
  | 'goals'
  | 'interview'
  | 'setup'
  | 'command';

export type DailyRankLetter = 'S' | 'A' | 'B' | 'C';

export interface ActivityEvent {
  id: string;
  timestamp: number; // epoch ms
  timeLabel: string; // HH:MM
  dateKey: string; // YYYY-MM-DD
  category: ActivityCategory;
  title: string;
  details: string;
  xpGained: number;
  noteId?: string;
}

export interface DailyRankInfo {
  letter: DailyRankLetter;
  title: string;
  subtitle: string;
  score: number; // 0..100 efficiency score
  accent: string;
}

export interface DailyNoteDigest {
  id: string;
  title: string;
  preview: string;
  wordCount: number;
  updatedAt: number;
}

export interface DailySummary {
  dateKey: string;
  isToday: boolean;
  events: ActivityEvent[];
  xpToday: number;
  lessonsDoneToday: number;
  practiceEventsToday: number;
  interviewToday: number;
  setupChecksToday: number;
  waterMl: number;
  waterTargetMl: number;
  foods: FoodLogEntry[];
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  targetKcal: number;
  targetProtein: number;
  fTierCount: number;
  morningStepsDone: number;
  eveningStepsDone: number;
  workoutDone: boolean;
  sleepHours: number;
  saltyNight: boolean;
  weightKg: number | null;
  notesUpdatedToday: DailyNoteDigest[];
  totalWordsToday: number;
  focusGoals: GoalItem[];
  goalsCompletedToday: number;
  commandsLoggedToday: ActivityEvent[];
  rank: DailyRankInfo;
}
