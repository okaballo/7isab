import { useState } from 'react';
import type { Budget } from '../db/hooks';
import { changeSavings } from '../db/actions';
import { formatMoney, toMinor } from '../lib/money';
import { BottomSheet } from '../components/BottomSheet';
import { Field, NeuButton, Segmented } from '../components/ui';

type Source = 'month' | 'outside';

/** Put money into savings (from this month or from savings you already had) or take it back into this month. */
export function SavingsSheet({ budget, initial, onClose }: { budget: Budget; initial: 'add' | 'take'; onClose: () => void }) {
  const cur = budget.settings.currency;
  const [dir, setDir] = useState(initial);
  const [source, setSource] = useState<Source>('month');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const minor = toMinor(amount) ?? 0;
  const saved = Math.max(0, budget.savings?.stats.remaining ?? 0);
  const limit = dir === 'take' ? saved : source === 'month' ? budget.unassigned : Infinity;
  const tooMuch = minor > limit;

  const save = async () => {
    setBusy(true);
    try {
      await changeSavings(budget.period, dir === 'take' ? -minor : minor, dir === 'add' && source === 'outside');
      onClose();
    } catch (e) {
      setError(`Couldn't save: ${(e as Error).message}`);
      setBusy(false);
    }
  };

  return (
    <BottomSheet open onClose={onClose} title="Savings">
      <div className="stack">
        <Segmented label="Direction" value={dir} onChange={setDir}
          options={[{ value: 'add', label: 'Put in' }, { value: 'take', label: 'Take out' }]} />
        {dir === 'add' && (
          <Segmented label="Where the money comes from" value={source} onChange={setSource}
            options={[{ value: 'month', label: "This month's money" }, { value: 'outside', label: 'Already saved' }]} />
        )}
        <p className="small muted">
          {dir === 'take'
            ? `Goes back into this month as unassigned money you can spend. You have ${formatMoney(saved, cur)} saved.`
            : source === 'month'
              ? `Taken from your unassigned money (${formatMoney(budget.unassigned, cur)}). To save from an envelope, use Move money on the Savings page.`
              : "Money already in your savings account. It's added to your balance without touching this month's money."}
        </p>
        <Field label={`Amount (${cur})`}>
          <input inputMode="decimal" value={amount} placeholder="0" onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ''))} />
        </Field>
        {tooMuch && <p className="error">That's more than the {formatMoney(limit, cur)} available.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <NeuButton primary block disabled={minor <= 0 || tooMuch || busy} onClick={save}>
          {dir === 'take' ? 'Take out' : 'Put in savings'}
        </NeuButton>
      </div>
    </BottomSheet>
  );
}
