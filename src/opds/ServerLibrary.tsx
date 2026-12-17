import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, Download } from 'lucide-react';
import { errorMessage } from '../data';
import { Modal } from '../Modal';
import SearchField from '../SearchField';
import {
  maxOfflinePages,
  serverUrl,
  type OpdsBook,
  type OpdsCatalog,
  type OpdsConnection,
} from './catalog';
import { loadCatalog, loadPage } from './client';

type Location = { href: string; parents: string[] };

type Session = {
  connection: OpdsConnection;
  location: Location;
  readPositions: Map<string, number>;
};

type ServerOptions = {
  session?: Session;
  setSession: (session?: Session) => void;
  download: (connection: OpdsConnection, book: OpdsBook) => boolean;
  direction: 'ltr' | 'rtl';
};

export const ServerLibraryContext = createContext<ServerOptions | null>(null);

export function useServerSession(
  enabled: boolean,
  download: ServerOptions['download'],
  direction: ServerOptions['direction'],
): ServerOptions | null {
  const [session, setSession] = useState<Session>();
  useEffect(() => {
    if (!enabled) setSession(undefined);
  }, [enabled]);
  return enabled ? { session, setSession, download, direction } : null;
}

type ServerLibraryProps = {
  onClose?: () => void;
  id?: string;
  hidden?: boolean;
  onConnectionChange?: (connected: boolean) => void;
};

export function ServerLibrary(props: ServerLibraryProps) {
  const options = useContext(ServerLibraryContext);
  return options ? <CatalogPanel {...options} {...props} /> : null;
}

function CatalogPanel({
  session,
  setSession,
  download,
  direction,
  onClose,
  id,
  hidden,
  onConnectionChange,
}: ServerOptions & ServerLibraryProps) {
  const [draft, setDraft] = useState<OpdsConnection>({ url: '', username: '', password: '' });
  const connection = session?.connection;
  const location = session?.location;
  const [result, setResult] = useState<{
    location: Location;
    catalog?: OpdsCatalog;
    error?: string;
  }>();
  const [book, setBook] = useState<OpdsBook>();
  const [filter, setFilter] = useState('');
  const [formError, setFormError] = useState('');
  const [retry, setRetry] = useState(0);
  const readerTrigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!connection || !location) return;
    const controller = new AbortController();
    void loadCatalog(connection, location.href, controller.signal).then(
      (catalog) => {
        if (!controller.signal.aborted) setResult({ location, catalog });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setResult({ location, error: errorMessage(error) });
      },
    );
    return () => controller.abort();
  }, [connection, location, retry]);

  const current = result?.location === location ? result : undefined;
  const catalog = current?.catalog;
  useEffect(() => {
    if (!connection || current) onConnectionChange?.(Boolean(current?.catalog));
  }, [connection, current, onConnectionChange]);

  const term = filter.trim().toLocaleLowerCase();
  const entries = catalog?.entries.filter((entry) =>
    `${entry.title} ${entry.author ?? ''}`.toLocaleLowerCase().includes(term),
  );

  function connect() {
    try {
      const url = serverUrl(draft.url.trim()).href;
      if (draft.username.includes(':')) throw new Error('The username cannot contain a colon.');
      setResult(undefined);
      setFormError('');
      setSession({
        connection: { ...draft, url },
        location: { href: url, parents: [] },
        readPositions: new Map(),
      });
      setDraft({ url: '', username: '', password: '' });
      setFilter('');
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  function visit(href: string, parents: string[]) {
    if (session) setSession({ ...session, location: { href, parents } });
    setFilter('');
    setFormError('');
  }

  function disconnect() {
    setBook(undefined);
    setSession(undefined);
    setResult(undefined);
    setFormError('');
    setDraft({ url: '', username: '', password: '' });
  }

  function close() {
    setBook(undefined);
    onClose?.();
  }

  function saveOffline(selected: OpdsBook) {
    if (connection && download(connection, selected)) close();
    else setFormError('Finish the current import before downloading.');
  }

  const title = catalog?.title ?? 'Server library';
  const description = !connection
    ? 'Connect to a Komga, Kavita, or other OPDS catalog.'
    : undefined;
  const reader = book && session && connection && (
    <>
      <ServerReader
        connection={connection}
        book={book}
        direction={direction}
        initialPage={session.readPositions.get(book.id) ?? 0}
        remember={(page) => session.readPositions.set(book.id, page)}
        back={() => {
          setBook(undefined);
          setFormError('');
        }}
        download={() => saveOffline(book)}
      />
      {formError && <p role="alert">{formError}</p>}
    </>
  );
  const content = !connection ? (
    <form
      className="server-connection-form"
      onSubmit={(event) => {
        event.preventDefault();
        connect();
      }}
    >
      <label>
        OPDS catalog URL
        <input
          type="url"
          value={draft.url}
          onChange={(event) => setDraft({ ...draft, url: event.target.value })}
          maxLength={8192}
          placeholder="https://your-server/opds/v1.2/catalog"
          autoComplete="off"
          required
        />
      </label>
      <div className="server-credentials">
        <label>
          Username (optional)
          <input
            type="text"
            value={draft.username}
            onChange={(event) => setDraft({ ...draft, username: event.target.value })}
            maxLength={256}
            autoComplete="off"
          />
        </label>
        <label>
          Password (optional)
          <input
            type="password"
            value={draft.password}
            onChange={(event) => setDraft({ ...draft, password: event.target.value })}
            maxLength={1024}
            autoComplete="off"
          />
        </label>
      </div>
      {formError && <p role="alert">{formError}</p>}
      <button className="btn blue" type="submit">
        Connect
      </button>
    </form>
  ) : (
    <div className="server-catalog">
      <div className="server-catalog-actions">
        {location && location.parents.length > 0 && (
          <button
            type="button"
            className="btn secondary"
            onClick={() => visit(location.parents.at(-1)!, location.parents.slice(0, -1))}
          >
            <ArrowLeft aria-hidden="true" /> Back
          </button>
        )}
        <button type="button" className="btn secondary" onClick={disconnect}>
          Disconnect
        </button>
      </div>
      {formError && <p role="alert">{formError}</p>}
      {current?.error ? (
        <div className="server-request-status">
          <p role="alert">{current.error}</p>
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              setResult(undefined);
              setRetry((attempt) => attempt + 1);
            }}
          >
            Retry
          </button>
        </div>
      ) : !catalog ? (
        <p role="status">Loading catalog…</p>
      ) : (
        <>
          {catalog.entries.length > 0 && (
            <SearchField
              aria-label="Filter catalog entries"
              placeholder="Filter this page"
              value={filter}
              onChange={(event) => setFilter(event.currentTarget.value)}
            />
          )}
          {!entries?.length ? (
            <p role="status">{term ? 'No matching entries.' : 'This catalog page is empty.'}</p>
          ) : (
            <ul className="server-catalog-list">
              {entries.map((entry, index) => (
                <li key={`${entry.id}:${index}`} className="server-catalog-entry">
                  <div className="server-entry-label">
                    <strong>{entry.title}</strong>
                    {(entry.author || entry.book) && (
                      <small>
                        {[
                          entry.author,
                          entry.book &&
                            `${entry.book.pages} ${entry.book.pages === 1 ? 'page' : 'pages'}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    )}
                  </div>
                  {entry.book ? (
                    <div className="server-catalog-actions">
                      <button
                        type="button"
                        className="btn secondary"
                        aria-label={`Read ${entry.title}`}
                        onClick={(event) => {
                          readerTrigger.current = event.currentTarget;
                          setBook(entry.book);
                          setFormError('');
                        }}
                      >
                        <BookOpen aria-hidden="true" /> Read
                      </button>
                      {entry.book.pages <= maxOfflinePages && (
                        <button
                          type="button"
                          className="btn secondary"
                          aria-label={`Download ${entry.title}`}
                          onClick={() => entry.book && saveOffline(entry.book)}
                        >
                          <Download aria-hidden="true" /> Download
                        </button>
                      )}
                    </div>
                  ) : entry.href && location ? (
                    <button
                      type="button"
                      className="btn secondary"
                      aria-label={`Browse ${entry.title}`}
                      onClick={() => visit(entry.href!, [...location.parents, location.href])}
                    >
                      Browse
                    </button>
                  ) : (
                    <small>Page streaming unavailable</small>
                  )}
                </li>
              ))}
            </ul>
          )}
          {location && (catalog.previous || catalog.next) && (
            <div className="server-catalog-actions" aria-label="Catalog pages">
              {catalog.previous && (
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => visit(catalog.previous!, location.parents)}
                >
                  Previous page
                </button>
              )}
              {catalog.next && (
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => visit(catalog.next!, location.parents)}
                >
                  Next page
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );

  if (onClose) {
    return (
      <Modal
        open
        onClose={close}
        title={book?.title ?? title}
        className={book ? 'server-library-modal server-reader-modal' : 'server-library-modal'}
        description={description}
      >
        {reader ?? content}
      </Modal>
    );
  }

  return (
    <section id={id} hidden={hidden} className="server-library-panel" aria-label="Server library">
      <h2>{title}</h2>
      {description && <p className="subtle">{description}</p>}
      {content}
      {book && (
        <Modal
          open
          title={book.title}
          className="server-library-modal server-reader-modal"
          restoreFocusRef={readerTrigger}
          onClose={() => setBook(undefined)}
        >
          {reader}
        </Modal>
      )}
    </section>
  );
}

function ServerReader({
  connection,
  book,
  direction,
  initialPage,
  remember,
  back,
  download,
}: {
  connection: OpdsConnection;
  book: OpdsBook;
  direction: 'ltr' | 'rtl';
  initialPage: number;
  remember: (page: number) => void;
  back: () => void;
  download: () => void;
}) {
  const [page, setPage] = useState(Math.min(book.pages - 1, initialPage));
  const [result, setResult] = useState<{ page: number; url?: string; error?: string }>();
  const [retry, setRetry] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => panel.current?.focus({ preventScroll: true }), []);

  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    void loadPage(connection, book, page, controller.signal).then(
      (blob) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setResult({ page, url });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setResult({ page, error: errorMessage(error) });
      },
    );
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [book, connection, page, retry]);

  const current = result?.page === page ? result : undefined;

  function jump(index: number) {
    if (!Number.isInteger(index) || index < 0 || index >= book.pages || index === page) return;
    setResult(undefined);
    setPage(index);
    remember(index);
  }

  return (
    <div
      className="server-reader"
      tabIndex={-1}
      ref={panel}
      onKeyDown={(event) => {
        if (
          event.target instanceof HTMLInputElement ||
          (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')
        )
          return;
        event.preventDefault();
        jump(page + ((event.key === 'ArrowRight') === (direction === 'ltr') ? 1 : -1));
      }}
    >
      <div className="server-catalog-actions">
        <button type="button" className="btn secondary" onClick={back}>
          <ArrowLeft aria-hidden="true" /> Catalog
        </button>
        {book.pages <= maxOfflinePages && (
          <button type="button" className="btn secondary" onClick={download}>
            <Download aria-hidden="true" /> Download
          </button>
        )}
      </div>
      <div className="server-reader-page" aria-busy={!current}>
        {current?.error ? (
          <div className="server-request-status">
            <p role="alert">{current.error}</p>
            <button
              type="button"
              className="btn secondary"
              onClick={() => {
                setResult(undefined);
                setRetry((attempt) => attempt + 1);
              }}
            >
              Retry page
            </button>
          </div>
        ) : current?.url ? (
          <img
            src={current.url}
            alt={`Page ${page + 1}`}
            onError={() => setResult({ page, error: 'This page could not be displayed.' })}
          />
        ) : (
          <p role="status">Loading page…</p>
        )}
      </div>
      <div className="server-reader-controls">
        <button
          type="button"
          className="btn secondary"
          onClick={() => jump(page - 1)}
          disabled={page === 0}
        >
          Previous
        </button>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            jump(Number(new FormData(event.currentTarget).get('page')) - 1);
          }}
        >
          <input
            key={page}
            type="number"
            name="page"
            aria-label="Page number"
            min={1}
            max={book.pages}
            defaultValue={page + 1}
            required
          />
          <span aria-label={`${book.pages} total pages`}>/ {book.pages}</span>
        </form>
        <button
          type="button"
          className="btn secondary"
          onClick={() => jump(page + 1)}
          disabled={page + 1 === book.pages}
        >
          Next
        </button>
      </div>
    </div>
  );
}
