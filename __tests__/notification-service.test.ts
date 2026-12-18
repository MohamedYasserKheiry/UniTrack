import {
  cancelScheduledNotificationAsync,
  getPermissionsAsync,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
} from 'expo-notifications';

import { CourseRepository } from '@/repositories/course-repository';
import { ExamRepository } from '@/repositories/exam-repository';
import { NotificationRepository } from '@/repositories/notification-repository';
import { AcademicNotificationService } from '@/services/notification-service';
import {
  asRepositoryDatabase,
  asTransactionalRepositoryDatabase,
  createTemporaryDatabaseFile,
  SQLiteTestDatabase,
} from '../test-support/sqlite-test-database';

jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  IosAuthorizationStatus: { PROVISIONAL: 3 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
  cancelScheduledNotificationAsync: jest.fn(async () => undefined),
  getPermissionsAsync: jest.fn(async () => ({ granted: true, status: 'granted' })),
  requestPermissionsAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(async () => 'scheduled-notification'),
  setNotificationChannelAsync: jest.fn(async () => undefined),
}));

describe('AcademicNotificationService', () => {
  let temporaryDatabase: ReturnType<typeof createTemporaryDatabaseFile>;
  let database: SQLiteTestDatabase;
  let repository: NotificationRepository;
  let courseId: string;
  let examId: string;

  beforeEach(async () => {
    jest.clearAllMocks();
    (getPermissionsAsync as jest.Mock).mockResolvedValue({
      granted: true,
      status: 'granted',
    });
    (scheduleNotificationAsync as jest.Mock).mockResolvedValue('scheduled-notification');
    (cancelScheduledNotificationAsync as jest.Mock).mockResolvedValue(undefined);
    (setNotificationChannelAsync as jest.Mock).mockResolvedValue(undefined);

    temporaryDatabase = createTemporaryDatabaseFile();
    database = new SQLiteTestDatabase(temporaryDatabase.path);
    await database.initializeSchema();
    const repositoryDatabase = asTransactionalRepositoryDatabase(database);
    repository = new NotificationRepository(repositoryDatabase);
    courseId = (
      await new CourseRepository(asRepositoryDatabase(database)).create({
        name: 'Chemistry',
        credits: 3,
      })
    ).id;
    examId = (await new ExamRepository(repositoryDatabase).create({
      courseId,
      title: 'Midterm',
      startsAt: '2027-04-04T12:00:00Z',
      endsAt: '2027-04-04T13:00:00Z',
    })).id;
    await repository.updatePreferences({
      enabled: true,
      examsEnabled: true,
      classesEnabled: false,
      deadlinesEnabled: false,
      examIntervals: [60],
    });
  });

  afterEach(() => {
    database.close();
    temporaryDatabase.cleanup();
  });

  it('schedules notifications from real upcoming exam data and persists their mappings', async () => {
    const now = new Date('2027-04-04T10:00:00Z');
    await new AcademicNotificationService(
      asTransactionalRepositoryDatabase(database)
    ).synchronize(now);

    expect(scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    expect(scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.objectContaining({
          title: 'Upcoming exam: Midterm',
          body: expect.stringContaining('Chemistry'),
          data: expect.objectContaining({
            category: 'exam',
            destination: expect.stringMatching(/^\/exam-form\?id=/),
          }),
        }),
        trigger: expect.objectContaining({
          date: new Date('2027-04-04T11:00:00Z'),
        }),
      })
    );
    await expect(repository.getScheduled()).resolves.toEqual([
      expect.objectContaining({
        category: 'exam',
        eventId: expect.any(String),
        notificationId: 'scheduled-notification',
      }),
    ]);
  });

  it('serializes synchronization across service instances for the same database', async () => {
    let releaseFirstSchedule!: () => void;
    let notifyFirstScheduleStarted!: () => void;
    const firstScheduleGate = new Promise<void>((resolve) => {
      releaseFirstSchedule = resolve;
    });
    const firstScheduleStarted = new Promise<void>((resolve) => {
      notifyFirstScheduleStarted = resolve;
    });
    (scheduleNotificationAsync as jest.Mock)
      .mockImplementationOnce(async () => {
        notifyFirstScheduleStarted();
        await firstScheduleGate;
        return 'first-native-id';
      })
      .mockResolvedValue('second-native-id');

    const repositoryDatabase = asTransactionalRepositoryDatabase(database);
    const firstSync = new AcademicNotificationService(repositoryDatabase).synchronize(
      new Date('2027-04-04T10:00:00Z')
    );
    await firstScheduleStarted;
    const secondSync = new AcademicNotificationService(repositoryDatabase).synchronize(
      new Date('2027-04-04T10:00:00Z')
    );

    releaseFirstSchedule();
    await Promise.all([firstSync, secondSync]);

    expect(scheduleNotificationAsync).toHaveBeenCalledTimes(2);
    expect(cancelScheduledNotificationAsync).toHaveBeenCalledWith('first-native-id');
    await expect(repository.getScheduled()).resolves.toEqual([
      expect.objectContaining({ notificationId: 'second-native-id' }),
    ]);
  });

  it('does not schedule reminders when the global preference is disabled', async () => {
    await repository.updatePreferences({ enabled: false });

    await new AcademicNotificationService(
      asTransactionalRepositoryDatabase(database)
    ).synchronize(new Date('2027-04-04T10:00:00Z'));

    expect(scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('reconciles changed and deleted exams by cancelling obsolete reminders', async () => {
    const now = new Date('2027-04-04T10:00:00Z');
    const exams = new ExamRepository(asTransactionalRepositoryDatabase(database));
    const service = new AcademicNotificationService(
      asTransactionalRepositoryDatabase(database)
    );

    await service.synchronize(now);
    await exams.update(examId, {
      startsAt: '2027-04-04T13:00:00Z',
      endsAt: '2027-04-04T14:00:00Z',
    });
    await service.synchronize(now);

    expect(cancelScheduledNotificationAsync).toHaveBeenCalledWith(
      'scheduled-notification'
    );
    await exams.delete(examId);
    await service.synchronize(now);
    await expect(repository.getScheduled()).resolves.toEqual([]);
  });
});
