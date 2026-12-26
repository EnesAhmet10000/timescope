import { expect, it, vi } from 'vitest';
import { makeCtx, insertSession } from './helpers';
import { annualUsage, checkHabits, chooseHabit, habits } from '../src/main/patterns';
import { SettingsStore } from '../src/main/settings';
import { deleteData } from '../src/main/exporter';

const minute = 60000;
const hour = 60 * minute;
const today = +new Date(2026, 11, 20);
const now = today + 12 * hour;

it('splits local midnights and year edges, counts leap day, merges overlaps and clips future dates', () => {
  const ctx = makeCtx();
  const start = +new Date(2024, 0, 1);
  const leap = +new Date(2024, 1, 29);
  insertSession(ctx,'a',start-hour,start+hour);
  insertSession(ctx,'b',leap-hour,leap+hour);
  insertSession(ctx,'a',leap,leap+2*hour);
  const days = annualUsage(ctx.db, 2024, now);
  expect(days.length).toBe(366);
  expect(days[0]?.ms).toBe(hour);
  expect(days[58]?.ms).toBe(hour);
  expect(days[59]).toEqual({date:leap, ms:2*hour});
  expect(days.reduce((s,d)=>s+d.ms,0)).toBe(4*hour);
  expect(annualUsage(ctx.db,2024,leap+minute).at(-1)).toEqual({date:leap,ms:minute});
});

function sample() {
  const ctx = makeCtx();
  const first = ctx.catalog.ensureApp('code',null);
  for (const i of [1,2,3]) {
    const date = +new Date(2026,11,20-i,9);
    insertSession(ctx,'code',date,date+20*minute);
    insertSession(ctx,'code',date,date+10*minute);
  }
  insertSession(ctx,'code',today,today+35*minute);
  const prefs = ctx.settings.update({onboardingDone:true});
  return {...ctx,first,prefs};
}

it('keeps suggestions neutral and persists user choices independently of categories', () => {
  const {db,prefs,first} = sample();
  expect(habits(db,prefs,now)).toMatchObject([{days:3,baseline:20*minute,today:35*minute,choice:'unset'}]);
  chooseHabit(db,'app',first,'fine');
  expect(habits(db,prefs,now)[0]?.choice).toBe('fine');
  chooseHabit(db,'app',first,'unset');
  expect(habits(db,prefs,now)[0]?.choice).toBe('unset');
  expect(habits(db,{...prefs,excludedApps:['code']},now)).toEqual([]);
  expect(habits(db,prefs,today-1)).toEqual([]);
  expect(() => chooseHabit(db,'app',9999,'reduce')).toThrow();
});

it('requires explicit opt-in and a reduce vote, observes pause and only alerts once per local day', () => {
  const {db,prefs,first,settings} = sample();
  expect(prefs.habitAlerts).toBe(false);
  const send = vi.fn();
  const on = settings.update({habitAlerts:true});
  expect(new SettingsStore(db).get().habitAlerts).toBe(true);
  checkHabits(db,on,now,send);
  chooseHabit(db,'app',first,'fine');
  checkHabits(db,on,now,send);
  chooseHabit(db,'app',first,'reduce');
  checkHabits(db,prefs,now,send);
  checkHabits(db,{...on,trackingPaused:true},now,send);
  checkHabits(db,on,today+34*minute,send);
  expect(send).not.toHaveBeenCalled();
  checkHabits(db,on,now,send);
  chooseHabit(db,'app',first,'unset');
  chooseHabit(db,'app',first,'reduce');
  checkHabits(db,new SettingsStore(db).get(),now+minute,send);
  expect(send).toHaveBeenCalledTimes(1);
  const next = +new Date(2026,11,21);
  db.run('INSERT INTO sessions(app_id,start_ts,end_ts) VALUES(?,?,?)',[first,next,next+hour]);
  checkHabits(db,on,next+hour,send);
  expect(send).toHaveBeenCalledTimes(2);
  deleteData(db,'all');
  expect(db.all('SELECT * FROM habit_choices')).toEqual([]);
});

it('honors website consent, exclusions and the 50 percent threshold', () => {
  const ctx = makeCtx();
  const id = ctx.catalog.ensureDomain('video.example.org');
  for (let i = 0; i < 4; i++) {
    const start = +new Date(2026,11,20-i);
    ctx.db.run('INSERT INTO web_sessions(domain_id,start_ts,end_ts) VALUES(?,?,?)',[id,start,start+(i ? hour : 2*hour)]);
  }
  const prefs = ctx.settings.update({onboardingDone:true,habitAlerts:true});
  chooseHabit(ctx.db,'domain',id,'reduce');
  expect(habits(ctx.db,prefs,now)).toEqual([]);
  const on = {...prefs, trackWebsites:true};
  expect(habits(ctx.db,{...on,excludedDomains:['example.org']},now)).toEqual([]);
  const send = vi.fn();
  checkHabits(ctx.db,on,today+89*minute,send);
  expect(send).not.toHaveBeenCalled();
  checkHabits(ctx.db,on,today+90*minute,send);
  expect(send).toHaveBeenCalledOnce();
});

it('uses local day lengths across daylight saving transitions', () => {
  const ctx = makeCtx();
  for (const month of [2,10]) {
    const start = +new Date(2024,month,month === 2 ? 10 : 3);
    const end = +new Date(2024,month,month === 2 ? 11 : 4);
    insertSession(ctx,'editor',start,end);
    expect(annualUsage(ctx.db,2024,now).find(d => d.date === start)?.ms).toBe(end-start);
  }
});
