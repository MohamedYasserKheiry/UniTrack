import { ValidationError } from '@/domain/errors';
import { calculateGpa } from '@/domain/gpa';

describe('calculateGpa', () => {
  it('weights grade points by each course credit amount', () => {
    expect(
      calculateGpa([
        { gradePoints: 4, credits: 3 },
        { gradePoints: 3, credits: 4 },
      ])
    ).toBeCloseTo(24 / 7);
  });

  it('returns null for empty or zero-credit grade sets', () => {
    expect(calculateGpa([])).toBeNull();
    expect(calculateGpa([{ gradePoints: 4, credits: 0 }])).toBeNull();
  });

  it('rejects missing or invalid grade points and credits', () => {
    expect(() => calculateGpa([{ gradePoints: null, credits: 3 }])).toThrow(ValidationError);
    expect(() => calculateGpa([{ gradePoints: Number.NaN, credits: 3 }])).toThrow(
      ValidationError
    );
    expect(() => calculateGpa([{ gradePoints: 3, credits: -1 }])).toThrow(ValidationError);
  });
});
