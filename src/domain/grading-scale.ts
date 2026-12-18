import { ValidationError } from '@/domain/errors';
import { normalizeRequiredText, validateNonNegativeNumber } from '@/domain/validation';

export type GradingBand = {
  label: string;
  minimumPercentage: number;
  points: number;
};

export type GradingScale = readonly GradingBand[];
export type NormalizedGradingScale = readonly GradingBand[];

export const DEFAULT_GRADING_SCALE: GradingScale = [
  { label: 'A', minimumPercentage: 90, points: 4 },
  { label: 'B', minimumPercentage: 80, points: 3 },
  { label: 'C', minimumPercentage: 70, points: 2 },
  { label: 'D', minimumPercentage: 60, points: 1 },
  { label: 'F', minimumPercentage: 0, points: 0 },
];

export function normalizeGradingScale(scale: GradingScale): NormalizedGradingScale {
  if (!Array.isArray(scale) || scale.length === 0) {
    throw new ValidationError('A grading scale must contain at least one percentage band.');
  }

  const labels = new Set<string>();
  const thresholds = new Set<number>();
  const normalized = scale.map((band) => {
    if (typeof band !== 'object' || band === null) {
      throw new ValidationError('Each grading-scale band must be an object.');
    }
    const label = normalizeRequiredText(band.label, 'Grade label');
    const minimumPercentage = validateNonNegativeNumber(
      band.minimumPercentage,
      `Minimum percentage for "${label}"`
    );
    const points = validateNonNegativeNumber(band.points, `Grade points for "${label}"`);
    const key = label.toUpperCase();
    if (labels.has(key)) {
      throw new ValidationError(`The grading scale contains duplicate grade label "${label}".`);
    }
    if (minimumPercentage > 100 || thresholds.has(minimumPercentage)) {
      throw new ValidationError('Grading-scale thresholds must be unique percentages from 0 to 100.');
    }
    if (points > 4) {
      throw new ValidationError('Grade points must not exceed the 4.0 GPA scale.');
    }
    labels.add(key);
    thresholds.add(minimumPercentage);
    return {
      label,
      minimumPercentage,
      points,
    };
  });

  if (!thresholds.has(0)) {
    throw new ValidationError('A grading scale must define a grade beginning at 0 percent.');
  }
  return normalized.sort((first, second) => second.minimumPercentage - first.minimumPercentage);
}

export function resolveGrade(
  percentage: number,
  scale: NormalizedGradingScale
): GradingBand {
  const value = validateNonNegativeNumber(percentage, 'Grade percentage');
  if (value > 100) {
    throw new ValidationError('Grade percentage must not exceed 100.');
  }
  const band = scale.find((entry) => value >= entry.minimumPercentage);
  if (!band) throw new ValidationError('The percentage does not match the configured grading scale.');
  return band;
}
