import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { format, parseISO } from 'date-fns';
import { db } from '../db/schema';
import type { Budget } from '../db/hooks';
import { itemReport, periodWeeks, type ItemRow } from '../lib/items';
import { formatAmount } from '../lib/money';
import { periodLabel, todayISO } from '../lib/period';
import { NeuCard } from '../components/ui';

/** week = index into periodWeeks, or 'month' */
export interface ReportRef { periodId: number; week: number | 'month' }

const day = (d: string) => format(parseISO(d), 'MMM d');

export const reportSentence = (r: ItemRow, cur: string) =>
  `You bought ${r.name} ${r.count} time${r.count === 1 ? '' : 's'} and it cost ${r.estimated ? '≈' : ''}${formatAmount(r.total)} ${cur}.`;

/** Rows for one week or a whole period. */
function useReport(ref: ReportRef | null) {
  return useLiveQuery(async () => {
    if (!ref) return null;
    const p = await db.periods.get(ref.periodId);
    if (!p) return null;
    const weeks = periodWeeks(p.startDate, p.endDate);
    const w = ref.week === 'month' ? null : weeks[ref.week];
    const exps = await db.expenses.where('periodId').equals(p.id!).toArray();
    const rows = itemReport(w ? exps.filter((e) => e.date >= w.start && e.date <= w.end) : exps);
    const label = w ? `Week ${(ref.week as number) + 1} (${day(w.start)} – ${day(w.end)})` : `${periodLabel(p.startDate)} (whole month)`;
    return { period: p, weeks, rows, label };
  }, [ref?.periodId, ref?.week]);
}

/** The most recently finished report: last week of this period, or last month in week 1. */
export function useReadyReport(budget: Budget) {
  const { period } = budget;
  const today = todayISO();
  const idx = periodWeeks(period.startDate, period.endDate).findIndex((w) => today >= w.start && today <= w.end);
  const prevId = useLiveQuery(async () => {
    const prev = (await db.periods.orderBy('startDate').toArray()).filter((p) => p.startDate < period.startDate).pop();
    return prev?.id ?? null;
  }, [period.startDate]);
  const ref: ReportRef | null = idx > 0 ? { periodId: period.id!, week: idx - 1 } : prevId ? { periodId: prevId, week: 'month' } : null;
  const report = useReport(ref);
  return ref && report ? { ref, key: `${ref.periodId}-${ref.week}`, ...report } : null;
}

const SEEN = '7isab:seenReport';
export const getSeenReport = () => { try { return localStorage.getItem(SEEN); } catch { return null; } };
export const setSeenReport = (k: string) => { try { localStorage.setItem(SEEN, k); } catch { /* banner just shows again */ } };

export function ItemsReport({ budget, initial }: { budget: Budget; initial?: ReportRef }) {
  const cur = budget.settings.currency;
  const [ref, setRef] = useState<ReportRef>(initial ?? { periodId: budget.period.id!, week: 'month' });
  const periods = useLiveQuery(() => db.periods.orderBy('startDate').reverse().toArray()) ?? [];
  const report = useReport(ref);

  return (
    <section aria-label="What you bought">
      <h2 className="section-title" style={{ margin: '24px 0 12px' }}>What you bought</h2>
      <div style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
        <select aria-label="Month" value={ref.periodId} onChange={(e) => setRef({ periodId: Number(e.target.value), week: 'month' })}>
          {periods.map((p) => <option key={p.id} value={p.id}>{periodLabel(p.startDate)} {p.startDate.slice(0, 4)}</option>)}
        </select>
        <select aria-label="Range" value={String(ref.week)} onChange={(e) => setRef({ ...ref, week: e.target.value === 'month' ? 'month' : Number(e.target.value) })}>
          <option value="month">Whole month</option>
          {report?.weeks.map((w, i) => <option key={w.start} value={i}>Week {i + 1} ({day(w.start)} – {day(w.end)})</option>)}
        </select>
      </div>
      <NeuCard>
        {!report || report.rows.length === 0 ? (
          <p className="empty">No items yet. Write what you bought in the expense note, e.g. “لبن بودرة 120، عيش 20”.</p>
        ) : (
          <table className="compare">
            <thead><tr><th scope="col">{report.label}</th><th scope="col">Times</th><th scope="col">Cost</th></tr></thead>
            <tbody>
              {report.rows.map((r) => (
                <tr key={r.name}>
                  <td dir="auto">{r.name}</td>
                  <td>{r.count}×</td>
                  <td>{r.estimated ? '≈' : ''}{formatAmount(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {report?.rows.some((r) => r.estimated) && (
          <p className="small muted" style={{ marginTop: 8 }}>≈ = one expense held several items without prices, so its cost was split evenly. Add a price after each item for exact totals.</p>
        )}
        {report && report.rows.length > 0 && <p className="small muted" style={{ marginTop: 4 }}>Total {cur}. Similar spellings are grouped together.</p>}
      </NeuCard>
    </section>
  );
}
