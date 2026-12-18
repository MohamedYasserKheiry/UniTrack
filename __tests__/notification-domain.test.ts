import {
  createScheduledReminders,
  formatReminderInterval,
  getReminderDate,
  type NotificationPreferences,
} from '@/domain/notifications';

const preferences: NotificationPreferences = {
  enabled: true,
  examsEnabled: true,
  classesEnabled: true,
  deadlinesEnabled: true,
  examIntervals: [1440, 60],
  classIntervals: [15],
  deadlineIntervals: [60],
};

describe('notification reminder domain logic', () => {
  const now = new Date('2027-04-01T10:00:00.000Z');

  it('only creates enabled category reminders scheduled in the future', () => {
    const reminders = createScheduledReminders(
      [
        {
          category: 'exam',
          eventId: 'exam-1',
          occurrence: new Date('2027-04-02T12:00:00.000Z'),
          title: 'Midterm',
          body: 'Chemistry',
          destination: '/exam-form?id=exam-1',
        },
        {
          category: 'class',
          eventId: 'class-1',
          occurrence: new Date('2027-04-01T10:10:00.000Z'),
          title: 'Lecture',
          body: 'Chemistry',
          destination: '/schedule-form?id=class-1',
        },
        {
          category: 'deadline',
          eventId: 'assignment-1',
          occurrence: new Date('2027-04-01T12:00:00.000Z'),
          title: 'Lab report',
          body: 'Chemistry',
          destination: '/assignment-form?id=assignment-1',
        },
      ],
      { ...preferences, classesEnabled: false },
      now
    );

    expect(reminders.map(({ category }) => category)).toEqual(['exam', 'exam', 'deadline']);
    expect(reminders.every(({ scheduledFor }) => scheduledFor > now)).toBe(true);
    expect(reminders[0]?.scheduleKey).toBe(
      `exam:exam-1:2027-04-02T12:00:00.000Z:1440`
    );
  });

  it('omits reminders with invalid or elapsed schedule times', () => {
    expect(getReminderDate(new Date('invalid'), 15, now)).toBeNull();
    expect(getReminderDate(new Date('2027-04-01T10:15:00Z'), 15, now)).toBeNull();
    expect(getReminderDate(new Date('2027-04-02T10:00:00Z'), 0, now)).toBeNull();
  });

  it('formats intervals as days, hours, or minutes', () => {
    expect(formatReminderInterval(1440)).toBe('1 day before');
    expect(formatReminderInterval(120)).toBe('2 hours before');
    expect(formatReminderInterval(15)).toBe('15 minutes before');
  });
});
