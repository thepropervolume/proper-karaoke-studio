/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { useEffect, useId, useRef, useState } from 'react';
import './word-edit-dialog.css';

type Props = {
  text: string;
  syllable?: boolean;
  returnFocus?: HTMLElement | null;
  onSave(text: string): void;
  onCancel(): void;
};

export function WordEditDialog({ text, syllable, returnFocus, onSave, onCancel }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const textbox = useRef<HTMLInputElement>(null);
  const heading = useId();
  const error = useId();
  const [value, setValue] = useState(() => text.trim());
  const label = syllable ? 'Syllable' : 'Word';
  const edited = value.trim();
  const hasSpaces = /\s/u.test(edited);

  useEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    textbox.current?.focus();
    textbox.current?.select();
    return () => {
      modal?.close();
      if (returnFocus) requestAnimationFrame(() => {
        if (returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
      });
    };
  }, [returnFocus]);

  return <dialog ref={dialog} className="settings-card word-edit-dialog" aria-labelledby={heading}
    onCancel={event => { event.preventDefault(); onCancel(); }} onKeyDown={event => event.stopPropagation()}>
    <h2 id={heading}>Edit {label}</h2>
    <form onSubmit={event => {
      event.preventDefault();
      if (edited && !hasSpaces) onSave(edited);
    }}>
      <label className="field-label">{label}
        <input ref={textbox} value={value} onChange={event => setValue(event.target.value)} required
          aria-invalid={hasSpaces || undefined} aria-describedby={hasSpaces ? error : undefined} />
      </label>
      {hasSpaces && <p id={error} className="error">Enter one {label.toLowerCase()}.</p>}
      <div className="row word-edit-actions">
        <button type="button" onClick={onCancel}>Cancel</button>
        <button className="primary" type="submit" disabled={!edited || hasSpaces}>Save</button>
      </div>
    </form>
  </dialog>;
}
