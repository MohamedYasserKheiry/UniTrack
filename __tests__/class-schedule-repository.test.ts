import { ConflictError, ValidationError } from '@/domain/errors';
import { ClassScheduleRepository } from '@/repositories/class-schedule-repository';
import { CourseRepository } from '@/repositories/course-repository';
import {
  asTransactionalRepositoryDatabase,
  createTemporaryDatabaseFile,
  SQLiteTestDatabase,
} from '../test-support/sqlite-test-database';

describe('ClassScheduleRepository', () => {
  let temporaryDatabase: ReturnType<typeof createTemporaryDatabaseFile>;
  let database: SQLiteTestDatabase;
  let sessions: ClassScheduleRepository;
  let courseId: string;

  beforeEach(async () => {
    temporaryDatabase = createTemporaryDatabaseFile();
    database = new SQLiteTestDatabase(temporaryDatabase.path);
    await database.initializeSchema();
    courseId = (
      await new CourseRepository(asTransactionalRepositoryDatabase(database)).create({
        name: 'Astronomy',
        credits: 3,
      })
    ).id;
    sessions = new ClassScheduleRepository(asTransactionalRepositoryDatabase(database));
  });

  afterEach(() => {
    database.close();
    temporaryDatabase.cleanup();
  });

  it('creates sessions and returns only occurrences within the requested week', async () => {
    const activeSession = await sessions.create({
      courseId,
      title: 'Lecture',
      dayOfWeek: 1,
      startsAt: '09:00',
      endsAt: '10:15',
      startDate: '2026-01-05',
      endDate: '2026-01-31',
    });
    await sessions.create({
      courseId,
      title: 'Future session',
      dayOfWeek: 1,
      startsAt: '11:00',
      endsAt: '12:00',
      startDate: '2026-02-01',
    });

    await expect(sessions.getWeeklySchedule('2026-01-25')).resolves.toEqual([activeSession]);
    await expect(sessions.getWeeklySchedule('2026-02-01')).resolves.toEqual([
      expect.objectContaining({ title: 'Future session' }),
    ]);
    await expect(sessions.getByCourse(courseId)).resolves.toHaveLength(2);
  });

  it('rejects invalid weekdays and times and detects overlapping recurring meetings', async () => {
    await expect(
      sessions.create({
        courseId,
        title: 'Invalid day',
        dayOfWeek: 7,
        startsAt: '09:00',
        endsAt: '10:00',
      })
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      sessions.create({
        courseId,
        title: 'Invalid time',
        dayOfWeek: 1,
        startsAt: '10:00',
        endsAt: '10:00',
      })
    ).rejects.toBeInstanceOf(ValidationError);

    await sessions.create({
      courseId,
      title: 'First class',
      dayOfWeek: 1,
      startsAt: '09:00',
      endsAt: '10:00',
    });
    const differentWeekday = await sessions.create({
      courseId,
      title: 'Different weekday',
      dayOfWeek: 2,
      startsAt: '09:30',
      endsAt: '10:30',
    });
    await expect(
      sessions.create({
        courseId,
        title: 'Overlapping class',
        dayOfWeek: 1,
        startsAt: '09:30',
        endsAt: '10:30',
      })
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(
      sessions.update(differentWeekday.id, { dayOfWeek: 1 })
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('updates and deletes sessions while enforcing course foreign keys', async () => {
    const session = await sessions.create({
      courseId,
      title: 'Seminar',
      dayOfWeek: 4,
      startsAt: '13:00',
      endsAt: '14:00',
    });

    await expect(sessions.update(session.id, { startsAt: '13:15' })).resolves.toMatchObject({
      startsAt: '13:15',
      endsAt: '14:00',
    });
    await expect(sessions.update(session.id, { dayOfWeek: 8 })).rejects.toBeInstanceOf(
      ValidationError
    );
    await expect(
      sessions.create({
        courseId: 'missing-course',
        title: 'Orphan class',
        dayOfWeek: 3,
        startsAt: '09:00',
        endsAt: '10:00',
      })
    ).rejects.toMatchObject({ name: 'RepositoryError' });
    await expect(sessions.delete(session.id)).resolves.toBe(true);
    await expect(sessions.delete(session.id)).resolves.toBe(false);
  });

  it('persists class sessions when the SQLite file is reopened', async () => {
    const session = await sessions.create({
      courseId,
      title: 'Workshop',
      dayOfWeek: 5,
      startsAt: '15:00',
      endsAt: '16:00',
    });
    database.close();
    database = new SQLiteTestDatabase(temporaryDatabase.path);
    await database.initializeSchema();
    sessions = new ClassScheduleRepository(asTransactionalRepositoryDatabase(database));

    await expect(sessions.getById(session.id)).resolves.toEqual(session);
    await expect(sessions.getWeeklySchedule('2026-12-14')).resolves.toEqual([session]);
  });
});
