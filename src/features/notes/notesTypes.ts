export interface NoteIdentity {
  id: string;
  title: string;
  lessonId?: string;
  section?: string;
}

export interface NoteRecord extends NoteIdentity {
  body: string;
  updatedAt: number;
  folderId?: string | null;
  deleteToken?: string;
}

export interface NoteFolder {
  id: string;
  title: string;
  parentId: string | null;
  section?: string;
  deleteToken?: string;
}

export interface NotesLibrary {
  notes: NoteRecord[];
  folders: NoteFolder[];
}

export interface LibraryEntry {
  type: 'note' | 'folder';
  id: string;
}

export const HEALTH_FOLDERS: NoteFolder[] = [
  { id: 'health:root', title: 'Здоровье', parentId: null, section: 'health' },
  { id: 'health:audits', title: 'Аудиты лица', parentId: 'health:root', section: 'health' },
  { id: 'health:measurements', title: 'Замеры', parentId: 'health:root', section: 'health' },
  { id: 'health:protocols', title: 'Протоколы', parentId: 'health:root', section: 'health' },
];

export const DIRECTION_FOLDERS: NoteFolder[] = [
  { id: 'direction:networks', title: 'Сети', parentId: null, section: 'networks' },
  { id: 'direction:cybersec', title: 'Безопасность', parentId: null, section: 'cybersec' },
  { id: 'direction:linux', title: 'Linux', parentId: null, section: 'linux' },
  { id: 'direction:code', title: 'Код', parentId: null, section: 'code' },
  { id: 'direction:devops', title: 'DevOps', parentId: null, section: 'devops' },
  ...HEALTH_FOLDERS,
];

export function defaultFolderId(section: string | undefined): string | null {
  return DIRECTION_FOLDERS.find((folder) => folder.section === section)?.id ?? null;
}
