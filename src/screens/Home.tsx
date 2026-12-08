import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconBell, IconCheck, IconCloudUpload, IconMenu2, IconPlus } from '@tabler/icons-react';
import { useOpenAddExpense } from '../App';
import type { Budget, EnvelopeView } from '../db/hooks';
import { formatAmount, formatMoney } from '../lib/money';
import { periodLabel } from '../lib/period';
import { isRed } from '../lib/alerts';
import { unassigned } from '../lib/budget';
import { AlertBanner, Chip, IconButton, NeuButton, ProgressBar } from '../components/ui';
import { BottomSheet } from '../components/BottomSheet';
import { EnvIcon } from '../components/icons';
import { SavingsSheet } from './SavingsSheet';
import { getSeenReport, reportSentence, setSeenReport, useReadyReport } from './ItemsReport';

const BACKUP_EVERY_MS = 30 * 864e5;

export function Home({ budget }: { budget: Budget }) {
  const nav = useNavigate();
  const openAdd = useOpenAddExpense();
  const [showAlerts, setShowAlerts] = useState(false);
  const [savingsSheet, setSavingsSheet] = useState<'add' | 'take' | null>(null);
  const { settings, period, envelopes, alerts, daysLeft, allowance, spentToday, leftToday, totalLeft, totalBudget, fixedReserved } = budget;
  const overToday = leftToday < 0;
  const go = (id?: number) => nav(id ? `/envelope/${id}` : '/history');
  const cur = settings.currency;
  const spendable = envelopes.filter((v) => !v.env.isSavings);
  const top = alerts[0];
  const over = unassigned(period.income + period.carryover, envelopes.map((v) => v.env));
  const free = over < 0 ? over : budget.unassigned;
  const ready = useReadyReport(budget);
  const [seen, setSeen] = useState(getSeenReport);
  const backupDue = !settings.lastBackupAt || Date.now() - Date.parse(settings.lastBackupAt) > BACKUP_EVERY_MS;

  return (
    <main className="screen">
      <header className="row">
        <IconButton label="Settings" onClick={() => nav('/settings')}><IconMenu2 size={18} stroke={1.75} /></IconButton>
        <span className="header-title">7isab</span>
        <IconButton label={alerts.length ? `${alerts.length} alerts` : 'No alerts'} dot={alerts.length > 0} onClick={() => setShowAlerts(true)}>
          <IconBell size={18} stroke={1.75} />
        </IconButton>
      </header>

      <section className="raised hero" aria-label="Safe to spend today">
        <div className="row">
          <p style={{ fontSize: 12, color: 'var(--green-500)' }}>{periodLabel(period.startDate)} · {daysLeft} day{daysLeft === 1 ? '' : 's'} left</p>
          <button type="button" className="small" style={{ minHeight: 44, padding: '0 4px', color: 'var(--green-700)', fontWeight: 600 }} onClick={() => nav('/new-month')}>Money arrived?</button>
        </div>
        <p style={{ fontSize: 13, color: 'var(--green-700)', marginTop: 8 }}>Safe to spend today</p>
        <p className="hero-amount" style={{ color: overToday ? 'var(--red-text)' : undefined }}>{formatMoney(Math.max(0, leftToday), cur)}</p>
        <div style={{ marginTop: 12 }}><ProgressBar value={allowance > 0 ? spentToday / allowance : spentToday > 0 ? 1 : 0} height={10} warn={overToday} /></div>
        <p style={{ fontSize: 12, marginTop: 8, color: overToday ? 'var(--red-text-2)' : 'var(--green-500)', fontWeight: overToday ? 600 : 400 }}>
          {overToday
            ? `${formatAmount(-leftToday)} over today's ${formatAmount(allowance)}`
            : spentToday > 0 ? `Spent ${formatAmount(spentToday)} of ${formatAmount(allowance)} today` : `Resets tomorrow based on what's left`}
        </p>
        <div className="hero-split">
          <span><b>{formatAmount(totalLeft)}</b> left of {formatAmount(totalBudget)} this month</span>
          {fixedReserved > 0 && <span>incl. {formatAmount(fixedReserved)} set aside for {envelopes.filter((v) => v.env.type === 'fixed' && !v.paid).map((v) => v.env.name).join(' & ')}</span>}
        </div>
      </section>

      {top && <AlertBanner onClick={() => go(top.envelopeId)}>{top.message}</AlertBanner>}

      {free !== 0 && (
        <button type="button" className="raised pressable card" style={{ width: '100%', marginTop: 16, textAlign: 'left', fontSize: 13 }} onClick={() => nav('/plan')}>
          <b>{free > 0 ? `${formatMoney(free, cur)} not assigned yet.` : `Your envelopes are ${formatMoney(-free, cur)} more than your income.`}</b>
          <span className="muted">{free > 0 ? ' Still spendable: overspends draw from it. Tap to assign.' : ' Tap to fix your plan.'}</span>
        </button>
      )}

      {ready && ready.rows.length > 0 && seen !== ready.key && (
        <button type="button" className="raised pressable card" style={{ width: '100%', marginTop: 16, textAlign: 'left', fontSize: 13 }}
          onClick={() => { setSeenReport(ready.key); setSeen(ready.key); nav('/insights', { state: { report: ready.ref } }); }}>
          <b>{ready.label} report is ready.</b> <span className="muted" dir="auto">{reportSentence(ready.rows[0], cur)} Tap for the full list.</span>
        </button>
      )}

      {backupDue && (
        <button type="button" className="raised pressable card" style={{ width: '100%', marginTop: 16, display: 'flex', gap: 10, alignItems: 'center', textAlign: 'left', fontSize: 13 }} onClick={() => nav('/settings')}>
          <IconCloudUpload size={20} stroke={1.75} color="var(--green-700)" />
          <span><b>Back up your data.</b> <span className="muted">iPhone may clear app storage if unused. Export a backup monthly.</span></span>
        </button>
      )}

      <nav className="chips" aria-label="Envelopes">
        {spendable.map((v) => (
          <Chip key={v.env.id} icon={v.env.icon} label={v.env.name} warn={isRed(v.status)} onClick={() => nav(`/envelope/${v.env.id}`)} />
        ))}
      </nav>

      <div className="row" style={{ margin: '6px 0 4px' }}>
        <h2 className="section-title">Envelopes</h2>
        <button type="button" className="small muted" style={{ minHeight: 44, padding: '0 4px' }} onClick={() => nav('/plan')}>Edit plan</button>
      </div>

      {spendable.map((v) => <EnvelopeCard key={v.env.id} v={v} onClick={() => nav(`/envelope/${v.env.id}`)} />)}

      <h2 className="section-title" style={{ margin: '18px 0 8px' }}>Savings</h2>
      <div className="raised card">
        <button type="button" className="row" style={{ width: '100%', minHeight: 44 }} disabled={!budget.savings} onClick={() => nav(`/envelope/${budget.savings!.env.id}`)}>
          <span className="env-name"><EnvIcon name="pig-money" size={16} color="var(--green-500)" />Saved</span>
          <b>{formatMoney(Math.max(0, budget.savings?.stats.remaining ?? 0), cur)}</b>
        </button>
        <div className="sheet-actions" style={{ marginTop: 8 }}>
          <NeuButton block onClick={() => setSavingsSheet('add')}>Put in</NeuButton>
          <NeuButton block disabled={!budget.savings || budget.savings.stats.remaining <= 0} onClick={() => setSavingsSheet('take')}>Take out</NeuButton>
        </div>
      </div>
      {savingsSheet && <SavingsSheet budget={budget} initial={savingsSheet} onClose={() => setSavingsSheet(null)} />}

      <div className="cta-wrap">
        <NeuButton primary block className="cta" onClick={() => openAdd()}><IconPlus size={18} stroke={2} /> Add expense</NeuButton>
      </div>

      <BottomSheet open={showAlerts} onClose={() => setShowAlerts(false)} title="Alerts">
        {alerts.length === 0 ? <p className="empty">All envelopes are on track.</p> : alerts.map((a) => (
          <AlertBanner key={a.message} onClick={() => { setShowAlerts(false); go(a.envelopeId); }}>{a.message}</AlertBanner>
        ))}
      </BottomSheet>
    </main>
  );
}

export function EnvelopeCard({ v, onClick }: { v: EnvelopeView; onClick?: () => void }) {
  const red = isRed(v.status);
  const { remaining } = v.stats;
  const label = v.paid ? 'Paid' : remaining < 0 ? `${formatAmount(-remaining)} over` : `${formatAmount(remaining)} left`;
  return (
    <button type="button" className={`raised env pressable ${red ? 'card warn' : ''}`} onClick={onClick}>
      <div className="row">
        <span className="env-name" style={{ color: red ? 'var(--red-text)' : undefined }}>
          <EnvIcon name={v.env.icon} size={16} color={red ? 'var(--red-600)' : 'var(--green-500)'} />{v.env.name}
        </span>
        <span style={{ color: red ? 'var(--red-text-2)' : 'var(--green-500)', fontWeight: red ? 600 : 400, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {label}{v.paid && <IconCheck size={14} stroke={2} />}
        </span>
      </div>
      <ProgressBar value={v.paid ? 1 : v.stats.used} warn={red} />
    </button>
  );
}
