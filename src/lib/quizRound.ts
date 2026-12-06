import type { QuizQuestion, WordItem } from '../types';

export const ROUND_SIZE = 30;

export interface QuizRound {
  // The selected source notebook remains stable while reviewing a subset of its questions.
  pool: WordItem[];
  questions: QuizQuestion[];
  index: number;
  answers: Record<number, number>;
  finished: boolean;
  reviewingWrong?: boolean;
}

// Partial Fisher–Yates. Only visited positions need to be stored or swapped.
function* randomOrder<T>(pool: readonly T[], random: () => number): Generator<T> {
  const swaps = new Map<number, number>();
  for (let last = pool.length - 1; last >= 0; last--) {
    const position = Math.floor(random() * (last + 1));
    const index = swaps.get(position) ?? position;
    if (position !== last) swaps.set(position, swaps.get(last) ?? last);
    swaps.delete(last);
    yield pool[index];
  }
}

export function createQuizRound(pool: WordItem[], fallback: WordItem[], random = Math.random): QuizRound {
  const questions: QuizQuestion[] = [];
  for (const word of randomOrder(pool, random)) {
    const options = new Set([word.chinese]);
    if (word.options?.length === 4) {
      for (const meaning of word.options) {
        if (options.size === 4) break;
        if (meaning) options.add(meaning);
      }
    }
    for (const source of [pool.length >= 4 ? pool : fallback, pool.length >= 4 ? fallback : pool]) {
      if (options.size === 4) break;
      for (const other of randomOrder(source, random)) {
        if (other.word !== word.word && other.chinese) options.add(other.chinese);
        if (options.size === 4) break;
      }
    }
    const shuffled = Array.from(randomOrder([...options], random));
    questions.push({ ...word, id: word.id || word.word.toLowerCase(), options: shuffled, correctIndex: shuffled.indexOf(word.chinese) });
    if (questions.length === ROUND_SIZE) break;
  }
  return { pool, questions, index: 0, answers: {}, finished: false };
}

export function summarizeRound(questions: QuizQuestion[], answers: Record<number, number>) {
  let correct = 0;
  const wrong: QuizQuestion[] = [];
  let skipped = 0;
  questions.forEach((question, index) => {
    if (answers[index] === undefined) skipped++;
    else if (answers[index] === question.correctIndex) correct++;
    else wrong.push(question);
  });
  const answered = questions.length - skipped;
  return { correct, wrong, skipped, answered, accuracy: answered ? Math.round(correct / answered * 100) : null };
}
