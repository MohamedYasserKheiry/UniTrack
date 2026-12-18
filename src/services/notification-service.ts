import {
  AndroidImportance,
  IosAuthorizationStatus,
  SchedulableTriggerInputTypes,
  cancelScheduledNotificationAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
} from 'expo-notifications';
import { Platform } from 'react-native';

import {
  createScheduledReminders,
  type NotificationCategory,
  type NotificationHistoryItem,
  type ReminderOccurrence,
} from '@/domain/notifications';
import { getLocalDateString, getScheduleDateForWeekday, getScheduleWeekStart } from '@/domain/schedule';
import type { TransactionalRepositoryDatabase } from '@/repositories/repository-utils';
import { AssignmentRepository } from '@/repositories/assignment-repository';
import { ClassScheduleRepository } from '@/repositories/class-schedule-repository';
import { CourseRepository } from '@/repositories/course-repository';
import { ExamRepository } from '@/repositories/exam-repository';
import { NotificationRepository } from '@/repositories/notification-repository';

export const ACADEMIC_NOTIFICATION_CHANNEL = 'academic-reminders';
export const CLASS_REMINDER_HORIZON_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;
const synchronizationTails = new WeakMap<
  TransactionalRepositoryDatabase,
  Promise<void>
>();

type NotificationData = {
  category: NotificationCategory;
  eventId: string;
  destination: string;
  scheduledFor: string;
};

export async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'android') {
    await setNotificationChannelAsync(ACADEMIC_NOTIFICATION_CHANNEL, {
      name: 'Academic reminders',
      description: 'Reminders for exams, classes, and academic deadlines.',
      importance: AndroidImportance.DEFAULT,
      vibrationPattern: [0, 180, 120, 180],
      lightColor: '#5149D8',
    });
  }

  const existing = await getPermissionsAsync();
  if (existing.granted || existing.ios?.status === IosAuthorizationStatus.PROVISIONAL) {
    return true;
  }

  const requested = await requestPermissionsAsync();
  return (
    requested.granted ||
    requested.ios?.status === IosAuthorizationStatus.PROVISIONAL
  );
}

export async function getNotificationPermissionStatus(): Promise<'granted' | 'denied' | 'unknown'> {
  const permission = await getPermissionsAsync();
  if (
    permission.granted ||
    permission.ios?.status === IosAuthorizationStatus.PROVISIONAL
  ) {
    return 'granted';
  }
  return permission.status === 'undetermined' ? 'unknown' : 'denied';
}

export class AcademicNotificationService {
  private readonly notifications: NotificationRepository;

  constructor(private readonly database: TransactionalRepositoryDatabase) {
    this.notifications = new NotificationRepository(database);
  }

  async synchronize(now = new Date()): Promise<void> {
    const previous = synchronizationTails.get(this.database) ?? Promise.resolve();
    const current = previous.catch(() => undefined).then(() => this.synchronizeNow(now));
    synchronizationTails.set(this.database, current);
    try {
      await current;
    } finally {
      if (synchronizationTails.get(this.database) === current) {
        synchronizationTails.delete(this.database);
      }
    }
  }

  private async synchronizeNow(now: Date): Promise<void> {
    const [preferences, existing] = await Promise.all([
      this.notifications.getPreferences(),
      this.notifications.getScheduled(),
    ]);

    for (const scheduled of existing) {
      await cancelScheduledNotificationAsync(scheduled.notificationId);
    }

    const permission = await getNotificationPermissionStatus();
    if (!preferences.enabled || permission !== 'granted') {
      await this.notifications.replaceScheduled([]);
      return;
    }

    if (Platform.OS === 'android') {
      await setNotificationChannelAsync(ACADEMIC_NOTIFICATION_CHANNEL, {
        name: 'Academic reminders',
        description: 'Reminders for exams, classes, and academic deadlines.',
        importance: AndroidImportance.DEFAULT,
        vibrationPattern: [0, 180, 120, 180],
        lightColor: '#5149D8',
      });
    }

    const occurrences = await this.getOccurrences(now);
    const reminders = createScheduledReminders(occurrences, preferences, now);
    const created: {
      notificationId: string;
      scheduleKey: string;
      category: NotificationCategory;
      eventId: string;
      scheduledFor: string;
    }[] = [];
    try {
      for (const reminder of reminders) {
        const notificationId = await scheduleNotificationAsync({
          content: {
            title: reminder.title,
            body: reminder.body,
            data: {
              category: reminder.category,
              eventId: reminder.eventId,
              destination: reminder.destination,
              scheduledFor: reminder.scheduledFor.toISOString(),
            } satisfies NotificationData,
            sound: true,
          },
          trigger: {
            type: SchedulableTriggerInputTypes.DATE,
            date: reminder.scheduledFor,
            ...(Platform.OS === 'android' ? { channelId: ACADEMIC_NOTIFICATION_CHANNEL } : {}),
          },
        });
        created.push({
          notificationId,
          scheduleKey: reminder.scheduleKey,
          category: reminder.category,
          eventId: reminder.eventId,
          scheduledFor: reminder.scheduledFor.toISOString(),
        });
      }

      await this.notifications.replaceScheduled(created);
    } catch (error) {
      await Promise.all(
        created.map(({ notificationId }) =>
          cancelScheduledNotificationAsync(notificationId)
        )
      );
      throw error;
    }
  }

  private async getOccurrences(now: Date): Promise<ReminderOccurrence[]> {
    const occurrences: ReminderOccurrence[] = [];
    const courseRepository = new CourseRepository(this.database);
    const [activeCourses, archivedCourses] = await Promise.all([
      courseRepository.getAllActive(),
      courseRepository.getAllArchived(),
    ]);
    const courseNames = new Map(
      [...activeCourses, ...archivedCourses].map((course) => [course.id, course.name])
    );

    const [exams, assignments] = await Promise.all([
      new ExamRepository(this.database).getUpcoming(now.toISOString()),
      new AssignmentRepository(this.database).getAll(),
    ]);
    for (const exam of exams) {
      const courseName = courseNames.get(exam.courseId) ?? 'Course';
      occurrences.push({
        category: 'exam',
        eventId: exam.id,
        occurrence: new Date(exam.startsAt),
        title: `Upcoming exam: ${exam.title}`,
        body: `${courseName} · ${formatDateTime(new Date(exam.startsAt))}`,
        destination: `/exam-form?id=${encodeURIComponent(exam.id)}`,
      });
    }

    for (const assignment of assignments) {
      if (assignment.status === 'completed') continue;
      const due = new Date(assignment.dueAt);
      if (due.getTime() <= now.getTime()) continue;
      const courseName = courseNames.get(assignment.courseId) ?? 'Course';
      occurrences.push({
        category: 'deadline',
        eventId: assignment.id,
        occurrence: due,
        title: `Upcoming deadline: ${assignment.title}`,
        body: `${courseName} · Due ${formatDateTime(due)}`,
        destination: `/assignment-form?id=${encodeURIComponent(assignment.id)}`,
      });
    }

    const scheduleRepository = new ClassScheduleRepository(this.database);
    const horizon = new Date(now.getTime() + CLASS_REMINDER_HORIZON_DAYS * DAY_MS);
    const queriedWeeks = new Set<string>();
    for (let dayOffset = 0; dayOffset <= CLASS_REMINDER_HORIZON_DAYS; dayOffset += 1) {
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, 12);
      const dateString = getLocalDateString(date);
      const weekStart = getScheduleWeekStart(date);
      if (queriedWeeks.has(weekStart)) continue;
      queriedWeeks.add(weekStart);

      const sessions = await scheduleRepository.getWeeklySchedule(weekStart);
      for (const session of sessions) {
        const occurrenceDate = getScheduleDateForWeekday(weekStart, session.dayOfWeek);
        if (occurrenceDate < dateString || occurrenceDate > getLocalDateString(horizon)) continue;
        if (session.startDate && occurrenceDate < session.startDate) continue;
        if (session.endDate && occurrenceDate > session.endDate) continue;
        const [year, month, day] = occurrenceDate.split('-').map(Number);
        const [hour, minute] = session.startsAt.split(':').map(Number);
        const occurrence = new Date(year ?? 0, (month ?? 1) - 1, day ?? 1, hour ?? 0, minute ?? 0);
        if (occurrence.getTime() <= now.getTime() || occurrence.getTime() > horizon.getTime()) {
          continue;
        }
        occurrences.push({
          category: 'class',
          eventId: session.id,
          occurrence,
          title: `Upcoming class: ${session.title}`,
          body: `${courseNames.get(session.courseId) ?? 'Course'} · ${formatDateTime(occurrence)}`,
          destination: `/schedule-form?id=${encodeURIComponent(session.id)}`,
        });
      }
    }

    return occurrences;
  }
}

export async function synchronizeRemindersAfterChange(
  database: TransactionalRepositoryDatabase
): Promise<string | null> {
  try {
    await new AcademicNotificationService(database).synchronize();
    return null;
  } catch (error) {
    console.error('Academic record was saved, but reminder synchronization failed.', error);
    return error instanceof Error
      ? error.message
      : 'Reminder notifications could not be updated.';
  }
}

export async function recordDeliveredNotification(
  database: TransactionalRepositoryDatabase,
  notificationId: string,
  data: unknown,
  title: string | null,
  body: string | null
): Promise<NotificationHistoryItem | null> {
  if (!isNotificationData(data)) return null;
  const historyRepository = new NotificationRepository(database);
  return historyRepository.recordReceived({
    notificationId,
    category: data.category,
    eventId: data.eventId,
    title: title ?? 'Academic reminder',
    body: body ?? 'You have an upcoming academic activity.',
    destination: data.destination,
    scheduledFor: data.scheduledFor,
  });
}

function isNotificationData(value: unknown): value is NotificationData {
  if (typeof value !== 'object' || value === null) return false;
  const data = value as Record<string, unknown>;
  return (
    (data.category === 'exam' || data.category === 'class' || data.category === 'deadline') &&
    typeof data.eventId === 'string' &&
    typeof data.destination === 'string' &&
    typeof data.scheduledFor === 'string' &&
    /^\/(exam-form|schedule-form|assignment-form)\?id=[^&]+$/.test(data.destination)
  );
}

function formatDateTime(value: Date): string {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(value);
}
