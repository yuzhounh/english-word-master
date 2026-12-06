import assert from 'node:assert/strict';
import test from 'node:test';
import { createQuizRound, summarizeRound } from '../src/lib/quizRound';
import type { WordItem } from '../src/types';

const word = (index: number): WordItem => ({
  id: 'word' + index, word: 'word' + index, chinese: '释义 ' + index,
  phonetic: '', exampleSentence: '', exampleSentenceCn: '',
});

test('a large vocabulary draws a unique round and distractors without sorting or scanning the pool per question', () => {
  const words = Array.from({ length: 6293 }, (_, index) => word(index));
  let randomCalls = 0;
  const round = createQuizRound(words, [], () => { randomCalls++; return 0; });
  assert.equal(round.questions.length, 30);
  assert.equal(new Set(round.questions.map(question => question.id)).size, 30);
  assert.ok(randomCalls < 500);
  for (const question of round.questions) {
    assert.equal(new Set(question.options).size, 4);
    assert.equal(question.options[question.correctIndex], question.chinese);
  }
});

test('short rounds keep distinct options and report skipped items separately from accuracy', () => {
  const round = createQuizRound([word(1), word(2), word(3)], [word(1), word(4), word(5), word(6)]);
  assert.equal(round.questions.length, 3);
  assert.ok(round.questions.every(question => question.options.length === 4));
  assert.equal(summarizeRound(round.questions, {}).accuracy, null);
  const result = summarizeRound(round.questions, {
    0: round.questions[0].correctIndex,
    1: (round.questions[1].correctIndex + 1) % 4,
  });
  assert.equal(result.accuracy, 50);
  assert.equal(result.answered, 2);
  assert.equal(result.skipped, 1);
  assert.equal(result.wrong.length, 1);
});
