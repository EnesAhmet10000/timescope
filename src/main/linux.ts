import { execFileSync } from 'node:child_process';
import type { ForegroundInfo } from './foreground';

type Run = (name: string, args: string[]) => string;
const run: Run = (name, args) => execFileSync(name, args, {
  encoding: 'utf8', timeout: 700, maxBuffer: 4 * 1024 * 1024, stdio: ['ignore','pipe','pipe'],
}).trim();

function info(key: unknown, title: unknown, titles: boolean): ForegroundInfo | null {
  if (typeof key !== 'string' || !key.trim()) return null;
  return { exeName: key.trim().toLowerCase().slice(0, 255), exePath: null,
    title: titles && typeof title === 'string' ? title : '' };
}

interface SwayNode {
  focused?: boolean;
  app_id?: string;
  window_properties?: { class?: string };
  name?: string;
  nodes?: SwayNode[];
  floating_nodes?: SwayNode[];
}
function focused(node: SwayNode): SwayNode | undefined {
  if (node.focused) return node;
  for (const child of [...(node.nodes ?? []), ...(node.floating_nodes ?? [])]) {
    const hit = focused(child);
    if (hit) return hit;
  }
}

function property(text: string, key: string): string | undefined {
  const line = text.split('\n').find(l => l.startsWith(key + '('));
  const raw = line?.match(/"((?:[^"\\]|\\.)*)"/g)?.at(-1);
  if (!raw) return undefined;
  try { return JSON.parse(raw); } catch { return raw.slice(1, -1); }
}

// Use the compositor in Wayland sessions. XWayland's last X11 window can be
// stale while a native application is focused, so never silently fall back.
export function linuxForeground(titles: boolean, env = process.env, execute: Run = run): ForegroundInfo | null {
  try {
    if (env.HYPRLAND_INSTANCE_SIGNATURE) {
      const w = JSON.parse(execute('hyprctl', ['-j','activewindow']));
      return info(w.class, w.title, titles);
    }
    if (env.SWAYSOCK) {
      const node = focused(JSON.parse(execute('swaymsg', ['-r','-t','get_tree'])));
      return info(node?.app_id || node?.window_properties?.class, node?.name, titles);
    }
    if (env.XDG_SESSION_TYPE === 'wayland' || (!env.XDG_SESSION_TYPE && env.WAYLAND_DISPLAY)) {
      if (env.XDG_CURRENT_DESKTOP?.toLowerCase().includes('gnome')) {
        try {
          const response = JSON.parse(execute('busctl', ['--user','--json=short','call','org.gnome.Shell',
            '/org/gnome/shell/extensions/FocusedWindow','org.gnome.shell.extensions.FocusedWindow','Get']));
          const w = JSON.parse(response.data[0] || '{}');
          return info(w?.wm_class || w?.wm_class_instance, w?.title, titles);
        } catch { throw new Error('LINUX_GNOME'); }
      }
      if (env.XDG_CURRENT_DESKTOP?.toLowerCase().includes('kde')) {
        const key = execute('kdotool', ['getactivewindow','getwindowclassname']);
        return info(key, titles ? execute('kdotool', ['getactivewindow','getwindowname']) : '', titles);
      }
      throw new Error('LINUX_WAYLAND');
    }
    if (!env.DISPLAY) throw new Error('LINUX_DISPLAY');
    const root = execute('xprop', ['-root','_NET_ACTIVE_WINDOW']);
    const win = root.match(/0x[0-9a-f]+/i)?.[0];
    if (!win || !Number(win)) return null;
    const args = ['-id', win, 'WM_CLASS'];
    if (titles) args.push('_NET_WM_NAME', 'WM_NAME');
    const data = execute('xprop', args);
    return info(property(data, 'WM_CLASS'), property(data, '_NET_WM_NAME') ?? property(data, 'WM_NAME'), titles);
  } catch (err) {
    const error = err as NodeJS.ErrnoException;
    if (error.code === 'ENOENT') throw new Error('LINUX_TOOLS');
    if (error.message.includes('BadWindow')) return null; // window closed between queries
    if (error.message.startsWith('LINUX_')) throw err;
    throw new Error('LINUX_DISPLAY');
  }
}
