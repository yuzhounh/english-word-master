import assert from 'node:assert/strict';
import test from 'node:test';
import { guestLearningToImport, mergeCloudRecords, readLearningRecords, saveLearningRecords } from '../src/lib/learningRecords';
import type { MasteredWordItem, WrongWordItem } from '../src/types';

const word = (id: string) => ({ id, word: id, phonetic: '', chinese: '释义', exampleSentence: '', exampleSentenceCn: '' });
const wrong = (id: string, lastErrorAt = 1): WrongWordItem => ({ ...word(id), createdAt: 1, errorCount: 1, lastErrorAt });
const mastered = (id: string): MasteredWordItem => ({ ...word(id), masteredAt: 2 });

test('guest and legacy data stay outside new or existing signed-in accounts until explicitly copied', () => {
  const values = new Map([['wordmaster_wrong_words_v1', JSON.stringify([wrong('legacy')])]]);
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: values.set.bind(values) };
  saveLearningRecords(storage, 'A', { wrong: [wrong('private')], mastered: [] });
  assert.deepEqual(readLearningRecords(storage, 'B'), { wrong: [], mastered: [] });
  assert.deepEqual(readLearningRecords(storage, null).wrong.map(item => item.id), ['legacy']);
  assert.deepEqual(readLearningRecords(storage, 'A').wrong.map(item => item.id), ['private']);
});

test('a server snapshot represents moves and deletions, including overlaps left by old clients', () => {
  const snapshot = mergeCloudRecords([wrong('known'), wrong('relearn', 3)], [mastered('known'), mastered('relearn')]);
  assert.deepEqual(snapshot.wrong.map(item => item.id), ['relearn']);
  assert.deepEqual(snapshot.mastered.map(item => item.id), ['known']);
  assert.deepEqual(mergeCloudRecords([], []), { wrong: [], mastered: [] });
  assert.deepEqual(guestLearningToImport({ wrong: [wrong('known'), wrong('new')], mastered: [] }, snapshot).wrong.map(item => item.id),
    ['new']);
});
