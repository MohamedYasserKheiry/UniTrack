import { ValidationError } from '@/domain/errors';
import { CourseRepository } from '@/repositories/course-repository';
import { AssignmentRepository } from '@/repositories/assignment-repository';
import {
  asRepositoryDatabase,
  createTemporaryDatabaseFile,
  SQLiteTestDatabase,
} from '../test-support/sqlite-test-database';

describe('CourseRepository', () => {
  let temporaryDatabase: ReturnType<typeof createTemporaryDatabaseFile>;
  let database: SQLiteTestDatabase;
  let courses: CourseRepository;

  beforeEach(async () => {
    temporaryDatabase = createTemporaryDatabaseFile();
    database = new SQLiteTestDatabase(temporaryDatabase.path);
    await database.initializeSchema();
    courses = new CourseRepository(asRepositoryDatabase(database));
  });

  afterEach(() => {
    database.close();
    temporaryDatabase.cleanup();
  });

  it('creates parameterized courses and retrieves only active courses', async () => {
    const course = await courses.create({
      name: "Math'); DELETE FROM courses; --",
      code: ' MATH 101 ',
      credits: 3,
    });

    expect(course.name).toBe("Math'); DELETE FROM courses; --");
    expect(course.code).toBe('MATH 101');
    expect(course.id).toMatch(/^[a-f0-9]{32}$/);
    await expect(courses.getAllActive()).resolves.toEqual([course]);
  });

  it('updates, archives, and restores a course without losing its record', async () => {
    const course = await courses.create({ name: 'History', credits: 4 });

    await expect(courses.update(course.id, { credits: 5, code: 'HIST-5' })).resolves.toMatchObject({
      id: course.id,
      credits: 5,
      code: 'HIST-5',
    });
    await expect(courses.archive(course.id)).resolves.toMatchObject({
      id: course.id,
      archivedAt: expect.any(String),
    });
    await expect(courses.getAllActive()).resolves.toEqual([]);
    await expect(courses.getAllArchived()).resolves.toEqual([
      expect.objectContaining({ id: course.id, name: 'History' }),
    ]);
    await expect(courses.getById(course.id)).resolves.toMatchObject({ name: 'History' });
    await expect(courses.restore(course.id)).resolves.toMatchObject({
      id: course.id,
      archivedAt: null,
    });
    await expect(courses.getAllActive()).resolves.toHaveLength(1);
    await expect(courses.getAllArchived()).resolves.toEqual([]);
  });

  it('validates updates and reports missing records without hiding errors', async () => {
    const course = await courses.create({ name: 'Biology', credits: 3 });

    await expect(courses.create({ name: '  ', credits: 3 })).rejects.toBeInstanceOf(
      ValidationError
    );
    await expect(courses.create({ name: 'Chemistry', credits: Number.NaN })).rejects.toBeInstanceOf(
      ValidationError
    );
    await expect(courses.update(course.id, {})).rejects.toBeInstanceOf(ValidationError);
    await expect(courses.update('missing-course', { name: 'Updated' })).resolves.toBeNull();
  });

  it('preserves archived courses and linked assignments after reopening the database', async () => {
    const course = await courses.create({ name: 'Literature', credits: 3 });
    const assignments = new AssignmentRepository(asRepositoryDatabase(database));
    const assignment = await assignments.create({
      courseId: course.id,
      title: 'Reading response',
      dueAt: '2026-12-20T09:00:00Z',
    });
    await courses.archive(course.id);

    database.close();
    database = new SQLiteTestDatabase(temporaryDatabase.path);
    await database.initializeSchema();
    courses = new CourseRepository(asRepositoryDatabase(database));

    await expect(courses.getAllActive()).resolves.toEqual([]);
    await expect(courses.getById(course.id)).resolves.toMatchObject({
      name: 'Literature',
      archivedAt: expect.any(String),
    });
    await expect(
      new AssignmentRepository(asRepositoryDatabase(database)).getById(assignment.id)
    ).resolves.toMatchObject({ title: 'Reading response', courseId: course.id });
    await expect(database.runAsync('DELETE FROM courses WHERE id = ?', course.id)).rejects.toThrow();
  });
});
