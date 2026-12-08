import { useState } from 'react';
import { addDays, format, parseISO } from 'date-fns';
import type { Budget } from '../db/hooks';
import { extendPeriod, startNewPeriod } from '../db/actions';
import { leftover, type RolloverMode } from '../lib/rollover';
import { envelopeStats } from '../lib/budget';
import { formatMoney, toInput, toMinor } from '../lib/money';
import { iso, periodLabel, todayISO } from '../lib/period';
import { Field, NeuButton, NeuCard, Segmented, TopBar } from '../components/ui';

/**
 * Start the next month on the day the money arrived.
 * Shown on launch once the active period has ended, or opened early from Home (`onDone` set, inside the router).
 */
export function NewPeriod({ budget, onDone }: { budget: Budget; onDone?: () => void }) {
  const { period, settings, envelopes } = budget;
  const cur = settings.currency;
  const today = todayISO();
  const overdue = today > period.endDate;
  const [income, setIncome] = useState(toInput(period.income));
  const [mode, setMode] = useState<RolloverMode>('savings');
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const minor = toMinor(income);
  // Same math as startNewPeriod: expenses from `date` on belong to the new month; unassigned money rolls too.
  const before = budget.expenses.filter((e) => e.date < date);
  const left = leftover(envelopes.map((v) => ({ env: v.env, remaining: envelopeStats(v.env, before, budget.transfers).remaining }))) + budget.unassigned;
  const minDate = iso(addDays(parseISO(period.startDate), 1));

  const start = async () => {
    setBusy(true);
    try {
      await startNewPeriod(minor!, mode, date);
      onDone?.();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <main className={`screen ${onDone ? '' : 'no-nav'}`}>
      {onDone ? <TopBar title="New month" /> : <h1 style={{ fontSize: 24, fontWeight: 600, marginTop: 12 }}>A new month?</h1>}
      <p className="muted" style={{ fontSize: 14, margin: '6px 0 18px' }}>
        {overdue
          ? `${periodLabel(period.startDate)} was planned to end on ${format(parseISO(period.endDate), 'MMM d')}. Did your money arrive?`
          : 'Money arrived early? Start the new month from that day, with last month\'s plan.'}
      </p>

      <div className="stack">
        <Field label="Day the money arrived" hint="Expenses you logged from this day on move to the new month.">
          <input type="date" value={date} min={minDate} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
        <Field label={`Money received (${cur})`} hint="Pre-filled with last month's amount.">
          <input inputMode="decimal" value={income} onChange={(e) => setIncome(e.target.value.replace(/[^\d.,]/g, ''))} />
        </Field>

        {left > 0 && (
          <NeuCard>
            <p style={{ fontSize: 15 }}>You have <b>{formatMoney(left, cur)}</b> left over. Nice!</p>
            <p className="small muted" style={{ margin: '4px 0 12px' }}>What should happen to it?</p>
            <Segmented label="Leftover money" value={mode} onChange={setMode}
              options={[{ value: 'savings', label: 'Move to Savings' }, { value: 'roll', label: 'Roll into envelopes' }]} />
          </NeuCard>
        )}

        {error && <p className="error" role="alert">{error}</p>}
        <NeuButton primary block disabled={!minor || busy || date < minDate || date > today} onClick={start}>
          Start the new month
        </NeuButton>
        {overdue && (
          <NeuButton block disabled={busy} onClick={() => extendPeriod(period)}>Not yet, keep {periodLabel(period.startDate)} open a week</NeuButton>
        )}
        {minor !== null && minor !== period.income && (
          <p className="small muted">The amount changed. The difference shows as unassigned money on the home screen.</p>
        )}
      </div>
    </main>
  );
}
