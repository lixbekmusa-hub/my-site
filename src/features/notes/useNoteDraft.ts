import { useEffect, useRef, useState } from 'react';
import { loadNote, saveNote, subscribeNotes } from './notesStore';
import type { NoteIdentity } from './notesStore';

type DraftStatus = 'loading' | 'empty' | 'saving' | 'saved' | 'read-error' | 'write-error';

interface Draft {
  body: string;
  status: DraftStatus;
}

export function useNoteDraft(identity: NoteIdentity | undefined, legacyBody = '') {
  const records = useRef(new Map<string, Draft>());
  const [, update] = useState(0);
  const id = identity?.id;
  const [readAttempt, setReadAttempt] = useState(0);

  useEffect(() => {
    if (!identity || records.current.has(identity.id)) return;
    const { id } = identity;
    const loading: Draft = { body: legacyBody, status: 'loading' };
    records.current.set(id, loading);
    const finish = (draft: Draft) => {
      if (records.current.get(id) !== loading) return;
      records.current.set(id, draft);
      update((version) => version + 1);
    };
    void loadNote(identity, legacyBody).then(
      (note) => finish(note ? { body: note.body, status: 'saved' } : { body: '', status: 'empty' }),
      () => finish({ body: legacyBody, status: 'read-error' }),
    );
  }, [identity, legacyBody, readAttempt]);

  useEffect(() => {
    if (!id) return;
    let disposed = false;
    const refresh = () => {
      const previous = records.current.get(id);
      if (!previous || previous.status === 'saving' || previous.status === 'write-error') return;
      void loadNote({ id, title: '' }).then((saved) => {
        if (disposed || records.current.get(id) !== previous) return;
        if (saved?.body === previous.body && previous.status === 'saved') return;
        records.current.set(id, saved ? { body: saved.body, status: 'saved' } : { body: '', status: 'empty' });
        update((version) => version + 1);
      }, () => { /* Keep the visible draft when refreshing fails. */ });
    };
    const unsubscribe = subscribeNotes(refresh);
    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [id]);

  useEffect(() => {
    function warn(event: BeforeUnloadEvent) {
      const unsaved = [...records.current.values()].some(({ status }) => status === 'saving' || status === 'write-error');
      if (unsaved) {
        event.preventDefault();
        event.returnValue = '';
      }
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const change = (body: string) => {
    if (!identity) return;
    const { id } = identity;
    const current = records.current.get(id);
    if (!current || current.status === 'loading' || current.status === 'read-error') return;
    const pending: Draft = { body, status: 'saving' };
    const finish = (status: DraftStatus) => {
      if (records.current.get(id) !== pending) return;
      records.current.set(id, { body, status });
      update((version) => version + 1);
    };
    records.current.set(id, pending);
    update((version) => version + 1);

    void saveNote({ ...identity, body, updatedAt: Date.now() }).then(
      () => finish('saved'),
      () => finish('write-error'),
    );
  };

  const current = id ? records.current.get(id) : undefined;
  const body = current?.body ?? legacyBody;
  return {
    body,
    status: current?.status ?? 'loading' as const,
    change,
    retry: () => {
      if (id && current?.status === 'read-error') {
        records.current.delete(id);
        setReadAttempt((attempt) => attempt + 1);
      } else {
        change(body);
      }
    },
  };
}

export type NoteDraft = ReturnType<typeof useNoteDraft>;
