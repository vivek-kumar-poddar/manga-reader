import { BookMarked, BookOpen, Home, Settings } from 'lucide-react';
import { Link } from 'react-router-dom';
import { desktopAPI } from '../tauriBridge';
import { IconButton } from './IconButton';
import { ThemeButton } from './ThemeButton';
import { Breadcrumbs } from './Breadcrumbs';

export function WebHeader({
  page,
  manga,
  onOpenSettings,
}: {
  page: 'library' | 'collection' | 'bookmarks' | 'manga-details' | 'settings' | 'stats';
  manga?: { title: string; slug?: string };
  onOpenSettings?: () => void;
}) {
  if (desktopAPI.isDesktop) return null;

  return (
    <div className="header-wrap">
      <header className="library-header">
        {page === 'collection' || page === 'manga-details' ? (
          <Breadcrumbs manga={manga} currentLibrary={page === 'collection'} />
        ) : (
          <Link to="/" className="brand">
            <BookOpen size={23} strokeWidth={1.5} />
            <span>
              Reader<span className="brand-period">.</span>
            </span>
          </Link>
        )}
        <div className="header-actions">
          {page === 'bookmarks' && (
            <Link className={`btn icon ${page}-home-btn`} to="/" aria-label="Home" title="Home">
              <Home size={19} />
            </Link>
          )}
          {page !== 'bookmarks' && (
            <Link
              className={`btn icon ${page}-bookmarks-btn`}
              to="/bookmarks"
              state={{ backToPreviousPage: true }}
              aria-label="Bookmarks"
              title="Bookmarks"
            >
              <BookMarked size={19} />
            </Link>
          )}
          <ThemeButton />
          {onOpenSettings && (
            <IconButton
              className={`${page}-settings-btn`}
              label="Settings"
              onClick={onOpenSettings}
            >
              <Settings size={19} />
            </IconButton>
          )}
        </div>
      </header>
    </div>
  );
}
