import { ValidationError } from '@/domain/errors';

export type NotificationCategory = 'exam' | 'class' | 'deadline';
export type ReminderInterval = number;

export type NotificationPreferences = {
  enabled: boolean;
  examsEnabled: boolean;
  classesEnabled: boolean;
  deadlinesEnabled: boolean;
  examIntervals: ReminderInterval[];
  classIntervals: ReminderInterval[];
  deadlineIntervals: ReminderInterval[];
};

export type NotificationHistoryItem = {
  id: string;
  notificationId: string;
  category: NotificationCategory;
  eventId: string;
  title: string;
  body: string;
  destination: string;
  scheduledFor: string;
  receivedAt: string;
  readAt: string | null;
};

export type ReminderOccurrence = {
  category: NotificationCategory;
  eventId: string;
  occurrence: Date;
  title: string;
  body: string;
  destination: string;
};

export type ScheduledReminder = ReminderOccurrence & {
  intervalMinutes: number;
  scheduledFor: Date;
  scheduleKey: string;
};

export function validateReminderIntervals(
  value: readonly number[],
  category: string
): ReminderInterval[] {
  if (
    !Array.isArray(value) ||
    value.some(
      (minutes) =>
        !Number.isInteger(minutes) ||
        minutes <= 0 ||
        minutes > 10080
    )
  ) {
    throw new ValidationError(`Choose valid ${category} reminder intervals.`);
  }
  return [...new Set(value)].sort((first, second) => second - first);
}

export function parseReminderIntervals(
  value: string,
  category: string
): ReminderInterval[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch (error) {
    throw new ValidationError(`Saved ${category} reminder intervals are invalid: ${String(error)}`);
  }
  if (!Array.isArray(parsed) || parsed.some((interval) => typeof interval !== 'number')) {
    throw new ValidationError(`Saved ${category} reminder intervals are invalid.`);
  }
  try {
    return validateReminderIntervals(parsed, category);
  } catch {
    throw new ValidationError(`Saved ${category} reminder intervals are invalid.`);
  }
}

export function getReminderDate(
  occurrence: Date,
  intervalMinutes: number,
  now: Date
): Date | null {
  if (!Number.isFinite(occurrence.getTime()) || !Number.isInteger(intervalMinutes) || intervalMinutes <= 0) {
    return null;
  }
  const scheduledFor = new Date(occurrence.getTime() - intervalMinutes * 60_000);
  return scheduledFor.getTime() <= now.getTime() ? null : scheduledFor;
}

export function createScheduledReminders(
  occurrences: readonly ReminderOccurrence[],
  preferences: NotificationPreferences,
  now: Date
): ScheduledReminder[] {
  if (!preferences.enabled) return [];
  const reminders: ScheduledReminder[] = [];

  for (const occurrence of occurrences) {
    const config = getCategoryConfiguration(occurrence.category, preferences);
    if (!config.enabled) continue;

    for (const intervalMinutes of config.intervals) {
      const scheduledFor = getReminderDate(occurrence.occurrence, intervalMinutes, now);
      if (!scheduledFor) continue;
      reminders.push({
        ...occurrence,
        intervalMinutes,
        scheduledFor,
        scheduleKey: [
          occurrence.category,
          occurrence.eventId,
          occurrence.occurrence.toISOString(),
          intervalMinutes,
        ].join(':'),
      });
    }
  }
  return reminders;
}

export function formatReminderInterval(minutes: number): string {
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return `${days} day${days === 1 ? '' : 's'} before`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${hours} hour${hours === 1 ? '' : 's'} before`;
  }
  return `${minutes} minutes before`;
}

function getCategoryConfiguration(
  category: NotificationCategory,
  preferences: NotificationPreferences
): { enabled: boolean; intervals: ReminderInterval[] } {
  if (category === 'exam') {
    return { enabled: preferences.examsEnabled, intervals: preferences.examIntervals };
  }
  if (category === 'class') {
    return { enabled: preferences.classesEnabled, intervals: preferences.classIntervals };
  }
  return { enabled: preferences.deadlinesEnabled, intervals: preferences.deadlineIntervals };
}

