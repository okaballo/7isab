import { useEffect } from 'react';
import { IconBackspace } from '@tabler/icons-react';

import { toMinor } from '../lib/money';

const KEYS = ['1', '2', '3', '⌫', '4', '5', '6', '−', '7', '8', '9', '+', '.', '0', '='];
const OPS = ['+', '−'];

/** Sum an expression like "60+20−5" into minor units. null when empty/invalid or the total isn't positive. */
export function evalAmount(value: string): number | null {
  const terms = value.match(/[+−]?[^+−]+/g);
  if (!terms) return null;
  let total = 0;
  for (const t of terms) {
    const n = toMinor(t.replace(/^[+−]/, ''));
    if (n === null) return null;
    total += t.startsWith('−') ? -n : n;
  }
  return total > 0 ? total : null;
}

/** Apply one key: digits follow the old rules per number (max 2 decimals, 7 digits); + − chain numbers; = collapses to the total. */
export function pressKey(value: string, key: string): string {
  if (key === '⌫') return value.slice(0, -1);
  if (key === '=') {
    const t = evalAmount(value);
    return t === null ? value : String(t / 100);
  }
  const last = value.slice(-1);
  if (OPS.includes(key)) {
    if (!value) return value;
    return OPS.includes(last) ? value.slice(0, -1) + key : value.endsWith('.') ? value.slice(0, -1) + key : value + key;
  }
  const head = value.slice(0, value.length - (value.split(/[+−]/).pop() ?? '').length);
  const term = value.slice(head.length);
  return head + pressTerm(term, key);
}

function pressTerm(value: string, key: string): string {
  if (key === '.') return value.includes('.') ? value : (value || '0') + '.';
  const [int, dec] = value.split('.');
  if (dec !== undefined) return dec.length >= 2 ? value : value + key;
  if (int.length >= 7) return value;
  return int === '0' ? key : value + key;
}

/** Big numeric keypad. Also listens to a physical keyboard while mounted. */
export function Keypad({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const k = e.key === 'Backspace' ? '⌫' : e.key === ',' ? '.' : e.key === '-' ? '−' : e.key === 'Enter' ? '=' : e.key;
      if (KEYS.includes(k)) { e.preventDefault(); onChange(pressKey(value, k)); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [value, onChange]);

  return (
    <div className="keypad">
      {KEYS.map((k) => (
        <button key={k} type="button" className={`raised pressable key ${k === '=' ? 'key-wide' : ''} ${OPS.includes(k) || k === '=' ? 'key-op' : ''}`}
          aria-label={k === '⌫' ? 'Delete' : k === '−' ? 'Minus' : k === '+' ? 'Plus' : k === '=' ? 'Total' : k} onClick={() => onChange(pressKey(value, k))}>
          {k === '⌫' ? <IconBackspace size={22} stroke={1.75} /> : k}
        </button>
      ))}
    </div>
  );
}
