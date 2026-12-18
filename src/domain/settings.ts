import { ValidationError } from '@/domain/errors';

export const APPEARANCE_MODES = ['system', 'light', 'dark'] as const;
export type AppearanceMode = (typeof APPEARANCE_MODES)[number];

export function validateAppearanceMode(value: unknown): AppearanceMode {
  if (value === 'system' || value === 'light' || value === 'dark') return value;
  throw new ValidationError('Choose system, light, or dark appearance.');
}

export function isAppearanceMode(value: unknown): value is AppearanceMode {
  return value === 'system' || value === 'light' || value === 'dark';
}
