import { PageTitle } from '../app-tsx/PageTitle';
import { useState } from 'react';
import { BookOpen, Settings2, Palette, Info, Library } from 'lucide-react';
import { PageBack } from '../app-tsx/PageBack';
import { PageTabs } from '../app-tsx/PageTabs';
import { WebHeader } from '../app-tsx/WebHeader';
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
  Server: Library,
  About: Info,
};

export default function SettingsPage() {
  const [tab, setTab] = useState<TabName>('App');

  return (
    <>
      <WebHeader page="settings" />
      <main className="library-main settings-page" aria-labelledby="settings-heading">
        <header className="page-heading settings-page-heading">
          <div>
            <PageTitle id="settings-heading">Settings</PageTitle>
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
          {tab === 'Reader' && <ReaderTab />}
          {tab === 'UI/UX' && <AppearanceTab />}
          {tab === 'Server' && <ServerTab />}
          {tab === 'About' && <AboutTab />}
        </PageTabs>
      </main>
    </>
  );
}
