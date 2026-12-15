/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { useCallback, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { createProjectHistory } from '../domain/project-history';

type Options<T> = {
  track?: boolean;
  equals?: (left: T, right: T) => boolean;
};

export function useProjectHistory<T>(snapshot: T, restore: (snapshot: T) => void, {
  track = true, equals = Object.is,
}: Options<T> = {}) {
  const compare = useRef(equals);
  const restoreSnapshot = useRef(restore);
  const [history] = useState(() => createProjectHistory(snapshot, (left, right) => compare.current(left, right)));
  const [available, setAvailable] = useState({ canUndo: false, canRedo: false });
  const [, refresh] = useReducer((revision: number) => revision + 1, 0);
  const started = useRef(false);
  const pending = useRef<'reset' | 'replace' | undefined>(undefined);

  const publish = useCallback(() => {
    const { canUndo, canRedo } = history;
    setAvailable(current => current.canUndo === canUndo && current.canRedo === canRedo
      ? current : { canUndo, canRedo });
  }, [history]);

  // Capture a complete committed React update. An operation that changes cues
  // and their flags in the same batch needs a single undo step.
  useLayoutEffect(() => {
    compare.current = equals;
    restoreSnapshot.current = restore;
    if (!track) return;
    const operation = pending.current;
    const { canUndo, canRedo } = history;
    pending.current = undefined;
    if (!started.current || operation === 'reset') history.reset(snapshot);
    else if (operation === 'replace') history.replaceCurrent(snapshot);
    else history.record(snapshot);
    started.current = true;
    if (canUndo !== history.canUndo || canRedo !== history.canRedo) publish();
  });

  const reset = useCallback(() => {
    pending.current = 'reset';
    refresh();
  }, []);
  const withoutRecording = useCallback(() => {
    if (pending.current !== 'reset') pending.current = 'replace';
    refresh();
  }, []);
  const move = useCallback((direction: -1 | 1) => {
    if (!history.move(direction)) return false;
    restoreSnapshot.current(history.current);
    publish();
    return true;
  }, [history, publish]);
  const undo = useCallback(() => move(-1), [move]);
  const redo = useCallback(() => move(1), [move]);

  return { ...available, reset, withoutRecording, undo, redo, beginGroup: history.beginGroup, endGroup: history.endGroup };
}
