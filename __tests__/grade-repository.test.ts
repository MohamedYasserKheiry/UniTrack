import { ConflictError, ValidationError } from '@/domain/errors';
import { GradeRepository } from '@/repositories/grade-repository';
import { CourseRepository } from '@/repositories/course-repository';
import { AssignmentRepository } from '@/repositories/assignment-repository';
import { SemesterRepository } from '@/repositories/semester-repository';
import { migrateDatabase, migrations, type MigrationDatabase } from '@/database/migrations';
import {
  asTransactionalRepositoryDatabase,
  createTemporaryDatabaseFile,
  SQLiteTestDatabase,
} from '../test-support/sqlite-test-database';

const scale = [
  { label: 'A', minimumPercentage: 90, points: 4 },
  { label: 'B', minimumPercentage: 80, points: 3 },
  { label: 'C', minimumPercentage: 70, points: 2 },
  { label: 'D', minimumPercentage: 60, points: 1 },
  { label: 'F', minimumPercentage: 0, points: 0 },
] as const;

describe('GradeRepository', () => {
  let temporaryDatabase: ReturnType<typeof createTemporaryDatabaseFile>;
  let database: SQLiteTestDatabase;
  let grades: GradeRepository;
  let semesterId: string;

  beforeEach(async () => {
    temporaryDatabase = createTemporaryDatabaseFile();
    database = new SQLiteTestDatabase(temporaryDatabase.path);
    await database.initializeSchema();
    semesterId = (
      await new SemesterRepository(asTransactionalRepositoryDatabase(database)).create({
        name: 'Spring 2027',
        startDate: '2027-01-01',
        endDate: '2027-05-31',
      })
    ).id;
    grades = new GradeRepository(asTransactionalRepositoryDatabase(database), scale);
  });

  afterEach(() => {
    database.close();
    temporaryDatabase.cleanup();
  });

  it('creates assessments with course snapshots and calculated letter grades', async () => {
    const courses = new CourseRepository(asTransactionalRepositoryDatabase(database));
    const course = await courses.create({
      name: 'Organic Chemistry',
      semesterId,
      credits: 3,
    });
    const assessment = await grades.create({
      courseId: course.id,
      title: 'Midterm Exam',
      score: 45,
      maxScore: 50,
      assessmentDate: '2027-03-10',
    });

    expect(assessment).toMatchObject({
      courseId: course.id,
      semesterId,
      courseNameSnapshot: 'Organic Chemistry',
      courseCreditsSnapshot: 3,
      score: 45,
      maxScore: 50,
      assessmentDate: '2027-03-10',
      grade: 'A',
      gradePoints: 4,
    });

    await courses.update(course.id, { name: 'Advanced Chemistry', credits: 5 });
    await expect(
      grades.update(assessment.id, { score: 40, maxScore: 50, notes: 'Reviewed' })
    ).resolves.toMatchObject({
      courseNameSnapshot: 'Organic Chemistry',
      courseCreditsSnapshot: 3,
      score: 40,
      grade: 'B',
      gradePoints: 3,
      notes: 'Reviewed',
    });
  });

  it('retrieves assessments by course and semester and calculates credit-weighted GPA', async () => {
    const courses = new CourseRepository(asTransactionalRepositoryDatabase(database));
    const courseA = await courses.create({ name: 'Algebra', semesterId, credits: 3 });
    const courseB = await courses.create({ name: 'Writing', semesterId, credits: 4 });
    await grades.create({
      courseId: courseA.id,
      title: 'Quiz',
      score: 18,
      maxScore: 20,
      assessmentDate: '2027-02-01',
    });
    await grades.create({
      courseId: courseA.id,
      title: 'Final',
      score: 80,
      maxScore: 100,
      assessmentDate: '2027-05-01',
    });
    await grades.create({
      courseId: courseB.id,
      title: 'Final',
      score: 45,
      maxScore: 50,
      assessmentDate: '2027-05-02',
    });

    await expect(grades.getAll()).resolves.toHaveLength(3);
    await expect(grades.getByCourse(courseA.id)).resolves.toHaveLength(2);
    await expect(grades.getBySemester(semesterId)).resolves.toHaveLength(3);
    await expect(grades.calculateSemesterGpa(semesterId)).resolves.toBeCloseTo(25 / 7);
    await expect(grades.calculateCumulativeGpa()).resolves.toBeCloseTo(25 / 7);
    await expect(grades.getCourseResults()).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ courseId: courseA.id, percentage: 98 / 120 * 100 }),
        expect.objectContaining({ courseId: courseB.id, percentage: 90 }),
      ])
    );
  });

  it('rejects invalid scores, maximums, dates, and course references', async () => {
    const course = await new CourseRepository(asTransactionalRepositoryDatabase(database)).create({
      name: 'Statistics',
      semesterId,
      credits: 3,
    });
    const input = {
      courseId: course.id,
      title: 'Final Exam',
      score: 8,
      maxScore: 10,
      assessmentDate: '2027-05-01',
    };

    await expect(grades.create({ ...input, score: -1 })).rejects.toBeInstanceOf(ValidationError);
    await expect(grades.create({ ...input, score: 11 })).rejects.toBeInstanceOf(ValidationError);
    await expect(grades.create({ ...input, maxScore: 0 })).rejects.toBeInstanceOf(ValidationError);
    await expect(grades.create({ ...input, assessmentDate: '2027-02-30' })).rejects.toBeInstanceOf(
      ValidationError
    );
    await expect(
      grades.create({ ...input, courseId: 'missing-course' })
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('rejects case-insensitive duplicates but lets an assessment edit exclude itself', async () => {
    const course = await new CourseRepository(asTransactionalRepositoryDatabase(database)).create({
      name: 'Physics',
      semesterId,
      credits: 4,
    });
    const assessment = await grades.create({
      courseId: course.id,
      title: 'Midterm Exam',
      score: 8,
      maxScore: 10,
      assessmentDate: '2027-03-10',
    });

    await expect(
      grades.create({
        courseId: course.id,
        title: ' midterm exam ',
        score: 9,
        maxScore: 10,
        assessmentDate: '2027-03-10',
      })
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(
      grades.update(assessment.id, {
        title: 'MIDTERM EXAM',
        score: 9,
        maxScore: 10,
        assessmentDate: '2027-03-10',
      })
    ).resolves.toMatchObject({ title: 'MIDTERM EXAM', score: 9, grade: 'A' });
  });

  it('deletes an assessment and returns null GPA when no eligible graded courses remain', async () => {
    const course = await new CourseRepository(asTransactionalRepositoryDatabase(database)).create({
      name: 'Zero Credit Seminar',
      semesterId,
      credits: 0,
    });
    const assessment = await grades.create({
      courseId: course.id,
      title: 'Participation',
      score: 10,
      maxScore: 10,
      assessmentDate: '2027-04-10',
    });

    await expect(grades.calculateCumulativeGpa()).resolves.toBeNull();
    await expect(grades.delete(assessment.id)).resolves.toBe(true);
    await expect(grades.delete(assessment.id)).resolves.toBe(false);
    await expect(grades.getById(assessment.id)).resolves.toBeNull();
    await expect(grades.getAll()).resolves.toEqual([]);
  });

  it('persists assessment scores and calculated grades after reopening SQLite', async () => {
    const course = await new CourseRepository(asTransactionalRepositoryDatabase(database)).create({
      name: 'Botany',
      semesterId,
      credits: 2,
    });
    const assessment = await grades.create({
      courseId: course.id,
      title: 'Lab report',
      score: 17.5,
      maxScore: 20,
      assessmentDate: '2027-04-18',
    });

    database.close();
    database = new SQLiteTestDatabase(temporaryDatabase.path);
    await database.initializeSchema();
    grades = new GradeRepository(asTransactionalRepositoryDatabase(database), scale);

    await expect(grades.getById(assessment.id)).resolves.toEqual(assessment);
    await expect(grades.calculateSemesterGpa(semesterId)).resolves.toBe(3);
  });

  it('preserves legacy grade rows while upgrading the schema for multiple assessments', async () => {
    const legacyFile = createTemporaryDatabaseFile();
    const legacyDatabase = new SQLiteTestDatabase(legacyFile.path);
    try {
      for (const migration of migrations.slice(0, 4)) {
        await legacyDatabase.execAsync(migration.sql);
        await legacyDatabase.execAsync(`PRAGMA user_version = ${migration.version}`);
      }

      const course = await new CourseRepository(
        asTransactionalRepositoryDatabase(legacyDatabase)
      ).create({ name: 'Legacy course', semesterId: null, credits: 3 });
      const assignments = new AssignmentRepository(
        asTransactionalRepositoryDatabase(legacyDatabase)
      );
      const existingAssignment = await assignments.create({
        courseId: course.id,
        title: 'Keep existing assignment',
        dueAt: '2027-03-12T09:00:00Z',
      });
      await legacyDatabase.runAsync(
        `INSERT INTO grade_entries
          (id, course_id, semester_id, title, course_name_snapshot,
           course_credits_snapshot, grade, grade_points, notes, recorded_at,
           created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        'legacy-grade',
        course.id,
        null,
        'Final grade',
        'Legacy course',
        3,
        'B',
        3,
        'Existing record',
        '2027-05-01T00:00:00.000Z',
        '2027-05-01T00:00:00.000Z',
        '2027-05-01T00:00:00.000Z'
      );

      await migrateDatabase(legacyDatabase as unknown as MigrationDatabase);
      const upgraded = new GradeRepository(asTransactionalRepositoryDatabase(legacyDatabase), scale);
      await expect(upgraded.getById('legacy-grade')).resolves.toMatchObject({
        title: 'Final grade',
        grade: 'B',
        gradePoints: 3,
        score: null,
        maxScore: null,
        assessmentDate: null,
      });
      await expect(
        upgraded.create({
          courseId: course.id,
          title: 'Midterm',
          score: 40,
          maxScore: 50,
          assessmentDate: '2027-03-10',
        })
      ).resolves.toMatchObject({ courseId: course.id });
      await expect(upgraded.getAll()).resolves.toHaveLength(2);
      await expect(
        new CourseRepository(asTransactionalRepositoryDatabase(legacyDatabase)).getById(course.id)
      ).resolves.toEqual(course);
      await expect(assignments.getById(existingAssignment.id)).resolves.toEqual(existingAssignment);
    } finally {
      legacyDatabase.close();
      legacyFile.cleanup();
    }
  });
});
