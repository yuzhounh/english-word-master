import type { MasteredWordItem, WrongWordItem } from '../types';

export interface LearningRecords { wrong: WrongWordItem[]; mastered: MasteredWordItem[] }

const RECORDS_KEY = 'wordmaster_learning_records_v2';
type RecordStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function accountKey(key: string, uid: string | null) {
  return uid ? `${key}:account:${uid}` : key;
}

function readArray<T>(value: string | null): T[] {
  const parsed = JSON.parse(value || '[]');
  return Array.isArray(parsed) ? parsed : [];
}

export function readLearningRecords(storage: RecordStorage, uid: string | null): LearningRecords {
  try {
    const saved = storage.getItem(accountKey(RECORDS_KEY, uid));
    if (saved !== null) {
      const data = JSON.parse(saved);
      if (Array.isArray(data?.wrong) && Array.isArray(data?.mastered)) {
        return mergeCloudRecords(data.wrong, data.mastered);
      }
    }
    if (!uid) {
      return mergeCloudRecords(
        readArray<WrongWordItem>(storage.getItem('wordmaster_wrong_words_v1')),
        readArray<MasteredWordItem>(storage.getItem('wordmaster_mastered_words_v1')),
      );
    }
  } catch (error) {
    console.error('学习记录读取失败', error);
  }
  return { wrong: [], mastered: [] };
}

export function saveLearningRecords(storage: RecordStorage, uid: string | null, records: LearningRecords) {
  storage.setItem(accountKey(RECORDS_KEY, uid), JSON.stringify(records));
}

/** Older clients could leave both records present. Keep the most recent status. */
export function mergeCloudRecords(wrong: WrongWordItem[], mastered: MasteredWordItem[]): LearningRecords {
  const study = new Map(wrong.map(word => [word.id, word]));
  const known = new Map(mastered.map(word => [word.id, word]));
  for (const word of known.values()) {
    const other = study.get(word.id);
    if (!other) continue;
    if (other.lastErrorAt > word.masteredAt) known.delete(word.id);
    else study.delete(word.id);
  }
  return { wrong: [...study.values()], mastered: [...known.values()] };
}

export function guestLearningToImport(guest: LearningRecords, account: LearningRecords): LearningRecords {
  const known = new Set([...account.wrong, ...account.mastered].map(word => word.id));
  return {
    wrong: guest.wrong.filter(word => !known.has(word.id)),
    mastered: guest.mastered.filter(word => !known.has(word.id)),
  };
}
