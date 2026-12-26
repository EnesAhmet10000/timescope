import type { Db } from './db';
import type { Habit, HabitChoice, Settings, TargetType, UsageDay } from '../shared/types';

const MIN = 60_000;
function midnight(ts: number, shift = 0): number {
  const d = new Date(ts);
  return +new Date(d.getFullYear(), d.getMonth(), d.getDate() + shift);
}

// Walk local calendar boundaries, including 23/25-hour days. Input is sorted
// by start. Count overlapping historical intervals only once.
interface Span { start_ts: number; end_ts: number }
function addDays(days: Map<number, number>, start: number, end: number): void {
  while (start < end) {
    const day = midnight(start);
    const stop = Math.min(end, midnight(day, 1));
    days.set(day, (days.get(day) ?? 0) + stop - start);
    start = stop;
  }
}

export function annualUsage(db: Db, year: number, now = Date.now()): UsageDay[] {
  const from = +new Date(year, 0, 1);
  const to = Math.min(now, +new Date(year + 1, 0, 1));
  const days = new Map<number, number>();
  for (let day = from; day < to; day = midnight(day, 1)) days.set(day, 0);
  let cursor = from;
  const rows = db.all<Span>(
    'SELECT start_ts, end_ts FROM sessions WHERE end_ts > ? AND start_ts < ? ORDER BY start_ts', [from, to]);
  for (const row of rows) {
    const end = Math.min(to, row.end_ts);
    addDays(days, Math.max(row.start_ts, cursor), end);
    cursor = Math.max(cursor, end);
  }
  return Array.from(days, ([date, ms]) => ({ date, ms }));
}

export function chooseHabit(db: Db, target: TargetType, id: number, choice: HabitChoice): void {
  if (choice === 'unset') {
    db.run("UPDATE habit_choices SET choice='unset' WHERE target=? AND target_id=?", [target, id]);
    return;
  }
  const table = target === 'app' ? 'apps' : 'domains';
  if (!db.get(`SELECT id FROM ${table} WHERE id=?`, [id])) throw new Error('Unknown habit');
  db.run(`INSERT INTO habit_choices(target,target_id,choice) VALUES (?,?,?)
    ON CONFLICT(target,target_id) DO UPDATE SET choice=excluded.choice`, [target, id, choice]);
}

export function habits(db: Db, settings: Settings, now: number): Habit[] {
  const today = midnight(now);
  const from = midnight(now, -14);
  const result: Habit[] = [];
  for (const target of ['app', 'domain'] as const) {
    if (target === 'domain' && !settings.trackWebsites) continue;
    const app = target === 'app';
    const rows = db.all<Span & {id: number; name: string; key: string; choice: HabitChoice | null}>(`
      SELECT a.id, ${app ? 'a.display_name' : 'a.domain'} AS name,
        ${app ? 'a.exe_name' : 'a.domain'} AS key, h.choice, s.start_ts, s.end_ts
      FROM ${app ? 'apps' : 'domains'} a
      LEFT JOIN habit_choices h ON h.target=? AND h.target_id=a.id
      LEFT JOIN ${app ? 'sessions' : 'web_sessions'} s ON s.${target}_id=a.id
        AND s.end_ts>? AND s.start_ts<?
      WHERE s.id IS NOT NULL OR h.choice IS NOT NULL
      ORDER BY a.id, s.start_ts`, [target, from, now]);
    const groups = new Map<number, {days: Map<number, number>; cursor: number; row: typeof rows[number]}>();
    for (const row of rows) {
      if (app ? settings.excludedApps.includes(row.key)
        : settings.excludedDomains.some(d => row.key === d || row.key.endsWith('.' + d))) continue;
      const group = groups.get(row.id) ?? {days: new Map<number, number>(), cursor: from, row};
      if (row.start_ts != null) {
        addDays(group.days, Math.max(row.start_ts, group.cursor), Math.min(now, row.end_ts));
        group.cursor = Math.max(row.end_ts, group.cursor);
      }
      groups.set(row.id, group);
    }
    for (const { days, row } of groups.values()) {
      const current = days.get(today) ?? 0;
      days.delete(today);
      const history = [...days.values()].filter(ms => ms >= 15 * MIN);
      if (history.length < 3 && (!row.choice || row.choice === 'unset')) continue;
      const baseline = history.length ? Math.round(history.reduce((a, b) => a + b, 0) / history.length) : 0;
      result.push({target, id: row.id, name: row.name, choice: row.choice ?? 'unset',
        days: history.length, baseline, today: current, threshold: Math.max(baseline + 15 * MIN, Math.ceil(baseline * 1.5))});
    }
  }
  return result.sort((a, b) => b.days * b.baseline - a.days * a.baseline);
}

// One reminder per chosen item and local day, including after app restarts.
export function checkHabits(db: Db, settings: Settings, now: number, send: (habit: Habit) => void): void {
  if (!settings.habitAlerts || settings.trackingPaused || !settings.onboardingDone) return;
  const today = midnight(now);
  if (!db.get("SELECT 1 FROM habit_choices WHERE choice='reduce' AND notified_day IS NOT ? LIMIT 1", [today])) return;
  for (const h of habits(db, settings, now)) {
    if (h.choice !== 'reduce' || h.days < 3 || h.today < h.threshold) continue;
    const args = [h.target, h.id, today];
    if (!db.get('SELECT 1 FROM habit_choices WHERE target=? AND target_id=? AND notified_day IS NOT ?', args)) continue;
    send(h);
    db.run('UPDATE habit_choices SET notified_day=? WHERE target=? AND target_id=?', [today, h.target, h.id]);
  }
}
