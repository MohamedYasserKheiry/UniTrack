import { ValidationError } from '@/domain/errors';
import { normalizeIsoDateTime } from '@/domain/validation';

const millisecondsPerDay = 24 * 60 * 60 * 1000;

export function calculateDaysUntil(dateTime: string, from: Date = new Date()): number {
  const target = new Date(normalizeIsoDateTime(dateTime, 'Target date'));
  if (!(from instanceof Date) || !Number.isFinite(from.getTime())) {
    throw new ValidationError('Reference date must be a valid Date.');
  }
  return Math.max(0, Math.ceil((target.getTime() - from.getTime()) / millisecondsPerDay));
}
