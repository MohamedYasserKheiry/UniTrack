import type { ClassSession } from '@/repositories/class-schedule-repository';

export const scheduleWeekdays = [
  { value: 1, name: 'Monday', short: 'Mon' },
  { value: 2, name: 'Tuesday', short: 'Tue' },
  { value: 3, name: 'Wednesday', short: 'Wed' },
  { value: 4, name: 'Thursday', short: 'Thu' },
  { value: 5, name: 'Friday', short: 'Fri' },
  { value: 6, name: 'Saturday', short: 'Sat' },
  { value: 0, name: 'Sunday', short: 'Sun' },
] as const;

export function getLocalDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getScheduleWeekStart(date: Date): string {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  const daysSinceMonday = (monday.getDay() + 6) % 7;
  monday.setDate(monday.getDate() - daysSinceMonday);
  return getLocalDateString(monday);
}

export function getScheduleDateForWeekday(weekStart: string, weekday: number): string {
  const date = new Date(`${weekStart}T12:00:00`);
  const offset = (weekday - date.getDay() + 7) % 7;
  date.setDate(date.getDate() + offset);
  return getLocalDateString(date);
}

export function getSessionsForWeekday(
  sessions: ClassSession[],
  weekday: number
): ClassSession[] {
  return sessions
    .filter((session) => session.dayOfWeek === weekday)
    .sort((first, second) => first.startsAt.localeCompare(second.startsAt));
}

export function getUpcomingSessionsForToday(
  sessions: ClassSession[],
  now: Date
): ClassSession[] {
  const weekday = now.getDay();
  const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return getSessionsForWeekday(sessions, weekday).filter((session) => session.startsAt >= currentTime);
}
