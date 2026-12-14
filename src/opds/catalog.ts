const atom = 'http://www.w3.org/2005/Atom';
const pageStreaming = 'http://vaemendis.net/opds-pse/stream';
const pageNamespace = 'http://vaemendis.net/opds-pse/ns';
const xml = 'http://www.w3.org/XML/1998/namespace';
const pageMarker = '{pageNumber}';
const widthMarker = '{maxWidth}';
const maxEntries = 1_000;

export const maxOfflinePages = 1_000;

export type OpdsConnection = { url: string; username: string; password: string };
export type OpdsBook = { id: string; title: string; template: string; pages: number };
export type OpdsEntry = {
  id: string;
  title: string;
  author?: string;
  href?: string;
  book?: OpdsBook;
};
export type OpdsCatalog = { title: string; entries: OpdsEntry[]; next?: string; previous?: string };

export function serverUrl(value: string, base?: string) {
  if (value.length > 8192) throw new Error('The server address is too long.');
  const url = new URL(value, base);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new Error('Use an HTTP or HTTPS address and enter credentials separately.');
  }
  return url;
}

function resolveLink(value: string, base: string, origin: string) {
  try {
    const resolved = serverUrl(value, base);
    if (resolved.origin === origin) return resolved.href;
  } catch {
    // Malformed links do not block access to the rest of the feed.
  }
}

function localBase(element: Element, parent: string, origin: string) {
  const value = element.getAttributeNS(xml, 'base');
  if (!value) return parent;
  return resolveLink(value, parent, origin);
}

function children(element: Element, name: string) {
  return Array.from(element.children).filter(
    (child) => child.namespaceURI === atom && child.localName === name,
  );
}

function titleOf(element: Element) {
  return children(element, 'title')[0]?.textContent?.trim().slice(0, 300);
}

export function pageUrl(book: OpdsBook, page: number) {
  return book.template.replaceAll(pageMarker, String(page)).replaceAll(widthMarker, '2048');
}

function templateOf(href: string, base: string, origin: string) {
  const page = 'opds-page-number-template';
  const width = 'opds-page-width-template';
  const template = href.replace(/%7B(pageNumber|maxWidth)%7D/gi, (_, name: string) =>
    name.toLowerCase() === 'pagenumber' ? pageMarker : widthMarker,
  );
  if (!template.includes(pageMarker)) return undefined;
  return resolveLink(
    template.replaceAll(pageMarker, page).replaceAll(widthMarker, width),
    base,
    origin,
  )
    ?.replaceAll(page, pageMarker)
    .replaceAll(width, widthMarker);
}

export function parseCatalog(
  source: string,
  href: string,
  connection: OpdsConnection,
): OpdsCatalog {
  if (/<!DOCTYPE/i.test(source))
    throw new Error('This OPDS feed contains an unsupported document type.');
  const document = new DOMParser().parseFromString(source, 'application/xml');
  const root = document.documentElement;
  if (root.namespaceURI !== atom || (root.localName !== 'feed' && root.localName !== 'entry')) {
    throw new Error('The address did not return an OPDS 1 catalog.');
  }
  const origin = serverUrl(connection.url).origin;
  const base = root.localName === 'feed' ? localBase(root, href, origin) : href;
  if (!base) throw new Error('The catalog links to another server.');

  function feedLink(link: Element, parent: string) {
    const linkBase = localBase(link, parent, origin);
    const href = link.getAttribute('href');
    return href && linkBase ? resolveLink(href, linkBase, origin) : undefined;
  }

  const entries = root.localName === 'feed' ? children(root, 'entry') : [root];
  if (entries.length > maxEntries) throw new Error('This catalog page has too many entries.');
  const links = root.localName === 'feed' ? children(root, 'link') : [];
  const pageLink = (rel: string) => {
    const link = links.find((entry) => entry.getAttribute('rel') === rel);
    return link ? feedLink(link, base) : undefined;
  };

  return {
    title: titleOf(root) || 'Server library',
    next: pageLink('next'),
    previous: pageLink('previous'),
    entries: entries.flatMap((entry, index): OpdsEntry[] => {
      const entryBase = localBase(entry, base, origin);
      if (!entryBase) return [];
      const entryLinks = children(entry, 'link');
      const title = titleOf(entry) || 'Untitled';
      const authorNode = children(entry, 'author')[0];
      const author = authorNode
        ? children(authorNode, 'name')[0]?.textContent?.trim().slice(0, 200)
        : undefined;
      const id =
        children(entry, 'id')[0]?.textContent?.trim().slice(0, 8192) || `${entryBase}#${index}`;
      for (const link of entryLinks) {
        if (link.getAttribute('rel') !== pageStreaming) continue;
        const linkBase = localBase(link, entryBase, origin);
        const href = link.getAttribute('href');
        const pages = Number(link.getAttributeNS(pageNamespace, 'count'));
        const template = href && linkBase ? templateOf(href, linkBase, origin) : undefined;
        if (template && Number.isSafeInteger(pages) && pages > 0 && pages <= 100_000) {
          return [{ id, title, author, book: { id, title, template, pages } }];
        }
      }
      for (const link of entryLinks) {
        if (
          link.getAttribute('rel') === 'self' ||
          !link.getAttribute('type')?.includes('application/atom+xml')
        )
          continue;
        const next = feedLink(link, entryBase);
        if (next) return [{ id, title, author, href: next }];
      }
      return [{ id, title, author }];
    }),
  };
}
