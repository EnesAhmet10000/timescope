import { expect, it, vi } from 'vitest';
import { linuxForeground } from '../src/main/linux';
import { linuxAutostart } from '../src/main/autostart';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

it('only queries X11 titles when enabled and tolerates a disappearing window', () => {
  const run = vi.fn((_exe:string, args:string[]) => args.includes('-root')
    ? '_NET_ACTIVE_WINDOW(WINDOW): window id # 0x3201'
    : 'WM_CLASS(STRING) = "browser", "Firefox"\n_NET_WM_NAME(UTF8_STRING) = "متصفح"');
  const env = { DISPLAY:':1' };
  expect(linuxForeground(false,env,run)).toEqual({exeName:'firefox',title:'',exePath:null});
  expect(run.mock.calls[1]?.[1]).toEqual(['-id','0x3201','WM_CLASS']);
  expect(linuxForeground(true,env,run)?.title).toBe('متصفح');
  expect(linuxForeground(true,env,()=>{throw Error('BadWindow')})).toBeNull();
  expect(linuxForeground(true,env,()=> 'window id # 0x0')).toBeNull();
});

it('uses compositor focus rather than stale XWayland focus', () => {
  const env = {XDG_SESSION_TYPE:'wayland',DISPLAY:':1'};
  expect(()=>linuxForeground(false,env,()=> 'unused')).toThrow('LINUX_WAYLAND');
  const gnome = {...env, XDG_CURRENT_DESKTOP:'ubuntu:GNOME'};
  expect(linuxForeground(false,gnome,() => JSON.stringify({data:[JSON.stringify({wm_class:'Editor',title:'private'})]})))
    .toMatchObject({exeName:'editor',title:''});
  expect(() => linuxForeground(false,gnome,()=>{throw Error('No method')})).toThrow('LINUX_GNOME');
  expect(linuxForeground(false,{...env,SWAYSOCK:'a'},()=>JSON.stringify({
    nodes:[{floating_nodes:[{app_id:'Writer',focused:true}]}]}))?.exeName).toBe('writer');
  expect(linuxForeground(true,{...env,HYPRLAND_INSTANCE_SIGNATURE:'a'},()=> '{"class":"Code","title":"Help"}')?.title).toBe('Help');
  expect(linuxForeground(false,{...env,XDG_CURRENT_DESKTOP:'KDE'},()=> 'Kate')?.exeName).toBe('kate');
});

it('enables and disables only the TimeScope autostart entry', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'ts-autostart-'));
  const target = path.join(dir,'autostart','com.timescope.desktop');
  linuxAutostart(true,'/opt/Time Scope/run',dir);
  expect(fs.readFileSync(target,'utf8')).toContain('Exec="/opt/Time Scope/run" --hidden');
  linuxAutostart(false,'/opt/Time Scope/run',dir);
  expect(fs.existsSync(target)).toBe(false);
});
