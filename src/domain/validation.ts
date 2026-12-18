import { ValidationError } from '@/domain/errors';

export function normalizeIdentifier(value: string, label = 'ID'): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ValidationError(`${label} is required.`);
  }
  return value.trim();
}

export function normalizeRequiredText(value: string, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ValidationError(`${label} is required.`);
  }
  return value.trim();
}

export function normalizeOptionalText(
  value: string | null | undefined,
  label: string
): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') {
    throw new ValidationError(`${label} must be text.`);
  }
  return value.trim() || null;
}

export function validateNonNegativeNumber(value: number, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new ValidationError(`${label} must be a finite, non-negative number.`);
  }
  return value;
}

export function normalizeIsoDate(value: string, label: string): string {
  if (typeof value !== 'string') {
    throw new ValidationError(`${label} must use YYYY-MM-DD format.`);
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match || !isValidCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]))) {
    throw new ValidationError(`${label} must be a valid date in YYYY-MM-DD format.`);
  }
  return value;
}

export function normalizeTime(value: string, label: string): string {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new ValidationError(`${label} must be a valid 24-hour time in HH:mm format.`);
  }
  return value;
}

export function validateWeekday(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > 6) {
    throw new ValidationError('Weekday must be an integer from 0 (Sunday) to 6 (Saturday).');
  }
  return value;
}

export function normalizeIsoDateTime(value: string, label: string): string {
  if (typeof value !== 'string') {
    throw new ValidationError(`${label} must be an ISO 8601 date and time with a timezone.`);
  }
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-](\d{2}):(\d{2}))$/.exec(
      value
    );
  if (!match) {
    throw new ValidationError(`${label} must be an ISO 8601 date and time with a timezone.`);
  }

  const [, yearText, monthText, dayText, hourText, minuteText, secondText, , offsetHourText, offsetMinuteText] =
    match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText ?? 0);
  const offsetHour = Number(offsetHourText ?? 0);
  const offsetMinute = Number(offsetMinuteText ?? 0);
  const invalidDate =
    !isValidCalendarDate(year, month, day) ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    offsetHour > 14 ||
    offsetMinute > 59 ||
    (offsetHour === 14 && offsetMinute !== 0);

  const parsed = new Date(value);
  if (invalidDate || !Number.isFinite(parsed.getTime())) {
    throw new ValidationError(`${label} must be a valid ISO 8601 date and time.`);
  }
  return parsed.toISOString();
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1 || month < 1 || month > 12) return false;
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day >= 1 && day <= (daysInMonth[month - 1] ?? 0);
}
