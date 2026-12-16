import { StudioIcon } from './StudioIcon';

export function FieldReset({ label, onClick, disabled }: { label: string; onClick(): void; disabled?: boolean }) {
  return <button type="button" className="field-reset reset-icon" aria-label={'Reset ' + label}
    data-tip="Restore the default value." disabled={disabled} onClick={onClick}><StudioIcon name="reset" /></button>;
}
