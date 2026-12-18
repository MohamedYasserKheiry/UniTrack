import {
  getScheduleDateForWeekday,
  getScheduleWeekStart,
  getSessionsForWeekday,
  getUpcomingSessionsForToday,
} from '@/domain/schedule';

const session = (id: string, dayOfWeek: number, startsAt: string) => ({
  id,
  courseId: 'course-1',
  title: id,
  dayOfWeek,
  startsAt,
  endsAt: '23:59',
  location: null,
  startDate: null,
  endDate: null,
  createdAt: '',
  updatedAt: '',
});

it('calculates a Monday-based week while preserving the database weekday convention', () => {
  const date = new Date(2026, 11, 17, 20, 0);
  const weekStart = getScheduleWeekStart(date);
  expect(weekStart).toBe('2026-12-14');
  expect(getScheduleDateForWeekday(weekStart, 0)).toBe('2026-12-20');
  expect(getScheduleDateForWeekday(weekStart, 1)).toBe('2026-12-14');
});

it('filters weekday sessions in chronological order and returns only today’s upcoming classes', () => {
  const sessions = [
    session('later', 4, '14:00'),
    session('other-day', 5, '09:00'),
    session('earlier', 4, '08:00'),
    session('soon', 4, '10:00'),
  ];

  expect(getSessionsForWeekday(sessions, 4).map(({ id }) => id)).toEqual([
    'earlier',
    'soon',
    'later',
  ]);
  expect(getUpcomingSessionsForToday(sessions, new Date(2026, 11, 17, 9, 30)).map(({ id }) => id))
    .toEqual(['soon', 'later']);
});
