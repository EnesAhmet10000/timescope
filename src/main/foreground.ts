/** Cross-platform foreground application lookup used by the tracker. */
import { linuxForeground } from './linux';
import { getForegroundInfo as getWindowsForegroundInfo } from './win32';
import { getForegroundInfo as getMacForegroundInfo } from './macos';

export interface ForegroundInfo {
  /** Stable, lowercase app identifier (bundle ID on macOS, executable name on Windows). */
  exeName: string;
  exePath: string | null;
  title: string;
}

export function getForegroundInfo(titles = false): ForegroundInfo | null {
  if (process.platform === 'darwin') return getMacForegroundInfo(titles);
  if (process.platform === 'linux') return linuxForeground(titles);
  if (process.platform === 'win32') return getWindowsForegroundInfo();
  return null;
}
