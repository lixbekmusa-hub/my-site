import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import JSZip from 'jszip';
import { createEntry, deleteEntry, editEntry, mergeImport, restoreEntries } from './libraryMutations';
import { exportNotesArchive, importNotesArchive } from './notesArchive';
import { listNotesLibrary, saveNote } from './notesStore';
import type { NoteRecord, NotesLibrary } from './notesTypes';
import { noteMarkup, rewriteWikiLinks, toggleTask } from './wikiLinks';

test('wiki markup, tags and checklist edits skip code and escaped delimiters', () => {
  const body = '[[Linux]] [[linux]] #сети\n`[[пример]] #код`\n\\[[буквально]]\n```md\n[[код]]\n- [ ] пример\n```\n- [ ] задача';
  assert.deepEqual(noteMarkup(body), { links: ['linux'], tags: ['сети'] });
  assert.equal(rewriteWikiLinks(body, new Map([['linux', 'Linux CLI']])),
    body.replace('[[Linux]] [[linux]]', '[[Linux CLI]] [[Linux CLI]]'));
  assert.equal(toggleTask(body, 0), body.replace('- [ ] задача', '- [x] задача'));
});

test('nested and quoted checklists preserve source order', () => {
  const body = '- Родитель\n    - [ ] Вложенная задача\n- [ ] Следующая задача\n\n> ```md\n> - [ ] Пример\n> ```\n> - [ ] Цитата';
  assert.equal(toggleTask(body, 0), body.replace('[ ] Вложенная', '[x] Вложенная'));
  assert.equal(toggleTask(body, 2), body.replace('[ ] Цитата', '[x] Цитата'));
});

test('renaming updates incoming links in a single transaction and moving preserves them', async () => {
  const folder = await createEntry('folder', 'Практикум', null);
  const original = await createEntry('note', 'Первая', null);
  const source = await createEntry('note', 'Вторая', folder);
  await saveNote({ id: source, title: 'Вторая', body: 'См. [[первая]] и `[[Первая]]`', updatedAt: 100 });
  await editEntry({ type: 'note', id: original }, 'Linux, урок 1', folder);
  const library = await listNotesLibrary();
  assert.equal(library.notes.find((item) => item.id === original)?.folderId, folder);
  assert.equal(library.notes.find((item) => item.id === source)?.body, 'См. [[Linux, урок 1]] и `[[Первая]]`');
  await assert.rejects(editEntry({ type: 'folder', id: folder }, 'Практикум', folder), /внутрь/);
  const deletion = await deleteEntry({ type: 'folder', id: folder });
  assert.ok(!(await listNotesLibrary()).notes.some((item) => item.id === original));
  await restoreEntries(deletion);
  assert.equal((await listNotesLibrary()).notes.find((item) => item.id === source)?.folderId, folder);
});

test('ZIP round-trip preserves Markdown, folders and lesson identity', async () => {
  const library: NotesLibrary = {
    folders: [{ id: 'folder-one', title: 'Курс', parentId: null }],
    notes: [{
      id: 'lesson:lin-03-fhs', title: 'Linux / Урок 3', folderId: 'folder-one',
      body: '\uFEFF# Тема\n- [x] Разобраться\n```bash\nls /etc\n```\n', updatedAt: 42,
      lessonId: 'lin-03-fhs', section: 'linux',
    }],
  };
  const bytes = await exportNotesArchive(library);
  const zip = await JSZip.loadAsync(bytes);
  assert.equal(Object.values(zip.files).filter((file) => file.name.endsWith('.md')).length, 1);
  const decoded = await importNotesArchive(bytes);
  assert.deepEqual(JSON.parse(JSON.stringify(decoded)), library);
});

test('import retains conflicting notes and preserves links inside the imported copy', async () => {
  const target = await createEntry('note', 'Цель импорта', null);
  const archived: NoteRecord = { id: target, title: 'Цель импорта', folderId: null, updatedAt: 1, body: 'Версия из архива' };
  const imported = await mergeImport({
    folders: [],
    notes: [archived, { id: 'archive-link', title: 'Ссылка из архива', folderId: null, updatedAt: 1, body: '[[Цель импорта]]' }],
  });
  assert.equal(imported.added, 2);
  const library = await listNotesLibrary();
  assert.equal(library.notes.find(({ id }) => id === target)?.body, '');
  assert.equal(library.notes.find(({ id }) => id === 'archive-link')?.body, '[[Цель импорта (2)]]');
  const roundtrip = await importNotesArchive(await exportNotesArchive(library));
  assert.deepEqual(await mergeImport(roundtrip), { added: 0, skipped: library.notes.length });
});

test('archive validation rejects cyclic folders and unsafe Markdown paths', async () => {
  const zip = new JSZip();
  const valid = { format: 'netguard-notes', version: 1, folders: [], notes: [] };
  zip.file('netguard-notes.json', JSON.stringify({ ...valid, folders: [{ id: 'a', title: 'A', parentId: 'a' }] }));
  await assert.rejects(importNotesArchive(await zip.generateAsync({ type: 'uint8array' })), /структура/);
  zip.file('netguard-notes.json', JSON.stringify({
    ...valid, notes: [{ id: 'a', title: 'A', folderId: null, updatedAt: 1, file: 'notes/../../escape.md' }],
  }));
  await assert.rejects(importNotesArchive(await zip.generateAsync({ type: 'uint8array' })), /структура/);
});

test('knowledge graph builds notes, lessons, tags, degree sizes and local subgraphs', async () => {
  const { buildKnowledgeGraph, filterKnowledgeGraph, lessonNodeId, noteNodeId, tagNodeId } = await import('./graphModel');
  const library: NotesLibrary = {
    folders: [{ id: 'direction:linux', title: 'Linux', parentId: null, section: 'linux' }],
    notes: [
      { id: 'n1', title: 'Linux / Урок 3', folderId: 'direction:linux', lessonId: 'lin-03', section: 'linux', updatedAt: 1, body: 'См. [[Сети]] #fhs #linux' },
      { id: 'n2', title: 'Сети', folderId: null, updatedAt: 2, body: 'База #сети' },
      { id: 'n3', title: 'Изолированная', folderId: null, updatedAt: 3, body: 'Без связей' },
    ],
  };
  const lessons = [
    { id: 'lin-02', section: 'linux' as const, order: 2, title: 'Ядро', level: 'С нуля' as const, duration: '10 мин', summary: '', tags: [] },
    { id: 'lin-03', section: 'linux' as const, order: 3, title: 'FHS', level: 'С нуля' as const, duration: '10 мин', summary: '', tags: [] },
  ];
  const graph = buildKnowledgeGraph(library, lessons, ['lin-03']);
  assert.ok(graph.nodes.some((n) => n.id === noteNodeId('n1') && n.direction === 'linux'));
  assert.ok(graph.nodes.some((n) => n.id === lessonNodeId('linux', 'lin-03') && n.completed === true));
  assert.ok(graph.nodes.some((n) => n.id === tagNodeId('fhs')));
  const n1 = graph.nodes.find((n) => n.id === noteNodeId('n1'))!;
  const n3 = graph.nodes.find((n) => n.id === noteNodeId('n3'))!;
  assert.ok(n1.degree > n3.degree && n1.radius > n3.radius);

  const local1 = filterKnowledgeGraph(graph, {
    showNotes: true,
    showLessons: true,
    showTags: true,
    directions: new Set(['networks', 'cybersec', 'linux', 'code', 'devops', 'general']),
    localCenterId: noteNodeId('n1'),
    localDepth: 1,
  });
  assert.ok(local1.nodes.some((n) => n.id === noteNodeId('n2')));
  assert.ok(local1.nodes.some((n) => n.id === lessonNodeId('linux', 'lin-03')));
  assert.ok(!local1.nodes.some((n) => n.id === noteNodeId('n3')));

  const notesOnly = filterKnowledgeGraph(graph, {
    showNotes: true,
    showLessons: false,
    showTags: false,
    directions: new Set(['linux']),
  });
  assert.deepEqual(notesOnly.nodes.map((n) => n.id), [noteNodeId('n1')]);
});

test('Barnes-Hut force physics remains stable with 500 nodes', async () => {
  const { nodeRadius } = await import('./graphModel');
  const { createPhysicsState, seedInitialPositions, stepForceSimulation } = await import('./graphPhysics');
  const nodes = Array.from({ length: 500 }, (_, i) => ({
    id: `node-${i}`,
    kind: (i % 3 === 0 ? 'note' : i % 3 === 1 ? 'lesson' : 'tag') as 'note' | 'lesson' | 'tag',
    label: `Узел ${i}`,
    direction: (['networks', 'cybersec', 'linux', 'code', 'devops'] as const)[i % 5],
    degree: 2,
    radius: nodeRadius('note', 2),
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
  }));
  const edges = Array.from({ length: 499 }, (_, i) => ({
    id: `e-${i}`,
    source: `node-${i}`,
    target: `node-${i + 1}`,
    kind: 'wiki' as const,
    direction: nodes[i].direction,
  }));
  seedInitialPositions(nodes, false);
  const state = createPhysicsState(false);
  for (let i = 0; i < 30; i += 1) {
    stepForceSimulation(nodes, edges, state);
  }
  assert.ok(nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y)));
  assert.ok(state.alpha < 1);
});

