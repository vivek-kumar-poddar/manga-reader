import type { MouseEvent } from 'react';
import { ChevronRight, Home } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { libraryPath, mangaDetailsPath } from '../paths';

export function Breadcrumbs({
  manga,
  currentLibrary,
  homeClassName,
  onBeforeNavigate,
}: {
  manga?: { title: string; slug?: string };
  currentLibrary?: boolean;
  homeClassName?: string;
  onBeforeNavigate?: () => Promise<void>;
}) {
  const navigate = useNavigate();

  function beforeNavigation(to: string) {
    if (!onBeforeNavigate) return undefined;
    return async (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      event.preventDefault();
      await onBeforeNavigate();
      navigate(to);
    };
  }

  const detailsPath = manga && mangaDetailsPath(manga);

  return (
    <nav className="navigation-breadcrumbs" aria-label="Breadcrumb">
      <Link
        className={`btn icon breadcrumb-home-btn ${homeClassName ?? ''}`}
        to="/"
        aria-label="Home"
        title="Home"
        onClick={beforeNavigation('/')}
      >
        <Home size={19} />
      </Link>
      <Link
        className="breadcrumb-library-link"
        to={libraryPath}
        aria-current={currentLibrary ? 'page' : undefined}
        onClick={beforeNavigation(libraryPath)}
      >
        Library
      </Link>
      {manga && (
        <>
          <ChevronRight className="breadcrumb-separator" aria-hidden="true" />
          {onBeforeNavigate && detailsPath ? (
            <Link
              className="breadcrumb-manga-title"
              title={manga.title}
              to={detailsPath}
              onClick={beforeNavigation(detailsPath)}
            >
              {manga.title}
            </Link>
          ) : (
            <span className="breadcrumb-manga-title" title={manga.title} aria-current="page">
              {manga.title}
            </span>
          )}
        </>
      )}
    </nav>
  );
}
