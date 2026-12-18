import { ConflictError, ValidationError } from '@/domain/errors';
import { calculateDaysUntil } from '@/domain/dates';
import { migrateDatabase, migrations, type MigrationDatabase } from '@/database/migrations';
import { ExamRepository } from '@/repositories/exam-repository';
import { CourseRepository } from '@/repositories/course-repository';
import { AssignmentRepository } from '@/repositories/assignment-repository';
import { ClassScheduleRepository } from '@/repositories/class-schedule-repository';
import { SemesterRepository } from '@/repositories/semester-repository';
import {
  asTransactionalRepositoryDatabase,
  createTemporaryDatabaseFile,
  SQLiteTestDatabase,
} from '../test-support/sqlite-test-database';

describe('ExamRepository', () => {
  let temporaryDatabase: ReturnType<typeof createTemporaryDatabaseFile>;
  let database: SQLiteTestDatabase;
  let exams: ExamRepository;
  let courseId: string;
  let semesterId: string;

  beforeEach(async () => {
    temporaryDatabase = createTemporaryDatabaseFile();
    database = new SQLiteTestDatabase(temporaryDatabase.path);
    await database.initializeSchema();
    const repositoryDatabase = asTransactionalRepositoryDatabase(database);
    semesterId = (
      await new SemesterRepository(repositoryDatabase).create({
        name: 'Spring 2027',
        startDate: '2027-01-01',
        endDate: '2027-05-31',
      })
    ).id;
    courseId = (
      await new CourseRepository(repositoryDatabase).create({
        name: 'Chemistry',
        semesterId,
        credits: 4,
      })
    ).id;
    exams = new ExamRepository(repositoryDatabase);
  });

  afterEach(() => {
    database.close();
    temporaryDatabase.cleanup();
  });

  it('creates and retrieves upcoming exams by date, course, and semester', async () => {
    const upcoming = await exams.create({
      courseId,
      title: 'Midterm',
      startsAt: '2027-03-10T09:00:00-05:00',
      endsAt: '2027-03-10T10:00:00-05:00',
      location: ' Room 4 ',
    });
    await exams.create({
      courseId,
      title: 'Final',
      startsAt: '2027-05-20T09:00:00Z',
      endsAt: '2027-05-20T11:00:00Z',
    });
    const old = await exams.create({
      courseId,
      title: 'Practice exam',
      startsAt: '2027-02-01T09:00:00Z',
      endsAt: '2027-02-01T10:00:00Z',
    });

    await expect(exams.getById(upcoming.id)).resolves.toMatchObject({
      startsAt: '2027-03-10T14:00:00.000Z',
      endsAt: '2027-03-10T15:00:00.000Z',
      location: 'Room 4',
    });
    await expect(exams.getUpcoming('2027-03-01T00:00:00Z')).resolves.toHaveLength(2);
    await expect(
      exams.getByDateRange('2027-03-01T00:00:00Z', '2027-03-31T23:59:59Z')
    ).resolves.toEqual([expect.objectContaining({ id: upcoming.id })]);
    await expect(exams.getByCourse(courseId)).resolves.toHaveLength(3);
    await expect(exams.getBySemester(semesterId)).resolves.toHaveLength(3);
    await expect(exams.getById(old.id)).resolves.toMatchObject({ title: 'Practice exam' });
  });

  it('updates and deletes exams and reports remaining days', async () => {
    const exam = await exams.create({
      courseId,
      title: 'Quiz',
      startsAt: '2027-04-04T12:00:00Z',
      endsAt: '2027-04-04T13:00:00Z',
    });
    await expect(exams.getDaysUntilExam(exam.id, new Date('2027-04-03T12:00:00Z'))).resolves.toBe(
      1
    );
    await expect(exams.getDaysUntilExam(exam.id, new Date('2027-04-05T12:00:00Z'))).resolves.toBe(
      0
    );
    await expect(exams.update(exam.id, { title: 'Updated quiz' })).resolves.toMatchObject({
      title: 'Updated quiz',
    });
    await expect(exams.delete(exam.id)).resolves.toBe(true);
    await expect(exams.delete(exam.id)).resolves.toBe(false);
    await expect(exams.getById(exam.id)).resolves.toBeNull();
  });

  it('updates an exam without treating its own time slot as a conflict', async () => {
    const exam = await exams.create({
      courseId,
      title: 'Midterm',
      startsAt: '2027-04-04T12:00:00Z',
      endsAt: '2027-04-04T13:00:00Z',
    });

    await expect(exams.update(exam.id, { notes: 'Updated instructions' })).resolves.toMatchObject({
      id: exam.id,
      startsAt: exam.startsAt,
      endsAt: exam.endsAt,
      notes: 'Updated instructions',
    });
  });

  it('validates date ranges and rejects unknown courses', async () => {
    await expect(
      exams.create({
        courseId,
        title: 'Invalid date',
        startsAt: '2027-02-30T12:00:00Z',
        endsAt: '2027-02-30T13:00:00Z',
      })
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      exams.create({
        courseId,
        title: 'Invalid time range',
        startsAt: '2027-03-10T10:00:00Z',
        endsAt: '2027-03-10T09:00:00Z',
      })
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      exams.create({
        courseId: 'missing-course',
        title: 'Orphan exam',
        startsAt: '2027-03-10T09:00:00Z',
        endsAt: '2027-03-10T10:00:00Z',
      })
    ).rejects.toMatchObject({ name: 'RepositoryError' });
    await expect(
      exams.getByDateRange('2027-04-01T00:00:00Z', '2027-03-01T00:00:00Z')
    ).rejects.toBeInstanceOf(ValidationError);
    expect(() => calculateDaysUntil('2027-04-04T12:00:00Z', new Date('not a date'))).toThrow(
      ValidationError
    );
  });

  it('persists exams after closing and reopening the SQLite file', async () => {
    const exam = await exams.create({
      courseId,
      title: 'Final exam',
      startsAt: '2027-05-20T09:00:00Z',
      endsAt: '2027-05-20T11:00:00Z',
    });
    database.close();
    database = new SQLiteTestDatabase(temporaryDatabase.path);
    await database.initializeSchema();
    exams = new ExamRepository(asTransactionalRepositoryDatabase(database));

    await expect(exams.getById(exam.id)).resolves.toEqual(exam);
    await expect(exams.getBySemester(semesterId)).resolves.toEqual([exam]);
    await expect(exams.delete(exam.id)).resolves.toBe(true);
    database.close();
    database = new SQLiteTestDatabase(temporaryDatabase.path);
    await database.initializeSchema();
    exams = new ExamRepository(asTransactionalRepositoryDatabase(database));
    await expect(exams.getById(exam.id)).resolves.toBeNull();
  });

  it('filters past exams and rejects duplicate or overlapping exam times', async () => {
    const first = await exams.create({
      courseId,
      title: 'Midterm',
      startsAt: '2027-03-10T09:00:00Z',
      endsAt: '2027-03-10T10:00:00Z',
    });
    await exams.create({
      courseId,
      title: 'Past exam',
      startsAt: '2027-03-01T09:00:00Z',
      endsAt: '2027-03-01T10:00:00Z',
    });

    await expect(exams.getPast('2027-03-10T09:00:00Z')).resolves.toEqual([
      expect.objectContaining({ title: 'Past exam' }),
    ]);
    await expect(
      exams.create({
        courseId,
        title: ' midterm ',
        startsAt: first.startsAt,
        endsAt: '2027-03-10T09:30:00Z',
      })
    ).rejects.toMatchObject({
      name: 'ConflictError',
    });
    await expect(
      exams.create({
        courseId,
        title: 'Another exam',
        startsAt: '2027-03-10T09:30:00Z',
        endsAt: '2027-03-10T10:30:00Z',
      })
    ).rejects.toMatchObject({
      name: 'ConflictError',
    });

    const later = await exams.create({
      courseId,
      title: 'Later exam',
      startsAt: '2027-03-10T11:00:00Z',
      endsAt: '2027-03-10T12:00:00Z',
    });
    await expect(
      exams.update(later.id, {
        startsAt: '2027-03-10T09:30:00Z',
        endsAt: '2027-03-10T10:30:00Z',
      })
    ).rejects.toMatchObject({
      name: 'ConflictError',
    });
  });

  it('allows an exam to overlap a recurring class session from its own course', async () => {
    const databaseAdapter = asTransactionalRepositoryDatabase(database);
    const classes = new ClassScheduleRepository(databaseAdapter);
    const localDate = new Date(2027, 2, 10, 0, 0, 0, 0);
    await classes.create({
      courseId,
      title: 'Lecture',
      dayOfWeek: localDate.getDay(),
      startsAt: '09:00',
      endsAt: '10:00',
    });

    const startsAt = new Date(
      localDate.getFullYear(),
      localDate.getMonth(),
      localDate.getDate(),
      9,
      30
    ).toISOString();
    const endsAt = new Date(
      localDate.getFullYear(),
      localDate.getMonth(),
      localDate.getDate(),
      10,
      30
    ).toISOString();
    await expect(
      exams.create({ courseId, title: 'Midterm', startsAt, endsAt })
    ).resolves.toMatchObject({ courseId, title: 'Midterm' });
  });

  it('rejects an exam that overlaps a recurring class from another course', async () => {
    const databaseAdapter = asTransactionalRepositoryDatabase(database);
    const classes = new ClassScheduleRepository(databaseAdapter);
    const otherCourse = await new CourseRepository(databaseAdapter).create({
      name: 'Physics',
      semesterId,
      credits: 3,
    });
    const localDate = new Date(2027, 2, 10, 0, 0, 0, 0);
    await classes.create({
      courseId: otherCourse.id,
      title: 'Physics lecture',
      dayOfWeek: localDate.getDay(),
      startsAt: '09:00',
      endsAt: '10:00',
    });

    const startsAt = new Date(
      localDate.getFullYear(),
      localDate.getMonth(),
      localDate.getDate(),
      9,
      30
    ).toISOString();
    const endsAt = new Date(
      localDate.getFullYear(),
      localDate.getMonth(),
      localDate.getDate(),
      10,
      30
    ).toISOString();
    await expect(
      exams.create({ courseId, title: 'Chemistry midterm', startsAt, endsAt })
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('adds nullable end times to legacy exams without losing exam, course, or assignment data', async () => {
    const legacyFile = createTemporaryDatabaseFile();
    const legacyDatabase = new SQLiteTestDatabase(legacyFile.path);
    try {
      for (const migration of migrations.slice(0, 3)) {
        await legacyDatabase.execAsync(migration.sql);
        await legacyDatabase.execAsync(`PRAGMA user_version = ${migration.version}`);
      }

      const legacyCourse = await new CourseRepository(
        asTransactionalRepositoryDatabase(legacyDatabase)
      ).create({ name: 'Legacy course', credits: 3 });
      await legacyDatabase.runAsync(
        `INSERT INTO exams
          (id, course_id, title, starts_at, location, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        'legacy-exam',
        legacyCourse.id,
        'Existing exam',
        '2027-03-10T09:00:00.000Z',
        'Room 2',
        'Bring a calculator',
        '2027-01-01T00:00:00.000Z',
        '2027-01-01T00:00:00.000Z'
      );
      await migrateDatabase(legacyDatabase as unknown as MigrationDatabase);

      const databaseAdapter = asTransactionalRepositoryDatabase(legacyDatabase);
      const courses = new CourseRepository(databaseAdapter);
      const assignments = new AssignmentRepository(databaseAdapter);
      const examRepository = new ExamRepository(databaseAdapter);
      const assignment = await assignments.create({
        courseId: legacyCourse.id,
        title: 'Keep existing assignment',
        dueAt: '2027-03-12T09:00:00Z',
      });

      await expect(examRepository.getById('legacy-exam')).resolves.toMatchObject({
        title: 'Existing exam',
        endsAt: null,
        notes: 'Bring a calculator',
      });

      const newExam = await examRepository.create({
        courseId: legacyCourse.id,
        title: 'New exam',
        startsAt: '2027-03-15T09:00:00Z',
        endsAt: '2027-03-15T10:00:00Z',
      });
      await examRepository.update(newExam.id, { location: 'Room 4' });
      await examRepository.delete(newExam.id);

      await expect(courses.getById(legacyCourse.id)).resolves.toEqual(legacyCourse);
      await expect(assignments.getById(assignment.id)).resolves.toEqual(assignment);
      await expect(examRepository.getById('legacy-exam')).resolves.toMatchObject({
        title: 'Existing exam',
        endsAt: null,
      });
    } finally {
      legacyDatabase.close();
      legacyFile.cleanup();
    }
  });
});
