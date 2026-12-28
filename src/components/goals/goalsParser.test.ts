import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createInitialGoals,
  exportGoalsToCsv,
  exportGoalsToJson,
  exportGoalsToTxt,
  parseGoalsImport,
} from '../../data/initialGoals';
import {
  computeCurrentStreak,
  computeRank,
  todayIsoDate,
} from '../profile/profileStorage';

test('goals TXT export and smart import round-trip preserves status, priority and progress', () => {
  const sample = [
    '[x] 2025-05 | Сдать CCNA | Сети | Приоритет: S | Прогресс: 100%',
    '[ ] 2025-06 | Настроить WireGuard VPN на VPS | Linux | Приоритет: A | Прогресс: 40%',
  ].join('\n');
  const parsed = parseGoalsImport(sample);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.goals.length, 2);
  assert.equal(parsed.goals[0].done, true);
  assert.equal(parsed.goals[0].priority, 'S');
  assert.equal(parsed.goals[0].progress, 100);
  assert.equal(parsed.goals[1].category, 'Linux');
  assert.equal(parsed.goals[1].progress, 40);

  const exported = exportGoalsToTxt(parsed.goals);
  assert.match(exported, /^\[x\] 2025-05 \| Сдать CCNA \| Сети \| Приоритет: S \| Прогресс: 100%/);
});

test('goals CSV export includes UTF-8 BOM and parses back cleanly', () => {
  const initial = createInitialGoals();
  const csv = exportGoalsToCsv(initial);
  assert.ok(csv.startsWith('\uFEFFID;Название;'));
  const reimported = parseGoalsImport(csv);
  assert.equal(reimported.errors.length, 0);
  assert.equal(reimported.goals.length, initial.length);
  assert.equal(reimported.goals[0].title, initial[0].title);
});

test('goals JSON backup round-trip preserves all items', () => {
  const initial = createInitialGoals();
  const json = exportGoalsToJson({ version: 1, goals: initial, milestones: [] });
  const reimported = parseGoalsImport(json);
  assert.equal(reimported.errors.length, 0);
  assert.equal(reimported.goals.length, initial.length);
});

test('profile rank progression and streak calculation work deterministically', () => {
  assert.equal(computeRank(0).level, 1);
  assert.equal(computeRank(900).level, 3);
  assert.match(computeRank(900).title, /падаван/i);
  assert.match(computeRank(7000).title, /легенда/i);

  const today = new Date('2026-05-10T12:00:00');
  const yesterday = new Date('2026-05-09T12:00:00');
  const twoDaysAgo = new Date('2026-05-08T12:00:00');
  const activity = {
    [todayIsoDate(today)]: { lessons: 1, notes: 0, checks: 0, interviews: 0, titles: [] },
    [todayIsoDate(yesterday)]: { lessons: 0, notes: 2, checks: 0, interviews: 0, titles: [] },
    [todayIsoDate(twoDaysAgo)]: { lessons: 0, notes: 0, checks: 1, interviews: 0, titles: [] },
  };
  assert.equal(computeCurrentStreak(activity, today), 3);
});
