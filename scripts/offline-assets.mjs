import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';

export const DEFAULT_ASSET = 'offline/vocabulary-default.bin';
export const REMAINING_ASSET = 'offline/vocabulary-remaining.bin';

export function splitVocabulary(payload) {
  const defaultBook = payload.books.find(book => book.id === payload.defaultBook);
  if (payload.version !== 1 || !defaultBook?.wordIds.length) throw new Error('Invalid bundled vocabulary');
  const defaultIds = new Set(defaultBook.wordIds);
  const primary = {
    defaultBook: defaultBook.id,
    wordIds: defaultBook.wordIds,
    books: payload.books.map(({ id, name, source, wordIds }) => ({ id, name, source, wordCount: wordIds.length })),
    dictionary: Object.fromEntries(defaultBook.wordIds.map(id => [id, payload.dictionary[id]])),
  };
  const remaining = {
    books: payload.books.filter(book => book.id !== defaultBook.id),
    dictionary: Object.fromEntries(Object.entries(payload.dictionary).filter(([id]) => !defaultIds.has(id))),
  };
  return [primary, remaining];
}

export function offlineAssets() {
  const source = readFileSync(new URL('../data/offline/vocabulary.bin', import.meta.url));
  const [primary, remaining] = splitVocabulary(JSON.parse(gunzipSync(source)));
  const assets = new Map([
    [DEFAULT_ASSET, gzipSync(JSON.stringify(primary), { level: 9 })],
    [REMAINING_ASSET, gzipSync(JSON.stringify(remaining), { level: 9 })],
  ]);
  return {
    name: 'wordmaster-offline-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = req.url?.split('?')[0]?.slice(1);
        if (!assets.has(file)) return next();
        res.setHeader('Content-Type', 'application/octet-stream');
        res.end(assets.get(file));
      });
    },
    generateBundle(_, bundle) {
      for (const [fileName, bytes] of assets) this.emitFile({ type: 'asset', fileName, source: bytes });

      const compiled = Object.keys(bundle).filter(name => name.startsWith('assets/') && /\.(js|css)$/.test(name));
      const required = ['index.html', 'manifest.json', 'logo.svg', 'favicon.svg', 'favicon.png', 'apple-touch-icon.png',
        'icon-192.png', 'icon-512.png', DEFAULT_ASSET, ...compiled.filter(name => !/\/(firebase-store|firestoreClient)-/.test(name))];
      const worker = readFileSync(new URL('../src/service-worker.js', import.meta.url), 'utf8');
      const versionHash = createHash('sha256').update(source).update(worker).update(JSON.stringify(required));
      versionHash.update(readFileSync(new URL('../index.html', import.meta.url)));
      for (const file of required.filter(name => !name.startsWith('assets/') && name !== 'index.html' && name !== DEFAULT_ASSET)) {
        versionHash.update(readFileSync(new URL('../public/' + file, import.meta.url)));
      }
      const version = versionHash.digest('hex').slice(0, 20);
      const config = { version, required, optional: [REMAINING_ASSET, ...compiled.filter(name => !required.includes(name))] };
      this.emitFile({ type: 'asset', fileName: 'service-worker.js', source: worker.replace('__OFFLINE_MANIFEST__', JSON.stringify(config)) });
    },
  };
}
