import { ConflictError, ValidationError } from '@/domain/errors';
import { migrations, type MigrationDatabase, migrateDatabase } from '@/database/migrations';
import { AttendanceRepository } from '@/repositories/attendance-repository';
import { AssignmentRepository } from '@/repositories/assignment-repository';
import { ClassScheduleRepository } from '@/repositories/class-schedule-repository';
import { CourseRepository } from '@/repositories/course-repository';
import { ExamRepository } from '@/repositories/exam-repository';
import { GradeRepository } from '@/repositories/grade-repository';
import {
  asRepositoryDatabase,
  asTransactionalRepositoryDatabase,
  createTemporaryDatabaseFile,
  SQLiteTestDatabase,
} from '../test-support/sqlite-test-database';

describe('AttendanceRepository', () => {
  let temporaryDatabase: ReturnType<typeof createTemporaryDatabaseFile>;
  let database: SQLiteTestDatabase;
  let courses: CourseRepository;
  let attendance: AttendanceRepository;
  let courseId: string;

  beforeEach(async () => {
    temporaryDatabase = createTemporaryDatabaseFile();
    database = new SQLiteTestDatabase(temporaryDatabase.path);
    await database.initializeSchema();
    courses = new CourseRepository(asRepositoryDatabase(database));
    attendance = new AttendanceRepository(asTransactionalRepositoryDatabase(database));
    courseId = (await courses.create({ name: 'Applied Science', credits: 3 })).id;
  });

  afterEach(() => {
    database.close();
    temporaryDatabase.cleanup();
  });

  it.each(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'] as const)(
    'creates and retrieves a %s record',
    async (status) => {
      const record = await attendance.create({
        courseId,
        sessionDate: '2026-09-10',
        status,
      });

      expect(record).toMatchObject({
        courseId,
        courseName: 'Applied Science',
        sessionDate: '2026-09-10',
        sessionStartTime: null,
        sessionEndTime: null,
        status,
      });
      await expect(attendance.getById(record.id)).resolves.toEqual(record);
    }
  );

  it('updates, filters, retrieves by course/date/status, and deletes records', async () => {
    const first = await attendance.create({
      courseId,
      sessionDate: '2026-09-10',
      sessionStartTime: '09:00',
      sessionEndTime: '10:00',
      status: 'PRESENT',
      notes: 'On time',
    });
    await attendance.create({
      courseId,
      sessionDate: '2026-09-11',
      status: 'ABSENT',
    });

    await expect(
      attendance.update(first.id, { status: 'LATE', notes: 'Arrived after roll call' })
    ).resolves.toMatchObject({
      id: first.id,
      status: 'LATE',
      notes: 'Arrived after roll call',
      sessionStartTime: '09:00',
    });
    await expect(attendance.getAll()).resolves.toHaveLength(2);
    await expect(attendance.getByCourse(courseId)).resolves.toHaveLength(2);
    await expect(attendance.getByDate('2026-09-10')).resolves.toHaveLength(1);
    await expect(attendance.getByStatus('LATE')).resolves.toHaveLength(1);
    await expect(attendance.getRecent(1)).resolves.toHaveLength(1);
    await expect(attendance.getAll({ status: 'ABSENT', courseId })).resolves.toHaveLength(1);
    await expect(attendance.delete(first.id)).resolves.toBe(true);
    await expect(attendance.getById(first.id)).resolves.toBeNull();
    await expect(attendance.delete(first.id)).resolves.toBe(false);
  });

  it('prevents duplicate timed and untimed sessions while allowing distinct starts on one day', async () => {
    const timed = await attendance.create({
      courseId,
      sessionDate: '2026-09-12',
      sessionStartTime: '09:00',
      status: 'PRESENT',
    });
    await expect(
      attendance.create({
        courseId,
        sessionDate: '2026-09-12',
        sessionStartTime: '09:00',
        status: 'ABSENT',
      })
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(
      attendance.create({
        courseId,
        sessionDate: '2026-09-12',
        sessionStartTime: '11:00',
        status: 'PRESENT',
      })
    ).resolves.toMatchObject({ sessionStartTime: '11:00' });

    await attendance.create({
      courseId,
      sessionDate: '2026-09-13',
      status: 'EXCUSED',
    });
    await expect(
      attendance.create({
        courseId,
        sessionDate: '2026-09-13',
        sessionEndTime: '10:00',
        status: 'PRESENT',
      })
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(
      attendance.update(timed.id, { notes: 'Editing same session' })
    ).resolves.toMatchObject({ id: timed.id, notes: 'Editing same session' });
  });

  it('enforces duplicate protection in SQLite and does not conflict with itself on update', async () => {
    const record = await attendance.create({
      courseId,
      sessionDate: '2026-09-14',
      sessionStartTime: '13:00',
      sessionEndTime: '14:00',
      status: 'PRESENT',
    });
    await expect(
      attendance.update(record.id, {
        sessionDate: '2026-09-14',
        sessionStartTime: '13:00',
      })
    ).resolves.toMatchObject({ id: record.id });

    await expect(
      database.runAsync(
        `INSERT INTO attendance_records
          (id, course_id, session_date, session_start_time, session_end_time,
           status, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        'direct-duplicate',
        courseId,
        '2026-09-14',
        '13:00',
        '14:00',
        'ABSENT',
        null,
        '2026-09-14T00:00:00.000Z',
        '2026-09-14T00:00:00.000Z'
      )
    ).rejects.toThrow('UNIQUE constraint failed');

    await attendance.create({
      courseId,
      sessionDate: '2026-09-15',
      status: 'EXCUSED',
    });
    await expect(
      database.runAsync(
        `INSERT INTO attendance_records
          (id, course_id, session_date, session_start_time, session_end_time,
           status, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        'direct-untimed-duplicate',
        courseId,
        '2026-09-15',
        null,
        null,
        'PRESENT',
        null,
        '2026-09-15T00:00:00.000Z',
        '2026-09-15T00:00:00.000Z'
      )
    ).rejects.toThrow('UNIQUE constraint failed');
    await expect(
      database.runAsync(
        `INSERT INTO attendance_records
          (id, course_id, session_date, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        'invalid-status',
        courseId,
        '2026-09-16',
        'UNKNOWN',
        '2026-09-16T00:00:00.000Z',
        '2026-09-16T00:00:00.000Z'
      )
    ).rejects.toThrow('CHECK constraint failed');
  });

  it('rejects invalid courses, dates, status values, and time ranges', async () => {
    await expect(
      attendance.create({ courseId: 'missing-course', sessionDate: '2026-09-15', status: 'PRESENT' })
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      attendance.create({ courseId, sessionDate: '2026-02-30', status: 'PRESENT' })
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      attendance.create({
        courseId,
        sessionDate: '2026-09-15',
        sessionStartTime: '10:00',
        sessionEndTime: '09:00',
        status: 'PRESENT',
      })
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(attendance.update('missing-record', { status: 'LATE' })).resolves.toBeNull();
    await expect(attendance.update('missing-record', {})).rejects.toBeInstanceOf(ValidationError);
    await expect(attendance.getByDate('not-a-date')).rejects.toBeInstanceOf(ValidationError);
    await expect(attendance.getRecent(0)).rejects.toBeInstanceOf(ValidationError);
  });

  it('calculates course and overall summaries from recorded sessions only', async () => {
    await attendance.create({ courseId, sessionDate: '2026-09-16', status: 'PRESENT' });
    await attendance.create({ courseId, sessionDate: '2026-09-17', status: 'LATE' });
    await attendance.create({ courseId, sessionDate: '2026-09-18', status: 'ABSENT' });
    await attendance.create({ courseId, sessionDate: '2026-09-19', status: 'EXCUSED' });

    const overview = await attendance.getOverview();
    expect(overview.courses).toHaveLength(1);
    expect(overview.courses[0]).toMatchObject({
      courseId,
      attendancePercentage: (2 / 3) * 100,
      attendedSessions: 2,
      eligibleSessions: 3,
      excusedSessions: 1,
    });
    await expect(attendance.getOverallSummary()).resolves.toMatchObject({
      coursesWithRecords: 1,
      totalRecordedSessions: 4,
      attendancePercentage: (2 / 3) * 100,
    });
  });

  it('prevents course deletion while preserving attendance history', async () => {
    const record = await attendance.create({
      courseId,
      sessionDate: '2026-09-20',
      status: 'PRESENT',
    });

    await expect(database.runAsync('DELETE FROM courses WHERE id = ?', courseId)).rejects.toThrow();
    await expect(attendance.getById(record.id)).resolves.toMatchObject({
      id: record.id,
      courseName: 'Applied Science',
    });
  });

  it('keeps attendance history unchanged when a recurring schedule is edited or deleted', async () => {
    const schedules = new ClassScheduleRepository(asTransactionalRepositoryDatabase(database));
    const classSession = await schedules.create({
      courseId,
      title: 'Weekly lecture',
      dayOfWeek: 1,
      startsAt: '09:00',
      endsAt: '10:00',
    });
    const record = await attendance.create({
      courseId,
      sessionDate: '2026-09-22',
      sessionStartTime: '09:00',
      sessionEndTime: '10:00',
      status: 'PRESENT',
    });

    await schedules.update(classSession.id, { startsAt: '10:00', endsAt: '11:00' });
    await schedules.delete(classSession.id);

    await expect(attendance.getById(record.id)).resolves.toEqual(record);
  });

  it('preserves attendance persistence after closing and reopening SQLite', async () => {
    const record = await attendance.create({
      courseId,
      sessionDate: '2026-09-21',
      sessionStartTime: '08:30',
      status: 'LATE',
      notes: 'Bus delay',
    });

    database.close();
    database = new SQLiteTestDatabase(temporaryDatabase.path);
    await database.initializeSchema();
    attendance = new AttendanceRepository(asTransactionalRepositoryDatabase(database));

    await expect(attendance.getById(record.id)).resolves.toEqual(record);
  });

  it('upgrades the existing schema without changing prior academic records', async () => {
    const legacyFile = createTemporaryDatabaseFile();
    const legacyDatabase = new SQLiteTestDatabase(legacyFile.path);
    try {
      for (const migration of migrations.slice(0, 5)) {
        await legacyDatabase.execAsync(migration.sql);
        await legacyDatabase.execAsync(`PRAGMA user_version = ${migration.version}`);
      }

      const transactionDatabase = asTransactionalRepositoryDatabase(legacyDatabase);
      const legacyCourse = await new CourseRepository(asRepositoryDatabase(legacyDatabase)).create({
        name: 'Legacy Physics',
        credits: 4,
      });
      const assignment = await new AssignmentRepository(asRepositoryDatabase(legacyDatabase)).create({
        courseId: legacyCourse.id,
        title: 'Existing lab',
        dueAt: '2027-02-01T10:00:00Z',
      });
      const classSession = await new ClassScheduleRepository(transactionDatabase).create({
        courseId: legacyCourse.id,
        title: 'Lecture',
        dayOfWeek: 1,
        startsAt: '08:00',
        endsAt: '09:00',
      });
      const exam = await new ExamRepository(transactionDatabase).create({
        courseId: legacyCourse.id,
        title: 'Existing final',
        startsAt: '2027-02-02T10:00:00.000Z',
        endsAt: '2027-02-02T11:00:00.000Z',
      });
      const grade = await new GradeRepository(transactionDatabase).create({
        courseId: legacyCourse.id,
        title: 'Existing quiz',
        score: 9,
        maxScore: 10,
        assessmentDate: '2027-01-20',
      });

      await migrateDatabase(legacyDatabase as unknown as MigrationDatabase);
      const version = await legacyDatabase.getFirstAsync<{ user_version: number }>(
        'PRAGMA user_version'
      );
      expect(version?.user_version).toBe(migrations[migrations.length - 1]?.version);
      await expect(
        new CourseRepository(asRepositoryDatabase(legacyDatabase)).getById(legacyCourse.id)
      ).resolves.toEqual(legacyCourse);
      await expect(
        new AssignmentRepository(asRepositoryDatabase(legacyDatabase)).getById(assignment.id)
      ).resolves.toEqual(assignment);
      await expect(new ClassScheduleRepository(transactionDatabase).getById(classSession.id))
        .resolves.toEqual(classSession);
      await expect(new ExamRepository(transactionDatabase).getById(exam.id)).resolves.toEqual(exam);
      await expect(new GradeRepository(transactionDatabase).getById(grade.id)).resolves.toEqual(grade);
      await expect(
        new AttendanceRepository(transactionDatabase).getAll()
      ).resolves.toEqual([]);

      const foreignKey = await legacyDatabase.getFirstAsync<{ on_delete: string }>(
        'PRAGMA foreign_key_list(attendance_records)'
      );
      expect(foreignKey?.on_delete).toBe('RESTRICT');
      const indexes = await legacyDatabase.getAllAsync<{ name: string }>(
        'PRAGMA index_list(attendance_records)'
      );
      expect(indexes.map((index) => index.name)).toEqual(
        expect.arrayContaining([
          'attendance_records_course_date_idx',
          'attendance_records_status_date_idx',
          'attendance_records_timed_session_unique_idx',
          'attendance_records_untimed_session_unique_idx',
        ])
      );
    } finally {
      legacyDatabase.close();
      legacyFile.cleanup();
    }
  });
});
