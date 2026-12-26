import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export function linuxAutostart(enabled: boolean, executable = process.env.APPIMAGE || process.execPath,
  config = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config')): void {
  const file = path.join(config, 'autostart', 'com.timescope.desktop');
  if (!enabled) {
    fs.rmSync(file, { force:true });
    return;
  }
  if (/[\r\n]/.test(executable)) throw new Error('Invalid application path');
  const quoted = executable.replace(/[%]/g, '%%').replace(/["`$\\]/g, c => '\\\\' + c);
  fs.mkdirSync(path.dirname(file), { recursive:true });
  fs.writeFileSync(file, ['[Desktop Entry]', 'Type=Application', 'Name=TimeScope',
    'Exec="' + quoted + '" --hidden', 'Terminal=false', ''].join('\n'), { mode:0o600 });
}
