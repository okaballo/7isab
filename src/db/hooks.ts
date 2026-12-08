import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './schema';
import { envelopeStats, isPaid, isSpendable, sum, todayAllowance, unassigned, type EnvelopeStats } from '../lib/budget';
import { buildAlerts, envelopeStatus, type Alert, type Status } from '../lib/alerts';
import { daysLeft as calcDaysLeft, elapsedFraction, todayISO } from '../lib/period';
import { formatAmount } from '../lib/money';
import type { Envelope, Expense, Period, Settings, Transfer } from '../lib/types';

export function useSettings(): Settings | null | undefined {
  return useLiveQuery(async () => (await db.settings.get('singleton')) ?? null);
}

export function useActivePeriod(): Period | null | undefined {
  return useLiveQuery(async () => (await db.periods.where('status').equals('active').first()) ?? null);
}

export interface EnvelopeView {
  env: Envelope;
  stats: EnvelopeStats;
  status: Status;
  paid: boolean;
}

export interface Budget {
  settings: Settings;
  period: Period;
  envelopes: EnvelopeView[];
  byId: Map<number, EnvelopeView>;
  expenses: Expense[];
  transfers: Transfer[];
  daysLeft: number;
  elapsed: number;
  /** Safe amount for today, fixed at the start of the day. */
  allowance: number;
  spentToday: number;
  /** allowance − spentToday (negative = overspent today) */
  leftToday: number;
  /** Money still left across every envelope this period (your real balance for the plan). */
  totalLeft: number;
  /** income + carryover, minus what sits in savings */
  totalBudget: number;
  /** The savings envelope (a separate account), if there is one. Not part of this month's spending money. */
  savings?: EnvelopeView;
  /** Money not in any envelope yet (never negative here). Spendable: overspends can draw from it. */
  unassigned: number;
  /** Unpaid part of fixed envelopes (rent, bills): still yours, but set aside. */
  fixedReserved: number;
  alerts: Alert[];
}

/** Everything the active-period screens need, live from IndexedDB. undefined while loading, null when not set up. */
export function useBudget(): Budget | null | undefined {
  // Re-render when the app comes back to the foreground, so a new day gets a fresh allowance (and new period check).
  const [, setWake] = useState(0);
  useEffect(() => {
    const onShow = () => document.visibilityState === 'visible' && setWake((n) => n + 1);
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, []);
  const raw = useLiveQuery(async () => {
    const settings = await db.settings.get('singleton');
    const period = await db.periods.where('status').equals('active').first();
    if (!settings || !period) return null;
    const [envelopes, expenses, transfers] = await Promise.all([
      db.envelopes.where('periodId').equals(period.id!).sortBy('order'),
      db.expenses.where('periodId').equals(period.id!).toArray(),
      db.transfers.where('periodId').equals(period.id!).toArray(),
    ]);
    return { settings, period, envelopes, expenses, transfers };
  });

  return useMemo(() => {
    if (!raw) return raw;
    const { settings, period, envelopes, expenses, transfers } = raw;
    const today = todayISO();
    const daysLeft = calcDaysLeft(today, period.endDate);
    const elapsed = elapsedFraction(today, period.startDate, period.endDate);
    const views: EnvelopeView[] = envelopes.map((env) => {
      const stats = envelopeStats(env, expenses, transfers);
      return { env, stats, status: envelopeStatus(env, stats, elapsed), paid: isPaid(env, stats) };
    });
    const flex = views.filter((v) => isSpendable(v.env));
    const free = Math.max(0, unassigned(period.income + period.carryover, envelopes));
    const day = todayAllowance([...flex.map((v) => ({
      remaining: v.stats.remaining,
      spentToday: sum(expenses.filter((e) => e.envelopeId === v.env.id && e.date === today).map((e) => e.amount)),
    })), { remaining: free, spentToday: 0 }], daysLeft);
    const alerts = buildAlerts(views, daysLeft, elapsed);
    if (day.leftToday < 0) alerts.unshift({ status: 'over', message: `You spent ${formatAmount(-day.leftToday)} more than today's safe amount` });
    return {
      settings, period, expenses, transfers, daysLeft, elapsed, alerts, ...day,
      envelopes: views,
      byId: new Map(views.map((v) => [v.env.id!, v])),
      totalLeft: sum(views.filter((v) => !v.env.isSavings).map((v) => v.stats.remaining)) + free,
      savings: views.find((v) => v.env.isSavings),
      unassigned: free,
      totalBudget: period.income + period.carryover - (views.find((v) => v.env.isSavings)?.stats.available ?? 0),
      fixedReserved: sum(views.filter((v) => v.env.type === 'fixed').map((v) => Math.max(0, v.stats.remaining))),
    };
  }, [raw, todayISO()]); // todayISO in deps: a new day recomputes the allowance on the next render
}

const LAST_ENV = '7isab:lastEnvelope';
export const getLastEnvelope = () => {
  try { return Number(localStorage.getItem(LAST_ENV)) || null; } catch { return null; }
};
export const setLastEnvelope = (id: number) => {
  try { localStorage.setItem(LAST_ENV, String(id)); } catch { /* storage unavailable: preselect is a convenience */ }
};
