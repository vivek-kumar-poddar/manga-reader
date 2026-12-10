import { BookMarked, BookOpen, Home, Settings } from 'lucide-react';
import { Link } from 'react-router-dom';
import { desktopAPI } from '../tauriBridge';
import { IconButton } from './IconButton';
import { ThemeButton } from './ThemeButton';

export function WebHeader({
  page,
  onOpenSettings,
}: {
  page: 'library' | 'bookmarks' | 'manga-details';
  onOpenSettings: () => void;
}) {
  if (desktopAPI.isDesktop) return null;

  return (
    <div className="header-wrap">
      <header className="library-header">
        <Link to="/" className="brand">
          <BookOpen size={23} strokeWidth={1.5} />
          <span>
            Reader<span className="brand-period">.</span>
          </span>
        </Link>
        <div className="header-actions">
          {page !== 'library' && (
            <Link className={`btn icon ${page}-home-btn`} to="/" aria-label="Home" title="Home">
              <Home size={19} />
            </Link>
          )}
          {page !== 'bookmarks' && (
            <Link
              className={`btn icon ${page}-bookmarks-btn`}
              to="/bookmarks"
              aria-label="Bookmarks"
              title="Bookmarks"
            >
              <BookMarked size={19} />
            </Link>
          )}
          <ThemeButton />
          <IconButton className={`${page}-settings-btn`} label="Settings" onClick={onOpenSettings}>
            <Settings size={19} />
          </IconButton>
        </div>
      </header>
    </div>
  );
}
