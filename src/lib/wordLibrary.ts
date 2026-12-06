import type { WordItem } from '../types';
import { getApiUrl } from './apiConfig';

const BOOK_CACHE = 'wordmaster-library-books-v1';
const MAX_CACHED_BOOKS = 6;

export async function readLibraryJson<T>(response: Response): Promise<T> {
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('暂时无法访问官方词库，请稍后重试。');
  }
  return await response.json() as T;
}

interface BookResponse { success?: boolean; words?: WordItem[] }

async function readBook(response: Response): Promise<WordItem[]> {
  const result = await readLibraryJson<BookResponse>(response);
  if (!result.success || !Array.isArray(result.words)) throw new Error('无法读取这本词书。');
  return result.words;
}

async function rememberBook(url: string, response: Response) {
  if (typeof caches === 'undefined') return;
  const cache = await caches.open(BOOK_CACHE);
  await cache.delete(url);
  await cache.put(url, response);
  const entries = await cache.keys();
  await Promise.all(entries.slice(0, Math.max(0, entries.length - MAX_CACHED_BOOKS)).map(entry => cache.delete(entry)));
}

/** Public word books can be reused when the network or upstream is unavailable. */
export async function loadLibraryBook(path: string, signal?: AbortSignal): Promise<WordItem[]> {
  const url = getApiUrl(`/api/wordlibrary/book?path=${encodeURIComponent(path)}`);
  const request = new AbortController();
  const cancel = () => request.abort();
  if (signal?.aborted) cancel();
  signal?.addEventListener('abort', cancel, { once: true });
  const timeout = setTimeout(cancel, 8000);
  try {
    const response = await fetch(url, { signal: request.signal });
    const cacheable = response.ok && response.headers.get('content-type')?.includes('application/json')
      && typeof caches !== 'undefined' ? response.clone() : null;
    const words = await readBook(response);
    if (cacheable) void rememberBook(url, cacheable).catch(() => {});
    return words;
  } catch (error) {
    if (signal?.aborted) throw error;
    if (typeof caches !== 'undefined') {
      const cached = await caches.match(url, { cacheName: BOOK_CACHE }).catch(() => undefined);
      if (cached) return readBook(cached);
    }
    throw new Error('词书暂时无法加载。请联网后重试。', { cause: error });
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', cancel);
  }
}
