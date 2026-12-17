import { useState, useLayoutEffect, useRef } from 'react';
import { BookOpen, Settings2, Palette, Info, Library } from 'lucide-react';
import { useApp } from '../app-tsx';
import { PageBack } from '../app-tsx/PageBack';
import { PageTabs } from '../app-tsx/PageTabs';
import { WebHeader } from '../app-tsx/WebHeader';
import type { Settings } from '../data';
import { tabs, type TabName } from './types';
import ReaderTab from './ReaderTab';
import AppearanceTab from './AppearanceTab';
import AppTab from './AppTab';
import ServerTab from './ServerTab';
import AboutTab from './AboutTab';

const tabIcons = {
  App: Settings2,
  Reader: BookOpen,
  'UI/UX': Palette,
  'Server': Library,
  About: Info,
};

export default function SettingsPage() {
  const { settings: s, setSettings } = useApp();
  const [tab, setTab] = useState<TabName>('App');
  const heading = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);

  const change = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    setSettings({ ...s, [key]: value });

  return (
    <>
      <WebHeader page="settings" />
      <main className="library-main settings-page" aria-labelledby="settings-heading">
        <header className="page-heading settings-page-heading">
          <div>
            <h1 id="settings-heading" ref={heading} tabIndex={-1}>
              Settings
            </h1>
            <p>Preferences save automatically.</p>
          </div>
          <PageBack />
        </header>
        <PageTabs
          tabs={tabs}
          icons={tabIcons}
          label="Settings categories"
          value={tab}
          onChange={setTab}
        >
          {tab === 'App' && <AppTab />}
          {tab === 'Reader' && <ReaderTab settings={s} setSettings={setSettings} change={change} />}
          {tab === 'UI/UX' && (
            <AppearanceTab settings={s} setSettings={setSettings} change={change} />
          )}
          {tab === 'Server' && <ServerTab />}
          {tab === 'About' && <AboutTab />}
        </PageTabs>
      </main>
    </>
  );
}
