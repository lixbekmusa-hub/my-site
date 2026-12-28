import type { LessonSectionId } from './curriculumRegistry';

export interface CompactCommand {
  title: string;
  code: string;
  desc: string;
  output: string;
}

export interface CompactLesson {
  id: string;
  section: LessonSectionId;
  order: number;
  title: string;
  level: 'С нуля' | 'Средний' | 'Продвинутый';
  duration: string;
  summary: string;
  objective?: string;
  tags: string[];
  plain: string;
  analogy: string;
  steps: { label: string; text: string }[];
  commands: CompactCommand[];
  mistake: { symptom: string; cause: string; fix: string };
  lab: { task: string; solution: string };
  quiz: {
    question: string;
    options: [string, string, string, string];
    correctIndex: number;
    explanation: string;
  };
  source: { title: string; url: string };
}
