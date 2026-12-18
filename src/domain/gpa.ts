import { ValidationError } from '@/domain/errors';
import { validateNonNegativeNumber } from '@/domain/validation';

export type GpaEntry = {
  credits: number;
  gradePoints: number | null;
};

export function calculateGpa(entries: readonly GpaEntry[]): number | null {
  let weightedPoints = 0;
  let totalCredits = 0;

  for (const entry of entries) {
    const credits = validateNonNegativeNumber(entry.credits, 'Course credits');
    if (entry.gradePoints === null) {
      throw new ValidationError('Every grade entry must have valid grade points to calculate GPA.');
    }
    const gradePoints = validateNonNegativeNumber(entry.gradePoints, 'Grade points');
    weightedPoints += gradePoints * credits;
    totalCredits += credits;
  }

  return totalCredits === 0 ? null : weightedPoints / totalCredits;
}
