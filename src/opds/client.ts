import { Channel } from '@tauri-apps/api/core';
import { desktopAPI } from '../tauriBridge';
import { toArrayBuffer } from '../tauri-bridge/binaryResponse';
import { invokeCommand, releaseFailedChannel } from '../tauri-bridge/runtime';
import { cancelScan } from '../tauri-bridge/tauriFs';
import type { IndexScanProgress } from '../tauri-bridge/types';
import {
  parseCatalog,
  pageUrl,
  serverUrl,
  maxOfflinePages,
  type OpdsBook,
  type OpdsConnection,
} from './catalog';
import { fromDesktopFolder } from '../data';
import type { ScanOptions, Source } from '../importTypes';
import { canResizeImage } from '../limits';
import { readImageHeader } from '../tauri-bridge/imageHeaders';
import { supportsOfflineCopies } from '../offlineCopies';

const catalogLimit = 4 * 1024 * 1024;
const pageLimit = 24 * 1024 * 1024;
const bookLimit = 256 * 1024 * 1024;

async function nativeRequest<T>(run: (jobId: string) => Promise<T>, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const jobId = `opds-${crypto.randomUUID()}`;
  const cancel = () => void cancelScan(jobId);
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    const result = await run(jobId);
    signal?.throwIfAborted();
    return result;
  } catch (error) {
    signal?.throwIfAborted();
    throw error;
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
}

async function readResource(
  connection: OpdsConnection,
  href: string,
  resource: 'catalog' | 'page',
  signal?: AbortSignal,
) {
  const url = serverUrl(href);
  if (url.origin !== serverUrl(connection.url).origin)
    throw new Error('This link points to another server.');
  if (connection.username.includes(':')) throw new Error('The username cannot contain a colon.');
  if (desktopAPI.isDesktop) {
    const bytes = toArrayBuffer(
      await nativeRequest(
        (jobId) =>
          invokeCommand('read_opds_resource', { connection, href: url.href, resource, jobId }),
        signal,
      ),
      true,
    );
    if (!bytes) throw new Error('The server returned an unreadable response.');
    return bytes;
  }

  const headers = new Headers({
    Accept:
      resource === 'catalog'
        ? 'application/atom+xml, application/xml, text/xml'
        : 'image/jpeg, image/png, image/gif, image/webp',
  });
  if (connection.username || connection.password) {
    const credentials = new TextEncoder().encode(`${connection.username}:${connection.password}`);
    headers.set('Authorization', `Basic ${btoa(String.fromCodePoint(...credentials))}`);
  }
  const limit = resource === 'catalog' ? catalogLimit : pageLimit;
  const timeout = AbortSignal.timeout(30_000);
  const response = await fetch(url, {
    headers,
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  }).catch(() => {
    signal?.throwIfAborted();
    throw new Error(
      'Could not reach the server. Check the direct OPDS URL and browsing permissions, or connect from the Windows app.',
    );
  });
  if (response.status === 401 || response.status === 403)
    throw new Error('The server rejected these credentials.');
  if (!response.ok) throw new Error(`The server returned HTTP ${response.status}.`);
  if (!response.body || Number(response.headers.get('Content-Length')) > limit) {
    void response.body?.cancel().catch(() => {});
    throw new Error('The server response is too large or unavailable.');
  }
  const reader = response.body.getReader();
  try {
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) throw new Error('The server response is too large.');
      chunks.push(new Uint8Array(value));
    }
    return new Blob(chunks).arrayBuffer();
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export async function loadCatalog(connection: OpdsConnection, href: string, signal: AbortSignal) {
  const data = await readResource(connection, href, 'catalog', signal);
  return parseCatalog(new TextDecoder().decode(data), href, connection);
}

export async function loadPage(
  connection: OpdsConnection,
  book: OpdsBook,
  index: number,
  signal?: AbortSignal,
) {
  const data = await readResource(connection, pageUrl(book, index), 'page', signal);
  const header = new Uint8Array(data, 0, Math.min(data.byteLength, 12));
  const prefix = String.fromCharCode(...header);
  let type: string;
  if (prefix.startsWith('\xff\xd8\xff')) type = 'image/jpeg';
  else if (prefix.startsWith('\x89PNG\r\n\x1a\n')) type = 'image/png';
  else if (prefix.startsWith('GIF87a') || prefix.startsWith('GIF89a')) type = 'image/gif';
  else if (prefix.startsWith('RIFF') && prefix.slice(8) === 'WEBP') type = 'image/webp';
  else throw new Error('The server did not return a supported page image.');
  const image = new Blob([data], { type });
  const dimensions = await readImageHeader(image);
  if (!dimensions || !canResizeImage(...dimensions)) {
    throw new Error('The page has unsupported image dimensions.');
  }
  return image;
}

export async function downloadOpdsBook(
  connection: OpdsConnection,
  book: OpdsBook,
  options: ScanOptions,
): Promise<Source> {
  if (book.pages > maxOfflinePages)
    throw new Error('Offline chapters can contain up to 1,000 pages.');
  if (desktopAPI.isDesktop) {
    const onProgress = new Channel<IndexScanProgress>(({ done, total, title }) => {
      options.update?.({ phase: 'discover', done, total, title });
    });
    const path = await nativeRequest(
      (jobId) => invokeCommand('stage_opds_book', { connection, book, jobId, onProgress }),
      options.signal,
    ).catch((error) => {
      releaseFailedChannel(onProgress);
      throw error;
    });
    return fromDesktopFolder(path, options);
  }

  if (!supportsOfflineCopies()) throw new Error('This browser cannot store offline copies.');
  const files = new Map<string, File>();
  let totalBytes = 0;
  for (let index = 0; index < book.pages; index++) {
    const blob = await loadPage(connection, book, index, options.signal);
    totalBytes += blob.size;
    if (totalBytes > bookLimit) throw new Error('The chapter exceeds the 256 MiB download limit.');
    const extension = blob.type === 'image/jpeg' ? 'jpg' : blob.type.slice(6);
    const name = `${String(index + 1).padStart(5, '0')}.${extension}`;
    files.set(`Chapter 1/${name}`, new File([blob], name, { type: blob.type }));
    options.update?.({ phase: 'discover', done: index + 1, total: book.pages, title: book.title });
  }
  return { title: book.title, files, issues: [], keepOffline: true };
}
