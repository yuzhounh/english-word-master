import type { WordItem, WordListGroup } from '../types';
import { lazyModule } from './lazyModule';

interface OfflineWord { w: string; p?: string; us?: string; uk?: string; c: string; e: string; cn: string }
interface BookMetadata { id: string; name: string; source: string; wordCount: number }
interface DefaultVocabulary {
  defaultBook: string;
  books: BookMetadata[];
  wordIds: string[];
  dictionary: Record<string, OfflineWord>;
}
interface RemainingVocabulary {
  books: { id: string; wordIds: string[] }[];
  dictionary: Record<string, OfflineWord>;
}

async function readVocabulary<T>(file: string): Promise<T> {
  const response = await fetch(import.meta.env.BASE_URL + 'offline/' + file);
  if (!response.ok) throw new Error('内置词集文件无法读取，请重试。');
  const bytes = new Uint8Array(await response.arrayBuffer());
  // An APK serves raw gzip bytes. Web hosts may decompress them in transit.
  return bytes[0] === 0x1f && bytes[1] === 0x8b
    ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json()
    : JSON.parse(new TextDecoder().decode(bytes));
}

function makeList(book: BookMetadata, words: WordItem[]): WordListGroup {
  return { id: book.id, name: book.name, description: book.source, sourceType: 'built_in', createdAt: 0, wordCount: book.wordCount, words };
}

function decodeWords(dictionary: Record<string, OfflineWord>) {
  return new Map<string, WordItem>(Object.entries(dictionary).map(([id, item]) => [id, {
    id, word: item.w, phonetic: item.p || item.us || item.uk || '', phoneticUs: item.us,
    phoneticUk: item.uk, chinese: item.c, exampleSentence: item.e, exampleSentenceCn: item.cn,
  }]));
}

function wordsFor(bookIds: string[], words: Map<string, WordItem>, additional?: Map<string, WordItem>) {
  return bookIds.map(id => {
    const word = words.get(id) ?? additional?.get(id);
    if (!word) throw new Error('内置词条缺失：' + id);
    return word;
  });
}

const primary = lazyModule(async () => {
  const source = await readVocabulary<DefaultVocabulary>('vocabulary-default.bin');
  if (!Array.isArray(source.books) || !source.wordIds.length) throw new Error('大学四级词集无法读取。');
  const dictionary = decodeWords(source.dictionary);
  const defaultWords = wordsFor(source.wordIds, dictionary);
  const lists = source.books.map(book => makeList(book, book.id === source.defaultBook ? defaultWords : []));
  return { source, dictionary, lists, defaultWords };
});

const remaining = lazyModule(async () => {
  const [{ source, dictionary, defaultWords }, extra] = await Promise.all([
    primary.load(), readVocabulary<RemainingVocabulary>('vocabulary-remaining.bin'),
  ]);
  const words = decodeWords(extra.dictionary);
  const ids = new Map(extra.books.map(book => [book.id, book.wordIds]));
  return source.books.map(book => {
    if (book.id === source.defaultBook) return makeList(book, defaultWords);
    const wordIds = ids.get(book.id);
    if (!wordIds || wordIds.length !== book.wordCount) throw new Error('内置词集版本不完整。');
    return makeList(book, wordsFor(wordIds, dictionary, words));
  });
});

export const loadDefaultVocabulary = primary.load;
export const loadOfflineVocabulary = remaining.load;
