import { useCallback, useEffect, useState } from 'react';
import { invoke, getRange, onStateChanged, type View } from './api';
import { usePolled } from './components/common';
import { Patterns } from './pages/Patterns';
import { Overview } from './pages/Overview';
import { Timeline } from './pages/Timeline';
import { Applications, Websites } from './pages/AppsAndSites';
import { Categories } from './pages/Categories';
import { Goals } from './pages/Goals';
import { Focus } from './pages/Focus';
import { SettingsPage } from './pages/Settings';
import { Onboarding } from './pages/Onboarding';
import { I18nProvider, makeT, dirFor } from './i18n';
import type { Range, Settings, Theme } from '../shared/types';

type Page = 'patterns' | 'overview' | 'timeline' | 'applications' | 'websites' | 'categories' | 'goals' | 'focus' | 'settings';

const NAV: { id: Page; tKey: string; icon: string }[] = [
  { id: 'overview', tKey: 'nav.overview', icon: 'M3 13h6v8H3zM10 3h6v18h-6zM17 8h4v13h-4z' },
  { id: 'patterns', tKey: 'pat.nav', icon: 'M3 5h18v16H3zM3 10h18M9 10v11M15 10v11M3 15h18M7 3v4M17 3v4' },
  { id: 'timeline', tKey: 'nav.timeline', icon: 'M12 8v5l3 2M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20z' },
  { id: 'applications', tKey: 'nav.applications', icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z' },
  { id: 'websites', tKey: 'nav.websites', icon: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM2 12h20M12 2c3 3 4 6.5 4 10s-1 7-4 10c-3-3-4-6.5-4-10s1-7 4-10z' },
  { id: 'categories', tKey: 'nav.categories', icon: 'M4 6h16M4 12h16M4 18h10' },
  { id: 'goals', tKey: 'nav.goals', icon: 'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20zM12 17a5 5 0 1 1 0-10 5 5 0 0 1 0 10zM12 13.5a1.5 1.5 0 1 1 0-3' },
  { id: 'focus', tKey: 'nav.focus', icon: 'M12 3v3M12 18v3M3 12h3M18 12h3M12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8z' },
  { id: 'settings', tKey: 'nav.settings', icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.4 2.6a7 7 0 0 0-2 1.2l-2.5-1-2 3.4 2 1.6a7 7 0 0 0 0 2.4l-2 1.6 2 3.4 2.5-1a7 7 0 0 0 2 1.2L10 21h4l.4-2.6a7 7 0 0 0 2-1.2l2.5 1 2-3.4-2-1.6c.06-.4.1-.8.1-1.2z' },
];

function applyTheme(theme: Theme): void {
  const dark =
    theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
}

// Remember the last range the user looked at so opening the app always lands on
// the data they care about — not an empty "Today" first thing in the morning.
// Defaults to the last 7 days for a fresh install so all recent data is visible.
const PERSISTED_VIEWS: View[] = ['today', 'yesterday', '7d', '30d'];
function initialView(): View {
  try {
    const saved = localStorage.getItem('ts.view') as View | null;
    if (saved && PERSISTED_VIEWS.includes(saved)) return saved;
  } catch {
    // localStorage unavailable — fall through to default
  }
  return '7d';
}

export default function App() {
  const [page, setPage] = useState<Page>('overview');
  const [view, setView] = useState<View>(initialView);
  const [range, setRange] = useState<Range>(() => getRange(initialView()));
  const [settings, setSettings] = useState<Settings | null>(null);
  const [settingsBump, setSettingsBump] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadSettings = useCallback(() => {
    void invoke('settings:get').then((s) => {
      setSettings(s);
      setLoadError(null);
      applyTheme(s.theme);
      document.documentElement.dir = dirFor(s.language);
      document.documentElement.lang = s.language;
    }).catch((error: unknown) => setLoadError(error instanceof Error ? error.message : String(error)));
  }, []);

  useEffect(() => {
    loadSettings();
    const off = onStateChanged(loadSettings);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onMq = (): void => loadSettings();
    mq.addEventListener('change', onMq);
    return () => {
      off();
      mq.removeEventListener('change', onMq);
    };
  }, [loadSettings, settingsBump]);

  const status = usePolled(() => invoke('tracking:status').catch(() => ({
    paused: false, state: 'error' as const, error: 'Recording status unavailable',
    lastSavedTs: null, currentExe: null, currentTitle: null, sinceTs: null,
  })), [settingsBump], 5000);

  const toggleTracking = (): void => {
    const paused = status?.paused ?? false;
    void invoke('tracking:setPaused', { paused: !paused }).then(() => setSettingsBump((b) => b + 1));
  };

  // Refresh non-custom ranges when the day/time advances.
  const onRange = (v: View, r: Range): void => {
    setView(v);
    setRange(r);
    if (v !== 'custom') {
      try {
        localStorage.setItem('ts.view', v);
      } catch {
        // ignore persistence failures
      }
    }
  };
  useEffect(() => {
    const t = setInterval(() => {
      if (view !== 'custom') setRange(getRange(view));
    }, 60_000);
    return () => clearInterval(t);
  }, [view]);

  if (!settings) return <main className="main" role={loadError ? 'alert' : 'status'}>
    <h1>TimeScope</h1>
    <p>{loadError ? 'TimeScope could not load your settings. Recording status is unavailable. Your history has not been reset.' : 'Loading TimeScope…'}</p>
    {loadError ? <button className="btn" onClick={loadSettings}>Retry</button> : null}
  </main>;
  if (!settings.onboardingDone) {
    return (
      <I18nProvider lang={settings.language}>
        <Onboarding
          lang={settings.language}
          onChangeLang={(l) => void invoke('settings:update', { language: l }).then(() => setSettingsBump((b) => b + 1))}
          onDone={() => {
            setSettingsBump((b) => b + 1);
          }}
        />
      </I18nProvider>
    );
  }

  const rangeProps = { view, range, onRange };
  const t = makeT(settings.language);

  return (
    <I18nProvider lang={settings.language}>
      <div className="app">
        <nav className="sidebar">
          <div className="brand">
            <div className="brand-dot" />
            TimeScope
          </div>
          {NAV.map((n) => (
            <button key={n.id} data-page={n.id} className={`nav-item ${page === n.id ? 'active' : ''}`} onClick={() => setPage(n.id)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d={n.icon} />
              </svg>
              {t(n.tKey)}
            </button>
          ))}
          <div className="sidebar-footer">
            <button
              type="button"
              className={`tracking-toggle ${!status || status.state === 'error' ? 'paused' : status.paused ? 'paused' : status.state === 'idle' ? 'idle' : 'on'}`}
              onClick={toggleTracking}
              title={status?.paused ? t('track.titlePaused') : t('track.titleOn')}
            >
              <span className="dot" />
              <span className="tt-text">
                {!status ? t('track.checking') : status.state === 'error' ? t('track.error') : status.paused ? t('track.off') : status.state === 'idle' ? t('track.idle') : t('track.on')}
              </span>
              <span className="tt-action">{status?.paused ? t('track.resume') : t('track.pause')}</span>
            </button>
          </div>
        </nav>
        <main className="main">
          {status?.state === 'error' ? <div className="recording-alert" role="alert">
            <strong>{t('track.error')}</strong>
            <p>{t(['LINUX_WAYLAND','LINUX_GNOME','LINUX_TOOLS','LINUX_DISPLAY','MAC_HELPER'].includes(status.error ?? '') ? 'track.' + status.error : 'track.errorDetail')}</p>
            <p>{t('track.lastSaved')}: {status.lastSavedTs ? new Date(status.lastSavedTs).toLocaleString(settings.language) : t('track.unknown')}</p>
            <button className="btn" onClick={() => void invoke('system:restart')}>{t('track.retry')}</button>
          </div> : null}
          {page === 'overview' ? <Overview {...rangeProps} /> : null}
          {page === 'patterns' ? <Patterns settings={settings} refresh={loadSettings} /> : null}
          {page === 'timeline' ? <Timeline {...rangeProps} /> : null}
          {page === 'applications' ? <Applications {...rangeProps} /> : null}
          {page === 'websites' ? <Websites {...rangeProps} /> : null}
          {page === 'categories' ? <Categories /> : null}
          {page === 'goals' ? <Goals /> : null}
          {page === 'focus' ? <Focus /> : null}
          {page === 'settings' ? <SettingsPage onSettingsChanged={() => setSettingsBump((b) => b + 1)} /> : null}
        </main>
      </div>
    </I18nProvider>
  );
}
