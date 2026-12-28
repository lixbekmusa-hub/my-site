import { useCallback, useEffect, useState } from 'react';
import { listNotesLibrary, subscribeNotes } from './notesStore';
import type { NotesLibrary } from './notesTypes';

export function useNotesLibrary() {
  const [library, setLibrary] = useState<NotesLibrary>({ notes: [], folders: [] });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    let revision = 0;
    const refresh = () => {
      const current = ++revision;
      void listNotesLibrary().then(
        (next) => {
          if (!active || current !== revision) return;
          setLibrary(next);
          setFailed(false);
          setLoading(false);
        },
        () => {
          if (!active || current !== revision) return;
          setFailed(true);
          setLoading(false);
        },
      );
    };
    const unsubscribe = subscribeNotes(refresh);
    refresh();
    return () => {
      active = false;
      unsubscribe();
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setLoading(true);
    setAttempt((value) => value + 1);
  }, []);

  return { library, loading, failed, retry };
}
