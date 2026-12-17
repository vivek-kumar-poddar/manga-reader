import { useEffect, useState } from 'react';
import { Link, useMatch } from 'react-router-dom';
import { BookMarked, Copy, Minus, Settings, Square, X } from 'lucide-react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import appIcon from '../../src-tauri/icons/32x32.png';
import { useApp } from './AppContext';
import { IconButton } from './IconButton';
import { ThemeButton } from './ThemeButton';
import { desktopAPI } from '../tauriBridge';
import { folderSlug, libraryPath, settingsPath } from '../paths';
import { Breadcrumbs } from './Breadcrumbs';

export function DesktopTitleBar() {
  const { library, openSettings, settings } = useApp();
  const bookmarksPage = useMatch('/bookmarks');
  const collection = useMatch(libraryPath);
  const settingsPage = useMatch(settingsPath);
  const details = useMatch('/manga/:slug/info');
  const title = useMatch('/:slug');
  const slug = details?.params.slug ?? title?.params.slug;
  const manga =
    slug && !collection && slug !== 'bookmarks' && slug !== 'index.html'
      ? library.find((item) => (item.slug || folderSlug(item.title)) === slug)
      : undefined;
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!desktopAPI.isTauri) return;
    const media = matchMedia('(prefers-color-scheme: dark)');
    const syncTheme = () => {
      const dark = settings.theme === 'dark' || (settings.theme === 'system' && media.matches);
      void getCurrentWindow()
        .setTheme(dark ? 'dark' : 'light')
        .catch(console.warn);
    };
    syncTheme();
    media.addEventListener('change', syncTheme);
    return () => media.removeEventListener('change', syncTheme);
  }, [settings.theme]);

  useEffect(() => {
    if (!desktopAPI.isTauri) return;
    const currentWindow = getCurrentWindow();
    let live = true;
    let resizeVersion = 0;
    const syncMaximized = async () => {
      const version = ++resizeVersion;
      const next = await currentWindow.isMaximized();
      if (live && version === resizeVersion) setMaximized(next);
    };
    const refresh = () => void syncMaximized().catch(console.warn);
    const resizeListener = currentWindow.onResized(refresh);
    refresh();
    return () => {
      live = false;
      void resizeListener.then((remove) => remove()).catch(console.warn);
    };
  }, []);

  const windowAction = (
    action: (currentWindow: ReturnType<typeof getCurrentWindow>) => Promise<void>,
  ) => {
    if (desktopAPI.isTauri) void action(getCurrentWindow()).catch(console.warn);
  };

  return (
    <header className="desktop-titlebar">
      {collection || manga || details ? (
        <Breadcrumbs manga={manga} currentLibrary={Boolean(collection)} />
      ) : (
        <Link to="/" className="desktop-titlebar-home" aria-label="Manga Reader home">
          <img src={appIcon} alt="" width={16} height={16} />
          Manga Reader
        </Link>
      )}
      <nav className="desktop-titlebar-actions" aria-label="Manga Reader">
        <IconButton label="Settings" onClick={openSettings} currentPage={Boolean(settingsPage)}>
          <Settings size={17} />
        </IconButton>
        {!bookmarksPage && (
          <Link
            className="btn icon"
            state={{ backToPreviousPage: true }}
            to="/bookmarks"
            aria-label="Bookmarks"
            title="Bookmarks"
          >
            <BookMarked size={17} />
          </Link>
        )}
        <ThemeButton />
      </nav>
      <div className="desktop-titlebar-drag" data-tauri-drag-region />
      <div className="desktop-caption-controls" role="group" aria-label="Window controls">
        <IconButton
          className="desktop-caption-minimize"
          label="Minimize"
          onClick={() => windowAction((window) => window.minimize())}
        >
          <Minus size={14} strokeWidth={1.5} />
        </IconButton>
        <IconButton
          className="desktop-caption-maximize"
          label={maximized ? 'Restore' : 'Maximize'}
          onClick={() => windowAction((window) => window.toggleMaximize())}
        >
          {maximized ? (
            <Copy size={12} strokeWidth={1.5} />
          ) : (
            <Square size={12} strokeWidth={1.5} />
          )}
        </IconButton>
        <IconButton
          className="desktop-caption-close"
          label="Close"
          onClick={() => windowAction((window) => window.close())}
        >
          <X size={14} strokeWidth={1.5} />
        </IconButton>
      </div>
    </header>
  );
}
