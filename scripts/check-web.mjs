import { pathToFileURL } from 'node:url';

const cloudflare = 'https://english-word-master.pages.dev';

export async function checkWeb(origin, fetcher = fetch) {
  const base = new URL(origin);
  const requiresGateway = base.origin === cloudflare;
  const json = async (pathname) => {
    const response = await fetcher(new URL(pathname, base), { signal: AbortSignal.timeout(15000) });
    const type = response.headers.get('content-type');
    if (!response.ok || !type?.includes('application/json')) {
      throw new Error(`${pathname} returned ${response.status} ${type || 'without Content-Type'}; expected JSON.`);
    }
    if (requiresGateway && response.headers.get('x-wordmaster-runtime') !== 'vercel-via-cloudflare-pages') {
      throw new Error('The Cloudflare Pages gateway did not handle the API request.');
    }
    return response.json();
  };

  const [health, library, dictionary] = await Promise.all([
    json('/api/health'), json('/api/wordlibrary/tree'), json('/api/word-dictionary/stats'),
  ]);
  if (health.status !== 'ok' || !library.success || !Array.isArray(library.tree) ||
      !dictionary.success || !(dictionary.total > 0)) {
    throw new Error('Health, library or dictionary JSON failed its content check.');
  }
  const findBook = nodes => {
    for (const node of nodes) {
      if (node.type === 'book' && node.path) return node;
      const child = node.children && findBook(node.children);
      if (child) return child;
    }
  };
  const book = findBook(library.tree);
  if (!book) throw new Error('The library did not contain a book to open.');
  const result = await json(`/api/wordlibrary/book?path=${encodeURIComponent(book.path)}`);
  if (!result.success || !Array.isArray(result.words) || !result.words.some(word => word.word && word.chinese)) {
    throw new Error('Opening the library book did not return usable words.');
  }
  return { origin: base.origin, dictionaryWords: dictionary.total, book: book.name, bookWords: result.words.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(await checkWeb(process.argv[2] || cloudflare), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
