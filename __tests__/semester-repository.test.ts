import { ConflictError, ValidationError } from '@/domain/errors';
import { SemesterRepository } from '@/repositories/semester-repository';
import { CourseRepository } from '@/repositories/course-repository';
import {
  asTransactionalRepositoryDatabase,
  createTemporaryDatabaseFile,
  SQLiteTestDatabase,
} from '../test-support/sqlite-test-database';

describe('SemesterRepository', () => {
  let temporaryDatabase: ReturnType<typeof createTemporaryDatabaseFile>;
  let database: SQLiteTestDatabase;
  let semesters: SemesterRepository;

  beforeEach(async () => {
    temporaryDatabase = createTemporaryDatabaseFile();
    database = new SQLiteTestDatabase(temporaryDatabase.path);
    await database.initializeSchema();
    semesters = new SemesterRepository(asTransactionalRepositoryDatabase(database));
  });

  afterEach(() => {
    database.close();
    temporaryDatabase.cleanup();
  });

  it('creates and retrieves semesters in chronological order', async () => {
    const later = await semesters.create({
      name: 'Spring 2027',
      startDate: '2027-01-10',
      endDate: '2027-05-30',
    });
    const earlier = await semesters.create({
      name: 'Fall 2026',
      startDate: '2026-08-20',
      endDate: '2026-12-20',
    });

    await expect(semesters.getAll()).resolves.toEqual([earlier, later]);
    await expect(semesters.getById(later.id)).resolves.toEqual(later);
    await expect(semesters.getCurrent()).resolves.toBeNull();
  });

  it('rejects invalid and overlapping semester ranges', async () => {
    await semesters.create({
      name: 'Fall 2026',
      startDate: '2026-08-20',
      endDate: '2026-12-20',
    });

    await expect(
      semesters.create({
        name: 'Invalid dates',
        startDate: '2026-02-29',
        endDate: '2026-06-01',
      })
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      semesters.create({
        name: 'Overlapping dates',
        startDate: '2026-12-20',
        endDate: '2027-01-10',
      })
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('updates semesters and keeps exactly one current semester', async () => {
    const fall = await semesters.create({
      name: 'Fall',
      startDate: '2026-08-20',
      endDate: '2026-12-20',
    });
    const spring = await semesters.create({
      name: 'Spring',
      startDate: '2027-01-10',
      endDate: '2027-05-30',
    });

    await expect(
      semesters.update(spring.id, { startDate: '2026-12-01' })
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(semesters.update(spring.id, { name: 'Spring term' })).resolves.toMatchObject({
      name: 'Spring term',
    });
    await expect(semesters.setActiveSemester(fall.id)).resolves.toMatchObject({ isCurrent: true });
    await expect(semesters.setActiveSemester(spring.id)).resolves.toMatchObject({
      isCurrent: true,
    });
    await expect(semesters.getCurrent()).resolves.toMatchObject({ id: spring.id });
    await expect(semesters.getAll()).resolves.toEqual([
      expect.objectContaining({ id: fall.id, isCurrent: false }),
      expect.objectContaining({ id: spring.id, isCurrent: true }),
    ]);
    await expect(semesters.setActiveSemester('missing-semester')).resolves.toBeNull();
  });

  it('preserves semesters linked to courses after reopening the database', async () => {
    const semester = await semesters.create({
      name: 'Winter term',
      startDate: '2026-01-01',
      endDate: '2026-04-30',
      isCurrent: true,
    });
    const course = await new CourseRepository(asTransactionalRepositoryDatabase(database)).create({
      name: 'Geology',
      semesterId: semester.id,
      credits: 3,
    });

    database.close();
    database = new SQLiteTestDatabase(temporaryDatabase.path);
    await database.initializeSchema();
    semesters = new SemesterRepository(asTransactionalRepositoryDatabase(database));

    await expect(semesters.getCurrent()).resolves.toEqual(semester);
    await expect(semesters.getById(semester.id)).resolves.toEqual(semester);
    await expect(
      database.runAsync('DELETE FROM semesters WHERE id = ?', semester.id)
    ).rejects.toThrow();
    await expect(
      new CourseRepository(asTransactionalRepositoryDatabase(database)).getById(course.id)
    ).resolves.toMatchObject({ semesterId: semester.id });
  });
});
