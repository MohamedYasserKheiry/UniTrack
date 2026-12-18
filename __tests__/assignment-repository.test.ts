import { ValidationError } from '@/domain/errors';
import { migrateDatabase, migrations, type MigrationDatabase } from '@/database/migrations';
import {
  AssignmentRepository,
  type AssignmentPriority,
} from '@/repositories/assignment-repository';
import { CourseRepository } from '@/repositories/course-repository';
import {
  asRepositoryDatabase,
  createTemporaryDatabaseFile,
  SQLiteTestDatabase,
} from '../test-support/sqlite-test-database';

describe('AssignmentRepository', () => {
  let temporaryDatabase: ReturnType<typeof createTemporaryDatabaseFile>;
  let database: SQLiteTestDatabase;
  let assignments: AssignmentRepository;
  let courseId: string;

  beforeEach(async () => {
    temporaryDatabase = createTemporaryDatabaseFile();
    database = new SQLiteTestDatabase(temporaryDatabase.path);
    await database.initializeSchema();
    const courses = new CourseRepository(asRepositoryDatabase(database));
    courseId = (await courses.create({ name: 'Physics', credits: 4 })).id;
    assignments = new AssignmentRepository(asRepositoryDatabase(database));
  });

  afterEach(() => {
    database.close();
    temporaryDatabase.cleanup();
  });

  it('creates, retrieves, updates, and completes assignments', async () => {
    const assignment = await assignments.create({
      courseId,
      title: ' Lab report ',
      description: '  ',
      dueAt: '2026-12-20T10:00:00+02:00',
    });

    expect(assignment.title).toBe('Lab report');
    expect(assignment.description).toBeNull();
    expect(assignment.dueAt).toBe('2026-12-20T08:00:00.000Z');
    expect(assignment.status).toBe('todo');
    expect(assignment.priority).toBe('medium');
    await expect(assignments.getById(assignment.id)).resolves.toEqual(assignment);
    await expect(
      assignments.update(assignment.id, { title: 'Final lab report', status: 'in_progress' })
    ).resolves.toMatchObject({ title: 'Final lab report', status: 'in_progress' });
    await expect(assignments.markCompleted(assignment.id)).resolves.toMatchObject({
      status: 'completed',
    });
  });

  it('filters by course, status, and inclusive deadline bounds', async () => {
    const first = await assignments.create({
      courseId,
      title: 'First',
      dueAt: '2026-12-18T10:00:00Z',
    });
    const second = await assignments.create({
      courseId,
      title: 'Second',
      dueAt: '2026-12-20T10:00:00Z',
      status: 'in_progress',
    });
    await assignments.create({
      courseId,
      title: 'Third',
      dueAt: '2026-12-22T10:00:00Z',
    });

    await expect(
      assignments.getAll({
        courseId,
        status: 'todo',
        dueAfter: '2026-12-18T10:00:00Z',
        dueBefore: '2026-12-22T10:00:00Z',
      })
    ).resolves.toEqual([first, expect.objectContaining({ title: 'Third' })]);
    await expect(assignments.getAll({ status: 'in_progress' })).resolves.toEqual([
      second,
    ]);
    await expect(
      assignments.getAll({
        dueAfter: '2026-12-22T10:00:00Z',
        dueBefore: '2026-12-18T10:00:00Z',
      })
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('creates, updates, and filters assignments by priority', async () => {
    const low = await assignments.create({
      courseId,
      title: 'Reading',
      dueAt: '2026-12-18T10:00:00Z',
      priority: 'low',
    });
    const high = await assignments.create({
      courseId,
      title: 'Presentation',
      dueAt: '2026-12-20T10:00:00Z',
      priority: 'high',
    });

    await expect(assignments.getAll({ priority: 'low' })).resolves.toEqual([low]);
    await expect(assignments.update(low.id, { priority: 'high' })).resolves.toMatchObject({
      priority: 'high',
    });
    await expect(assignments.getAll({ priority: 'high' })).resolves.toEqual([
      expect.objectContaining({ id: low.id, priority: 'high' }),
      high,
    ]);
    await expect(
      assignments.create({
        courseId,
        title: 'Invalid priority',
        dueAt: '2026-12-21T10:00:00Z',
        priority: 'urgent' as AssignmentPriority,
      })
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it('migrates existing SQLite assignments to the default medium priority', async () => {
    const legacyFile = createTemporaryDatabaseFile();
    const legacyDatabase = new SQLiteTestDatabase(legacyFile.path);
    try {
      await legacyDatabase.execAsync(migrations[0]!.sql);
      await legacyDatabase.execAsync('PRAGMA user_version = 1');
      await legacyDatabase.execAsync(migrations[1]!.sql);
      await legacyDatabase.execAsync('PRAGMA user_version = 2');

      const legacyCourses = new CourseRepository(asRepositoryDatabase(legacyDatabase));
      const legacyCourse = await legacyCourses.create({ name: 'Legacy course', credits: 3 });
      await legacyDatabase.runAsync(
        `INSERT INTO assignments
          (id, course_id, title, due_at, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        'legacy-assignment',
        legacyCourse.id,
        'Existing assignment',
        '2026-12-20T10:00:00Z',
        'todo',
        '2026-12-01T10:00:00Z',
        '2026-12-01T10:00:00Z'
      );

      await migrateDatabase(legacyDatabase as unknown as MigrationDatabase);
      await expect(
        new AssignmentRepository(asRepositoryDatabase(legacyDatabase)).getById('legacy-assignment')
      ).resolves.toMatchObject({ title: 'Existing assignment', priority: 'medium' });
    } finally {
      legacyDatabase.close();
      legacyFile.cleanup();
    }
  });

  it('rejects invalid input and missing course references', async () => {
    await expect(
      assignments.create({
        courseId: 'missing-course',
        title: 'Orphan assignment',
        dueAt: '2026-12-20T10:00:00Z',
      })
    ).rejects.toMatchObject({ name: 'RepositoryError' });
    await expect(
      assignments.create({ courseId, title: 'Invalid date', dueAt: 'tomorrow' })
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      assignments.update('missing-assignment', { status: 'completed' })
    ).resolves.toBeNull();
  });

  it('deletes assignments and persists remaining records after reopening SQLite', async () => {
    const removed = await assignments.create({
      courseId,
      title: 'Remove me',
      dueAt: '2026-12-18T10:00:00Z',
    });
    const retained = await assignments.create({
      courseId,
      title: 'Keep me',
      dueAt: '2026-12-21T10:00:00Z',
    });
    await expect(assignments.delete(removed.id)).resolves.toBe(true);
    await expect(assignments.delete(removed.id)).resolves.toBe(false);

    database.close();
    database = new SQLiteTestDatabase(temporaryDatabase.path);
    await database.initializeSchema();
    assignments = new AssignmentRepository(asRepositoryDatabase(database));

    await expect(assignments.getById(removed.id)).resolves.toBeNull();
    await expect(assignments.getById(retained.id)).resolves.toEqual(retained);
    await expect(assignments.getAll({ courseId })).resolves.toEqual([retained]);
  });
});
