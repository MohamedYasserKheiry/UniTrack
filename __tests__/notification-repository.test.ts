import { ValidationError } from '@/domain/errors';
import { migrations } from '@/database/migrations';
import { NotificationRepository } from '@/repositories/notification-repository';
import { AssignmentRepository } from '@/repositories/assignment-repository';
import { CourseRepository } from '@/repositories/course-repository';
import { ExamRepository } from '@/repositories/exam-repository';
import {
  asRepositoryDatabase,
  asTransactionalRepositoryDatabase,
  createTemporaryDatabaseFile,
  SQLiteTestDatabase,
} from '../test-support/sqlite-test-database';

describe('NotificationRepository', () => {
  let temporaryDatabase: ReturnType<typeof createTemporaryDatabaseFile>;
  let database: SQLiteTestDatabase;
  let repository: NotificationRepository;

  beforeEach(async () => {
    temporaryDatabase = createTemporaryDatabaseFile();
    database = new SQLiteTestDatabase(temporaryDatabase.path);
    await database.initializeSchema();
    repository = new NotificationRepository(asTransactionalRepositoryDatabase(database));
  });

  afterEach(() => {
    database.close();
    temporaryDatabase.cleanup();
  });

  it('persists preferences and notification history with read/delete operations', async () => {
    const course = await new CourseRepository(asRepositoryDatabase(database)).create({
      name: 'Chemistry',
      credits: 3,
    });

    await expect(repository.getPreferences()).resolves.toMatchObject({
      enabled: false,
      examsEnabled: true,
      examIntervals: [1440, 60],
    });
    await expect(
      repository.updatePreferences({ enabled: true, examIntervals: [60, 1440, 60] })
    ).resolves.toMatchObject({ enabled: true, examIntervals: [1440, 60] });
    await expect(
      repository.updatePreferences({ classIntervals: [0] })
    ).rejects.toBeInstanceOf(ValidationError);

    const item = await repository.recordReceived({
      notificationId: 'native-notification-1',
      category: 'exam',
      eventId: course.id,
      title: 'Exam reminder',
      body: 'Chemistry · Apr 2, 10:00 AM',
      destination: '/exam-form?id=exam-1',
      scheduledFor: '2027-04-02T09:00:00Z',
    });
    await expect(
      repository.recordReceived({
        notificationId: 'native-notification-1',
        category: 'exam',
        eventId: course.id,
        title: 'Duplicate event',
        body: 'Duplicate',
        destination: '/exam-form?id=exam-1',
        scheduledFor: '2027-04-02T09:00:00Z',
      })
    ).resolves.toEqual(item);
    await expect(repository.markRead(item.id)).resolves.toBe(true);
    await expect(repository.markRead(item.id)).resolves.toBe(false);
    await expect(repository.getHistory()).resolves.toEqual([
      expect.objectContaining({ id: item.id, readAt: expect.any(String) }),
    ]);
    await expect(repository.deleteHistory(item.id)).resolves.toBe(true);
    await expect(repository.getHistory()).resolves.toEqual([]);
  });

  it('retains notification preferences and history after reopening SQLite', async () => {
    const course = await new CourseRepository(asRepositoryDatabase(database)).create({
      name: 'Physics',
      credits: 4,
    });
    await repository.updatePreferences({ enabled: true, classIntervals: [30, 15] });
    await repository.recordReceived({
      notificationId: 'native-notification-after-restart',
      category: 'class',
      eventId: course.id,
      title: 'Class reminder',
      body: 'Physics · Apr 2, 10:00 AM',
      destination: '/schedule-form?id=class-1',
      scheduledFor: '2027-04-02T09:45:00Z',
    });

    database.close();
    database = new SQLiteTestDatabase(temporaryDatabase.path);
    await database.initializeSchema();
    repository = new NotificationRepository(asTransactionalRepositoryDatabase(database));

    await expect(repository.getPreferences()).resolves.toMatchObject({
      enabled: true,
      classIntervals: [30, 15],
    });
    await expect(repository.getHistory()).resolves.toEqual([
      expect.objectContaining({
        notificationId: 'native-notification-after-restart',
        title: 'Class reminder',
      }),
    ]);
  });

  it('records simultaneous receipt and response callbacks idempotently', async () => {
    const course = await new CourseRepository(asRepositoryDatabase(database)).create({
      name: 'Astronomy',
      credits: 3,
    });
    const notification = {
      notificationId: 'native-notification-concurrent',
      category: 'exam' as const,
      eventId: course.id,
      title: 'Exam reminder',
      body: 'Astronomy',
      destination: '/exam-form?id=exam-1',
      scheduledFor: '2027-04-02T09:00:00Z',
    };

    const recorded = await Promise.all([
      repository.recordReceived(notification),
      repository.recordReceived(notification),
    ]);

    expect(recorded[0]).toEqual(recorded[1]);
    await expect(repository.getHistory()).resolves.toHaveLength(1);
  });

  it('keeps academic records intact when migration 7 is applied to an existing database', async () => {
    const legacyDatabaseFile = createTemporaryDatabaseFile();
    let legacyDatabase = new SQLiteTestDatabase(legacyDatabaseFile.path);
    try {
      for (const migration of migrations.slice(0, 6)) {
        await legacyDatabase.withTransactionAsync(async () => {
          await legacyDatabase.execAsync(migration.sql);
          await legacyDatabase.execAsync(`PRAGMA user_version = ${migration.version}`);
        });
      }

      const transactionalDatabase = asTransactionalRepositoryDatabase(legacyDatabase);
      const course = await new CourseRepository(asRepositoryDatabase(legacyDatabase)).create({
        name: 'Existing course',
        credits: 3,
      });
      const assignment = await new AssignmentRepository(asRepositoryDatabase(legacyDatabase)).create({
        courseId: course.id,
        title: 'Existing assignment',
        dueAt: '2027-04-10T12:00:00Z',
      });
      const exam = await new ExamRepository(transactionalDatabase).create({
        courseId: course.id,
        title: 'Existing exam',
        startsAt: '2027-04-11T12:00:00Z',
        endsAt: '2027-04-11T13:00:00Z',
      });

      legacyDatabase.close();
      legacyDatabase = new SQLiteTestDatabase(legacyDatabaseFile.path);
      await legacyDatabase.initializeSchema();
      const upgradedRepository = new NotificationRepository(
        asTransactionalRepositoryDatabase(legacyDatabase)
      );

      await expect(new CourseRepository(asRepositoryDatabase(legacyDatabase)).getById(course.id))
        .resolves.toMatchObject({ name: 'Existing course' });
      await expect(
        new AssignmentRepository(asRepositoryDatabase(legacyDatabase)).getById(assignment.id)
      ).resolves.toMatchObject({ title: 'Existing assignment' });
      await expect(
        new ExamRepository(asTransactionalRepositoryDatabase(legacyDatabase)).getById(exam.id)
      ).resolves.toMatchObject({ title: 'Existing exam' });
      await expect(upgradedRepository.getPreferences()).resolves.toMatchObject({
        enabled: false,
        examsEnabled: true,
      });
    } finally {
      legacyDatabase.close();
      legacyDatabaseFile.cleanup();
    }
  });
});
