import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { itemReport, matches, pickedNote, type ItemRow, type Picked } from '../lib/items';
import { createPortal } from 'react-dom';
import { IconCheck, IconList, IconPlus, IconSearch, IconX } from '@tabler/icons-react';
import type { Budget } from '../db/hooks';
import { getLastEnvelope, setLastEnvelope } from '../db/hooks';
import { addExpense, addExpenseWithTransfer, assignToEnvelope, updateExpense } from '../db/actions';
import { formatAmount, formatMoney, toInput, toMinor } from '../lib/money';
import { todayISO } from '../lib/period';
import type { Expense } from '../lib/types';
import { BottomSheet } from '../components/BottomSheet';
import { evalAmount, Keypad } from '../components/Keypad';
import { Chip, Field, NeuButton } from '../components/ui';

export function AddExpense({ budget, initial, onClose }: { budget: Budget; initial: { envelopeId?: number; expense?: Expense }; onClose: () => void }) {
  const { envelopes, byId, period, settings } = budget;
  const editing = initial.expense;
  const firstFlexible = envelopes.find((v) => v.env.type === 'flexible' && !v.env.isSavings) ?? envelopes[0];
  const last = getLastEnvelope();
  const [envelopeId, setEnvelopeId] = useState<number>(
    editing?.envelopeId ?? initial.envelopeId ?? (last && byId.has(last) ? last : firstFlexible.env.id!),
  );
  const [amount, setAmount] = useState(editing ? toInput(editing.amount) : '');
  const [note, setNote] = useState(editing?.note ?? '');
  const [picked, setPicked] = useState<Picked[]>([]);
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  // Everything you've bought with a known price, most bought first (from recent expenses).
  const items = useLiveQuery(async () =>
    itemReport(await db.expenses.orderBy('date').reverse().limit(1000).toArray()).filter((r) => r.last), []) ?? [];
  const found = query.trim() ? items.filter((r) => matches(r.name, query)) : [];
  // Tapped items keep their own prices; the keypad is only for anything extra on top.
  const tap = (name: string, price: number) => setPicked((p) => [...p, { name, price }]);
  const [editIdx, setEditIdx] = useState<number | null>(null);
  const today = todayISO();
  const [date, setDate] = useState(editing?.date ?? (today < period.startDate ? period.startDate : today));
  const [stage, setStage] = useState<'form' | 'overdraw' | 'done'>('form');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const cur = settings.currency;
  const itemsTotal = picked.reduce((a, p) => a + p.price, 0);
  const typed = evalAmount(amount) ?? 0;
  const minor = itemsTotal + typed;
  const isSum = /[+−]/.test(amount);
  const view = byId.get(envelopeId)!;
  // When editing within the same envelope, the old amount is already counted as spent.
  const room = view.stats.remaining + (editing && editing.envelopeId === envelopeId ? editing.amount : 0);
  const shortfall = minor - Math.max(0, room);
  const donors = envelopes
    .filter((v) => v.env.id !== envelopeId && v.stats.remaining >= shortfall && !(v.env.type === 'fixed' && !v.paid))
    .sort((a, b) => b.stats.remaining - a.stats.remaining);

  const fullNote = [pickedNote(picked), note.trim()].filter(Boolean).join('، ');
  const record = { periodId: period.id!, envelopeId, amount: minor, note: fullNote || undefined, date };

  const done = () => {
    setLastEnvelope(envelopeId);
    setStage('done');
    setTimeout(onClose, 650);
  };

  const save = async (opts?: { from?: number; force?: boolean; assign?: boolean }) => {
    if (minor <= 0 || busy) return;
    if (!opts && shortfall > 0) return setStage('overdraw');
    setBusy(true);
    setError('');
    try {
      if (opts?.assign) await assignToEnvelope(envelopeId, shortfall);
      if (opts?.from) {
        await addExpenseWithTransfer(record, opts.from, shortfall); // only offered for new expenses
      } else if (editing) {
        await updateExpense(editing.id!, record);
      } else {
        await addExpense(record);
      }
      done();
    } catch (e) {
      setError(`Couldn't save: ${(e as Error).message}. Reload the app and try again.`);
    } finally {
      setBusy(false);
    }
  };

  if (stage === 'done') {
    return createPortal(
      <div className="success" role="status" aria-label="Saved"><div className="success-badge"><IconCheck size={48} stroke={2.25} /></div></div>,
      document.body,
    );
  }

  return (
    <BottomSheet open onClose={onClose} title={editing ? 'Edit expense' : 'Add expense'}>
      {stage === 'form' ? (
        <>
          {picked.length > 0 ? (
            <div className="amount-display" aria-live="polite" aria-label={`Total ${minor / 100} ${cur}`}>
              <span className="cur">{cur}</span>{formatAmount(minor)}
              <span className="sum">Items {formatAmount(itemsTotal)} + typed {amount || '0'}<span className="caret" style={{ height: 14, verticalAlign: -2 }} aria-hidden /></span>
            </div>
          ) : (
            <div className="amount-display" aria-live="polite" aria-label={`Amount ${isSum ? `${amount} = ${minor / 100}` : amount || 0} ${cur}`}>
              <span className="cur">{cur}</span>{amount || <span style={{ color: 'var(--green-300)' }}>0</span>}<span className="caret" aria-hidden />
              {isSum && <span className="sum">= {formatMoney(minor, cur)}</span>}
            </div>
          )}
          <p className="small muted" style={{ textAlign: 'center' }}>
            {view.env.name}: {formatMoney(Math.max(0, room), cur)} left
          </p>

          <div className="picker" role="radiogroup" aria-label="Envelope">
            {envelopes.map((v) => (
              <Chip key={v.env.id} icon={v.env.icon} label={v.env.name} active={v.env.id === envelopeId} onClick={() => setEnvelopeId(v.env.id!)} />
            ))}
          </div>

          <div style={{ display: 'flex', gap: 10 }}>
            <input aria-label="Note" placeholder={picked.length ? "Anything else? (optional)" : "What? e.g. لبن 60، عيش 20"} dir="auto" value={note} maxLength={80} onChange={(e) => setNote(e.target.value)} />
            <input aria-label="Date" type="date" value={date} min={period.startDate} max={period.endDate} style={{ width: 150 }}
              onChange={(e) => e.target.value && setDate(e.target.value)} />
          </div>

          {items.length > 0 && (
            <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
              <div style={{ position: 'relative', flex: 1 }}>
                <IconSearch size={16} stroke={1.75} color="var(--green-500)" style={{ position: 'absolute', insetInlineStart: 12, top: '50%', transform: 'translateY(-50%)' }} aria-hidden />
                <input aria-label="Search what you bought" placeholder="Search items… ابحث" dir="auto" value={query} style={{ paddingInlineStart: 34 }}
                  onChange={(e) => setQuery(e.target.value)} />
              </div>
              <button type="button" className="raised pressable icon-btn" aria-label={`Show all ${items.length} items`} onClick={() => setShowAll(true)}>
                <IconList size={18} stroke={1.75} />
              </button>
            </div>
          )}
          {query.trim() && (
            <div className="inset item-results">
              <ItemRows rows={found} picked={picked} onTap={(r) => { tap(r.name, r.last!); setQuery(''); }} />
              <button type="button" className="item-row" dir="auto" onClick={() => { setNote((n) => [n.trim(), query.trim()].filter(Boolean).join('، ')); setQuery(''); }}>
                <span><IconPlus size={14} stroke={2} /> Add “{query.trim()}” to the note</span>
              </button>
            </div>
          )}
          {picked.length > 0 && (
            <div className="picked" aria-label="Items in this expense (tap to edit)">
              {picked.map((p, i) => (
                <button key={i} type="button" className="raised pressable picked-chip" dir="auto" onClick={() => setEditIdx(i)}>
                  {p.name} <b>{formatAmount(p.price)}</b>
                </button>
              ))}
              <button type="button" className="picked-chip" aria-label="Remove all items" onClick={() => setPicked([])}>
                <IconX size={16} stroke={1.75} color="var(--green-500)" />
              </button>
            </div>
          )}
          {editIdx !== null && picked[editIdx] && (
            <EditItemSheet item={picked[editIdx]} cur={cur} onClose={() => setEditIdx(null)}
              onSave={(it) => setPicked((ps) => ps.map((p, i) => (i === editIdx ? it : p)))}
              onRemove={() => setPicked((ps) => ps.filter((_, i) => i !== editIdx))} />
          )}

          <Keypad value={amount} onChange={setAmount} />
          <BottomSheet open={showAll} onClose={() => setShowAll(false)} title="All items">
            <div className="item-results all">
              <ItemRows rows={items} picked={picked} onTap={(r) => tap(r.name, r.last!)} />
            </div>
            <p className="small muted" dir="auto" style={{ margin: '10px 0' }}>{picked.length ? `${picked.length} item${picked.length === 1 ? '' : 's'} = ${formatMoney(itemsTotal, cur)}` : 'Tap everything you bought.'}</p>
            <NeuButton primary block onClick={() => setShowAll(false)}>Done</NeuButton>
          </BottomSheet>
          {error && <p className="error" role="alert" style={{ marginTop: 12 }}>{error}</p>}
          <div style={{ marginTop: 16 }}>
            <NeuButton primary block disabled={minor <= 0 || busy} onClick={() => save()}>{editing ? 'Save changes' : 'Save expense'}</NeuButton>
          </div>
        </>
      ) : (
        <>
          <p style={{ fontSize: 15, lineHeight: 1.45 }}>
            This puts <b>{view.env.name}</b> {formatMoney(shortfall, cur)} over its limit.
            {budget.unassigned >= shortfall || donors.length > 0 ? ' Cover it instead?' : ' No other envelope or unassigned money can cover it.'}
          </p>
          {/* Moving money for an edited expense is done separately via Move money; only new expenses offer it inline. */}
          {budget.unassigned >= shortfall && (
            <div style={{ marginTop: 16 }}>
              <NeuButton primary block disabled={busy} onClick={() => save({ assign: true })}>
                Use {formatMoney(shortfall, cur)} of unassigned money ({formatMoney(budget.unassigned, cur)} left)
              </NeuButton>
            </div>
          )}
          {!editing && donors.length > 0 && (
            <div className="stack" style={{ marginTop: 16 }}>
              {donors.slice(0, 3).map((d, i) => (
                <NeuButton key={d.env.id} primary={i === 0 && budget.unassigned < shortfall} block disabled={busy} onClick={() => save({ from: d.env.id })}>
                  Move {formatMoney(shortfall, cur)} from {d.env.name} ({formatMoney(d.stats.remaining, cur)} left)
                </NeuButton>
              ))}
            </div>
          )}
          {error && <p className="error" role="alert" style={{ marginTop: 12 }}>{error}</p>}
          <div className="sheet-actions">
            <NeuButton block onClick={() => setStage('form')}>Back</NeuButton>
            <NeuButton block danger disabled={busy} onClick={() => save({ force: true })}>Spend anyway</NeuButton>
          </div>
        </>
      )}
    </BottomSheet>
  );
}

/** Tappable item list: name, last price, and how many times it's in this expense. */
function ItemRows({ rows, picked, onTap }: { rows: ItemRow[]; picked: Picked[]; onTap: (r: ItemRow) => void }) {
  return (
    <>
      {rows.map((r) => {
        const n = picked.filter((p) => p.name === r.name).length;
        return (
          <button key={r.name} type="button" className="item-row" dir="auto" onClick={() => onTap(r)}>
            <span>{r.name}{n > 0 && <b> ×{n}</b>}</span>
            <span className="muted">{toInput(r.last!)}</span>
          </button>
        );
      })}
    </>
  );
}

/** Change one tapped item's name or price, or remove it. */
function EditItemSheet({ item, cur, onSave, onRemove, onClose }: { item: Picked; cur: string; onSave: (p: Picked) => void; onRemove: () => void; onClose: () => void }) {
  const [name, setName] = useState(item.name);
  const [price, setPrice] = useState(toInput(item.price));
  const minor = toMinor(price);
  const ok = name.trim().length > 0 && minor !== null && minor > 0;
  return (
    <BottomSheet open onClose={onClose} title="Edit item">
      <div className="stack">
        <Field label="Name"><input dir="auto" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={`Price (${cur})`}>
          <input inputMode="decimal" value={price} autoFocus onFocus={(e) => e.target.select()} onChange={(e) => setPrice(e.target.value.replace(/[^\d.,]/g, ''))} />
        </Field>
        <div className="sheet-actions">
          <NeuButton block danger onClick={() => { onRemove(); onClose(); }}>Remove</NeuButton>
          <NeuButton primary block disabled={!ok} onClick={() => { onSave({ name: name.trim(), price: minor! }); onClose(); }}>Save</NeuButton>
        </div>
      </div>
    </BottomSheet>
  );
}
