import type { ProjectId } from '../vm/types';

export type ExerciseRecord = {
  id: string;
  kind: 'task' | 'choice';
  exerciseId: string;
  title: string;
  sourceRef: string;
  source: 'ppt' | 'original';
  project: ProjectId;
  time: number;
  // 实操题
  passed?: number;
  total?: number;
  failedLabels?: string[];
  // 选择题
  chosen?: string;
  answer?: string;
  correct?: boolean;
};

const KEY = 'linux-review.records.v1';
const MAX_RECORDS = 300;

export function newRecordId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function loadRecords(): ExerciseRecord[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is ExerciseRecord =>
        !!r &&
        typeof r === 'object' &&
        typeof (r as ExerciseRecord).id === 'string' &&
        typeof (r as ExerciseRecord).exerciseId === 'string' &&
        typeof (r as ExerciseRecord).time === 'number',
    );
  } catch {
    return [];
  }
}

export function saveRecords(list: ExerciseRecord[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_RECORDS)));
  } catch {
    // 忽略存储失败（如隐私模式）
  }
}
