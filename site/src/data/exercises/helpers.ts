import type { ChoiceExercise, TaskExercise, TaskStep } from '../../vm/types';

export const st = (text: string, answer: string, hint?: string): TaskStep => ({ text, answer, hint });

export function task(o: Omit<TaskExercise, 'kind' | 'source'> & { source?: 'ppt' | 'original' }): TaskExercise {
  return { kind: 'task', source: o.source ?? 'ppt', ...o };
}

export function choice(o: Omit<ChoiceExercise, 'kind' | 'source'> & { source?: 'ppt' | 'original' }): ChoiceExercise {
  return { kind: 'choice', source: o.source ?? 'ppt', ...o };
}

export function opts(...pairs: [string, string][]): { key: string; text: string }[] {
  return pairs.map(([key, text]) => ({ key, text }));
}
