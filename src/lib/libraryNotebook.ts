import type { WordItem, WordListGroup } from '../types';

export type LibraryBook = Pick<Required<WordListGroup>, 'name' | 'path'>;

const normalizedName = (name: string) => name.trim().normalize('NFC').toLowerCase();

export function sameNotebookName(first: string, second: string) {
  return normalizedName(first) === normalizedName(second);
}

export function findLibraryNotebook(lists: readonly WordListGroup[], path: string) {
  return lists.find(list => list.sourceType !== 'built_in' && (list.libraryPaths?.includes(path) || list.path === path));
}

export function separateLibraryNotebookName(name: string, names: readonly string[], officialSuffix: string) {
  const used = new Set(names.map(normalizedName));
  if (!used.has(normalizedName(name))) return name;
  const base = name + officialSuffix;
  let candidate = base;
  for (let index = 2; used.has(normalizedName(candidate)); index++) candidate = `${base} ${index}`;
  return candidate;
}

export function importLibraryNotebook(
  lists: WordListGroup[],
  book: LibraryBook,
  words: WordItem[],
  choice: { separate: WordListGroup; builtInNames: readonly string[]; officialSuffix: string } | { mergeInto: string },
): WordListGroup[] {
  if (words.length === 0 || findLibraryNotebook(lists, book.path)) return lists;

  if ('mergeInto' in choice) {
    return lists.map(list => {
      if (list.id !== choice.mergeInto || list.sourceType === 'built_in') return list;
      const membership = new Map(list.words.map(word => [(word.id || word.word).trim().toLowerCase(), word]));
      for (const word of words) {
        const key = (word.id || word.word).trim().toLowerCase();
        if (!membership.has(key)) membership.set(key, word);
      }
      return { ...list, words: [...membership.values()], wordCount: membership.size,
        libraryPaths: [...new Set([...(list.libraryPaths ?? []), book.path])] };
    });
  }

  const name = separateLibraryNotebookName(book.name, [...lists.map(list => list.name), ...choice.builtInNames], choice.officialSuffix);
  return [{ ...choice.separate, name, words, wordCount: words.length, libraryPaths: [book.path] }, ...lists];
}
