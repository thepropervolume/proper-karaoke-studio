/* This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. */
import { useId } from 'react';

export function HelpTip({ label, children, symbol = '?' }: { label: string; children: string; symbol?: '?' | 'i' }) {
  const id = useId();
  return <span className="help-tip">
    <button type="button" className="help-trigger" aria-label={'About ' + label} aria-describedby={id} data-tip={children}>{symbol}</button>
    <span id={id} hidden>{children}</span>
  </span>;
}
