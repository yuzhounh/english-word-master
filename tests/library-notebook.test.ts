import test from 'node:test';
import assert from 'node:assert/strict';
import type { WordItem, WordListGroup } from '../src/types';
import { findLibraryNotebook, importLibraryNotebook, sameNotebookName } from '../src/lib/libraryNotebook';

const word = (id: string, meaning = id): WordItem => ({
  id, word: id, phonetic: '', chinese: meaning, exampleSentence: '', exampleSentenceCn: '',
});
const notebook = (id: string, name: string, words: WordItem[]): WordListGroup => ({
  id, name, sourceType: 'custom', words, wordCount: words.length, createdAt: 8,
});
const official = { name: '雅思精选', path: '雅思/官方精选' };
const separate = { separate: notebook('official-copy', '', []), builtInNames: [], officialSuffix: '（官方词库）' };

test('a same-name personal notebook keeps its ID and words when the official book is saved separately', () => {
  const personal = notebook('personal', official.name, [word('annotation')]);
  const lists = importLibraryNotebook([personal], official, [word('alpha')], separate);
  assert.equal(lists.length, 2);
  assert.strictEqual(lists[1], personal);
  assert.equal(lists[0].name, '雅思精选（官方词库）');
  assert.equal(findLibraryNotebook(lists, official.path)?.id, 'official-copy');
  assert.strictEqual(importLibraryNotebook(lists, official, [word('alpha')], separate), lists);
});

test('merging into a selected notebook preserves edited definitions and records the source for future imports', () => {
  const personal = notebook('personal', official.name, [word('ALPHA', '我的释义')]);
  const other = notebook('other', '其他词本', [word('other')]);
  const lists = importLibraryNotebook([personal, other], official, [word('alpha', '官方释义'), word('beta')], { mergeInto: 'personal' });
  assert.deepEqual(lists[0].words, [word('ALPHA', '我的释义'), word('beta')]);
  assert.equal(lists[0].createdAt, personal.createdAt);
  assert.equal(lists[0].wordCount, 2);
  assert.strictEqual(lists[1], other);
  assert.equal(findLibraryNotebook(lists, official.path)?.id, 'personal');
  assert.strictEqual(importLibraryNotebook(lists, official, [word('alpha')], separate), lists);
});

test('distinct official sources with the same title get separately named notebooks', () => {
  const first = importLibraryNotebook([], official, [word('alpha')], { ...separate, builtInNames: [official.name] });
  const other = importLibraryNotebook(first, { ...official, path: '另一个来源/精选' }, [word('beta')], {
    ...separate, separate: notebook('another-copy', '', []), builtInNames: [official.name],
  });
  assert.deepEqual(other.map(list => list.name), ['雅思精选（官方词库） 2', '雅思精选（官方词库）']);
  assert.ok(sameNotebookName(' Résumé ', 're\u0301sume\u0301'));
});
