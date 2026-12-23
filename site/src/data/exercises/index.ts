import type { Exercise } from '../../vm/types';
import { ppt2 } from './ppt2';
import { ppt3 } from './ppt3';
import { ppt4Choices, ppt4Tasks } from './ppt4';
import { ppt5 } from './ppt5';
import { originalChoices, originalTasks } from './original';

export const exercises: Exercise[] = [
  ...ppt2,
  ...ppt3,
  ...ppt4Choices,
  ...ppt4Tasks,
  ...ppt5,
  ...originalChoices,
  ...originalTasks,
];

export function sortedExercises(list: Exercise[]): Exercise[] {
  const sourceRank = (s: 'ppt' | 'original') => (s === 'ppt' ? 0 : 1);
  return list.slice().sort((a, b) => {
    if (a.project !== b.project) return a.project - b.project;
    if (a.source !== b.source) return sourceRank(a.source) - sourceRank(b.source);
    return 0;
  });
}
