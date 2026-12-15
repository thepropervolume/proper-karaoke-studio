/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */

const projectHistoryLimit = 150;

/** Project snapshots hold immutable data references. The editor owns restoring them. */
export function createProjectHistory<T>(initial: T, equals: (left: T, right: T) => boolean = Object.is) {
  let entries = [initial];
  let cursor = 0;
  let grouping = false;
  let groupHasEntry = false;

  const endGroup = () => {
    grouping = false;
    groupHasEntry = false;
  };

  return {
    get current() { return entries[cursor]; },
    get canUndo() { return cursor > 0; },
    get canRedo() { return cursor < entries.length - 1; },
    record(snapshot: T) {
      if (equals(entries[cursor], snapshot)) return;
      if (groupHasEntry) {
        // If native text undo restores the input to its original value,
        // drop the now-empty project edit too.
        if (equals(entries[cursor - 1], snapshot)) {
          entries.pop();
          cursor--;
          groupHasEntry = false;
        } else entries[cursor] = snapshot;
        return;
      }
      entries.splice(cursor + 1);
      entries.push(snapshot);
      cursor++;
      if (entries.length > projectHistoryLimit) {
        entries.shift();
        cursor--;
      }
      groupHasEntry = grouping;
    },
    replaceCurrent(snapshot: T) {
      entries[cursor] = snapshot;
      groupHasEntry = false;
    },
    reset(snapshot: T) {
      entries = [snapshot];
      cursor = 0;
      endGroup();
    },
    move(direction: -1 | 1) {
      endGroup();
      const target = cursor + direction;
      if (target < 0 || target >= entries.length) return false;
      cursor = target;
      return true;
    },
    beginGroup() {
      grouping = true;
      groupHasEntry = false;
    },
    endGroup,
  };
}
