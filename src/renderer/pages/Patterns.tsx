import { useState } from 'react';
import { invoke } from '../api';
import { Card, Switch, usePolled } from '../components/common';
import { useT } from '../i18n';
import type { Habit, HabitChoice, Settings, UsageDay } from '../../shared/types';
import './patterns.css';

const H = 3_600_000;
function level(ms: number) {
  return ms === 0 ? 0 : ms < H ? 1 : ms < 3 * H ? 2 : ms < 6 * H ? 3 : 4;
}

function Calendar({ year, days }: { year: number; days: UsageDay[] }) {
  const { t, lang } = useT();
  const [selected, select] = useState<number>();
  const dateFmt = new Intl.DateTimeFormat(lang, {weekday:'long', month:'long', day:'numeric', year:'numeric'});
  const monthFmt = new Intl.DateTimeFormat(lang, {month:'short'});
  const weekFmt = new Intl.DateTimeFormat(lang, {weekday:'short'});
  const duration = (ms: number) => ms > 0 && ms < 60000 ? t('pat.short') : t('pat.duration', { h: Math.floor(ms / H), m: Math.floor(ms / 60000) % 60 });
  const offset = (new Date(year, 0, 1).getDay() + 6) % 7;
  const weeks = Math.ceil((offset + (new Date(year, 1, 29).getMonth() === 1 ? 366 : 365)) / 7);
  const total = days.reduce((n, d) => n + d.ms, 0);
  const active = days.filter(d => d.ms > 0).length;
  const peak = days.reduce<UsageDay | undefined>((a,b) => !a || b.ms > a.ms ? b : a, undefined);
  const current = days.find(d => d.date === selected) ?? days.at(-1);
  const monthSlots: number[] = [];
  for (let m = 0, i = offset; m < 12; i += new Date(year, m + 1, 0).getDate(), m++) monthSlots.push(Math.floor(i / 7));
  const details = (day: UsageDay) => dateFmt.format(day.date) + ' · ' + (day.ms > 0 ? duration(day.ms) : t('pat.none'));
  return <Card className="pattern-map">
    <div className="pattern-stats">
      <div>{t('pat.total')}<strong>{duration(total)}</strong></div>
      <div>{t('pat.active')}<strong>{active}</strong></div>
      <div>{t('pat.peak')}<strong>{peak?.ms ? new Date(peak.date).toLocaleDateString(lang, {day:'numeric',month:'short'}) + ' · ' + duration(peak.ms) : '—'}</strong></div>
    </div>
    <div className="map-scroll">
      <div className="map-grid" style={{ gridTemplateColumns: 'max-content repeat(' + weeks + ', minmax(0, 1fr))' }}>
        {monthSlots.map((slot,m) => <span className="map-month" key={m} style={{gridColumn: (slot+2) + ' / span 4', gridRow: 1}}>{monthFmt.format(new Date(year,m,1))}</span>)}
        {[0,2,4,6].map(d => <span key={d} style={{gridColumn:1, gridRow:d+2}}>{weekFmt.format(new Date(2024,0,d+1))}</span>)}
        {days.map((day, i) => <button key={day.date} className="heat-cell" data-level={level(day.ms)}
          title={details(day)} aria-label={details(day)} aria-pressed={day === current}
          onFocus={() => select(day.date)} onMouseEnter={() => select(day.date)} onClick={() => select(day.date)}
          tabIndex={day === current ? 0 : -1}
          onKeyDown={e => {
            const x = lang === 'ar' ? -7 : 7;
            const move = ({ArrowRight:x,ArrowLeft:-x,ArrowDown:1,ArrowUp:-1} as Record<string,number>)[e.key];
            if (move) {
              e.preventDefault();
              const cell = e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button')[i+move];
              cell?.focus();
            }
          }}
          style={{gridColumn:Math.floor((i+offset)/7)+2,gridRow:(i+offset)%7+2}} />)}
      </div>
    </div>
    <div className="map-footer">
      <strong>{current ? details(current) : t('pat.none')}</strong>
      <div className="map-legend">{t('pat.less')}{[0,1,2,3,4].map(n => <i key={n} className="heat-cell" data-level={n} />)}{t('pat.more')}</div>
    </div>
  </Card>;
}

export function Patterns({settings, refresh}: {settings: Settings; refresh: () => void}) {
  const { t } = useT();
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [bump, reload] = useState(0);
  const [failed, fail] = useState(false);
  const usage = usePolled(async () => ({year, days: await invoke('patterns:year', {year})}), [year], 120000);
  const habits = usePolled(() => invoke('patterns:habits'), [bump,settings.trackWebsites], 60000);
  const choose = async (h: Habit, choice: HabitChoice) => {
    fail(false);
    try {
      await invoke('patterns:choose', { target: h.target, id: h.id, choice });
      reload(n => n+1);
    } catch { fail(true); }
  };
  const alerts = async (v: boolean) => {
    fail(false);
    try { await invoke('settings:update', {habitAlerts:v}); refresh(); } catch { fail(true); }
  };
  return <section className="patterns">
    <div className="page-head">
      <div><h1 className="page-title">{t('pat.year')}</h1><div className="page-sub">{t('pat.subtitle')}</div></div>
      <select aria-label={t('pat.year')} value={year} onChange={e => setYear(Number(e.target.value))}>
        {Array.from({length:thisYear-1969},(_,i) => <option key={i}>{thisYear-i}</option>)}
      </select>
    </div>
    {usage?.year === year ? <Calendar key={year} year={year} days={usage.days} /> : <p>…</p>}
    <Card className="habit-card">
      <h2>{t('pat.habits')}</h2>
      <p>{t('pat.explain')}</p>
      <div className="habit-alerts">
        <div><strong>{t('pat.alerts')}</strong><p>{t('pat.rule')}</p></div>
        <Switch checked={settings.habitAlerts} ariaLabel={t('pat.alerts')} onChange={v => void alerts(v)} />
      </div>
      {failed && <p role="alert">{t('pat.error')}</p>}
      {!habits ? '…' : !habits.length ? <p className="pattern-empty">{t('pat.empty')}</p> :
        habits.map(h => <div className="habit-row" key={h.target+h.id}>
          <div><strong dir="auto">{h.name}</strong>
          <p>{t('pat.history',{days:h.days, avg:Math.round(h.baseline/60000), today:Math.round(h.today/60000)})}</p>
          {settings.habitAlerts && h.choice === 'reduce' && <p>{h.days >= 3 ? t('pat.threshold',{n:Math.ceil(h.threshold/60000)}) : t('pat.empty')}</p>}</div>
          <div className="habit-vote" role="group" aria-label={h.name}>
            {(['reduce','fine','unset'] as const).map(c => <button key={c} className="btn" data-choice={c}
              aria-pressed={c===h.choice} onClick={() => void choose(h,c)}>{t('pat.'+c)}</button>)}
          </div>
        </div>)}
    </Card>
  </section>;
}
