import type { BackupTables, LocalBackupDocument } from '@/domain/backup';
import { AppSettingsRepository } from '@/repositories/app-settings-repository';
import { BackupRepository } from '@/repositories/backup-repository';
import {
  asRepositoryDatabase,
  asTransactionalRepositoryDatabase,
  createTemporaryDatabaseFile,
  SQLiteTestDatabase,
} from '../test-support/sqlite-test-database';

const BACKUP_TIME = '2027-02-03T04:05:06.000Z';

describe('BackupRepository', () => {
  let file: ReturnType<typeof createTemporaryDatabaseFile>;
  let database: SQLiteTestDatabase;
  let repository: BackupRepository;
  let settings: AppSettingsRepository;

  beforeEach(async () => {
    file = createTemporaryDatabaseFile();
    database = new SQLiteTestDatabase(file.path);
    await database.initializeSchema();
    repository = new BackupRepository(asTransactionalRepositoryDatabase(database));
    settings = new AppSettingsRepository(asRepositoryDatabase(database));
  });

  afterEach(() => {
    database.close();
    file.cleanup();
  });

  it('exports all supported records and excludes device-specific notification IDs', async () => {
    await seedRecords(database);
    await settings.updateAppearance('dark');

    const backup = await repository.createBackup('1.0.0', BACKUP_TIME);

    expect(backup.schemaVersion).toBe(8);
    expect(backup.data.appearance).toBe('dark');
    expect(backup.data.tables.semesters).toHaveLength(1);
    expect(backup.data.tables.courses).toHaveLength(1);
    expect(backup.data.tables.assignments).toHaveLength(1);
    expect(backup.data.tables.classes).toHaveLength(1);
    expect(backup.data.tables.exams).toHaveLength(1);
    expect(backup.data.tables.grade_entries).toHaveLength(1);
    expect(backup.data.tables.attendance_records).toHaveLength(1);
    expect(backup.data.tables.notification_preferences).toHaveLength(1);
    expect(backup.data.tables.notification_history).toHaveLength(1);
    expect(JSON.stringify(backup)).not.toContain('scheduled_notifications');
    expect(JSON.stringify(backup)).not.toContain('native-notification-id');
  });

  it('restores records transactionally, keeps backup metadata local, and persists after reopening', async () => {
    await seedRecords(database);
    await settings.updateAppearance('dark');
    await settings.recordBackupCreated(BACKUP_TIME);
    const backup = await repository.createBackup('1.0.0', BACKUP_TIME);

    await repository.resetAllData();
    expect(await count(database, 'courses')).toBe(0);
    await settings.recordBackupCreated(BACKUP_TIME);
    await repository.restoreBackup(backup);
    expect(await count(database, 'courses')).toBe(1);
    expect(await count(database, 'assignments')).toBe(1);
    expect(await count(database, 'classes')).toBe(1);
    expect(await count(database, 'exams')).toBe(1);
    expect(await count(database, 'grade_entries')).toBe(1);
    expect(await count(database, 'attendance_records')).toBe(1);
    expect(await settings.getAppearance()).toBe('dark');
    expect(await settings.getLastBackupAt()).toBe(BACKUP_TIME);
    expect(await count(database, 'scheduled_notifications')).toBe(1);

    database.close();
    database = new SQLiteTestDatabase(file.path);
    await database.initializeSchema();
    repository = new BackupRepository(asTransactionalRepositoryDatabase(database));
    settings = new AppSettingsRepository(asRepositoryDatabase(database));
    expect(await count(database, 'courses')).toBe(1);
    expect(await count(database, 'notification_history')).toBe(1);
    expect(await settings.getAppearance()).toBe('dark');
    expect(await repository.createBackup('1.0.0', BACKUP_TIME)).toEqual(backup);
  });

  it('rolls back the replacement when foreign-key validation fails', async () => {
    await seedRecords(database);
    const backup = await repository.createBackup('1.0.0', BACKUP_TIME);
    const invalidTables: BackupTables = {
      ...backup.data.tables,
      assignments: backup.data.tables.assignments.map((row) => ({
        ...row,
        course_id: 'missing-course',
      })),
    };
    const invalidBackup: LocalBackupDocument = {
      ...backup,
      data: { ...backup.data, tables: invalidTables },
    };

    await expect(repository.restoreBackup(invalidBackup)).rejects.toThrow(
      'Unable to restore local backup'
    );
    expect(await count(database, 'courses')).toBe(1);
    expect(await count(database, 'assignments')).toBe(1);
  });

  it('rejects schema mismatches before deleting existing records', async () => {
    await seedRecords(database);
    const backup = await repository.createBackup('1.0.0', BACKUP_TIME);
    const invalidTables: BackupTables = {
      ...backup.data.tables,
      courses: [{ id: 'course-1' }],
    };

    await expect(
      repository.restoreBackup({
        ...backup,
        data: { ...backup.data, tables: invalidTables },
      })
    ).rejects.toThrow('courses backup does not match');
    expect(await count(database, 'courses')).toBe(1);
  });

  it('rejects invalid reminder preferences before replacing existing records', async () => {
    await seedRecords(database);
    const backup = await repository.createBackup('1.0.0', BACKUP_TIME);
    const preference = backup.data.tables.notification_preferences[0];
    if (!preference) throw new Error('Notification preferences were not exported.');
    const invalidTables: BackupTables = {
      ...backup.data.tables,
      notification_preferences: [{ ...preference, exam_intervals: '[0]' }],
    };

    await expect(
      repository.restoreBackup({
        ...backup,
        data: { ...backup.data, tables: invalidTables },
      })
    ).rejects.toThrow('Saved exam reminder intervals are invalid');
    expect(await count(database, 'courses')).toBe(1);
    expect(await count(database, 'assignments')).toBe(1);
  });

  it('resets academic records, appearance, backup metadata, and reminder preferences', async () => {
    await seedRecords(database);
    await settings.updateAppearance('light');
    await settings.recordBackupCreated(BACKUP_TIME);

    await repository.resetAllData();

    expect(await count(database, 'courses')).toBe(0);
    expect(await count(database, 'notification_history')).toBe(0);
    expect(await count(database, 'notification_preferences')).toBe(1);
    expect(await count(database, 'scheduled_notifications')).toBe(1);
    expect(await settings.getAppearance()).toBe('system');
    expect(await settings.getLastBackupAt()).toBeNull();
    const preference = await database.getFirstAsync<{ enabled: number }>(
      'SELECT enabled FROM notification_preferences WHERE id = 1'
    );
    expect(preference?.enabled).toBe(0);
  });
});

async function seedRecords(database: SQLiteTestDatabase): Promise<void> {
  await database.runAsync(
    `INSERT INTO semesters
      (id, name, start_date, end_date, is_current, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    'semester-1',
    'Spring',
    '2027-01-01',
    '2027-05-31',
    1,
    BACKUP_TIME,
    BACKUP_TIME
  );
  await database.runAsync(
    `INSERT INTO courses
      (id, semester_id, name, code, credits, archived_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    'course-1',
    'semester-1',
    'Computer Science',
    'CS101',
    3,
    null,
    BACKUP_TIME,
    BACKUP_TIME
  );
  await database.runAsync(
    `INSERT INTO assignments
      (id, course_id, title, description, due_at, status, priority, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    'assignment-1',
    'course-1',
    'Project',
    null,
    BACKUP_TIME,
    'todo',
    'high',
    BACKUP_TIME,
    BACKUP_TIME
  );
  await database.runAsync(
    `INSERT INTO classes
      (id, course_id, title, day_of_week, starts_at, ends_at, location,
       start_date, end_date, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    'class-1',
    'course-1',
    'Lecture',
    1,
    '09:00',
    '10:00',
    'Room 1',
    null,
    null,
    BACKUP_TIME,
    BACKUP_TIME
  );
  await database.runAsync(
    `INSERT INTO exams
      (id, course_id, title, starts_at, location, notes, created_at, updated_at, ends_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    'exam-1',
    'course-1',
    'Midterm',
    BACKUP_TIME,
    null,
    null,
    BACKUP_TIME,
    BACKUP_TIME,
    null
  );
  await database.runAsync(
    `INSERT INTO grade_entries
      (id, course_id, semester_id, title, course_name_snapshot, course_credits_snapshot,
       grade, grade_points, notes, recorded_at, created_at, updated_at, score, max_score,
       assessment_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    'grade-1',
    'course-1',
    'semester-1',
    'Midterm',
    'Computer Science',
    3,
    'A',
    4,
    null,
    BACKUP_TIME,
    BACKUP_TIME,
    BACKUP_TIME,
    null,
    null,
    null
  );
  await database.runAsync(
    `INSERT INTO attendance_records
      (id, course_id, session_date, session_start_time, session_end_time, status,
       notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    'attendance-1',
    'course-1',
    '2027-02-01',
    '09:00',
    '10:00',
    'PRESENT',
    null,
    BACKUP_TIME,
    BACKUP_TIME
  );
  await database.runAsync(
    `INSERT INTO notification_history
      (id, notification_id, category, event_id, title, body, destination,
       scheduled_for, received_at, read_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    'history-1',
    'native-history-id',
    'exam',
    'exam-1',
    'Exam reminder',
    'Midterm',
    '/exam-form?id=exam-1',
    BACKUP_TIME,
    BACKUP_TIME,
    null
  );
  await database.runAsync(
    `INSERT INTO scheduled_notifications
      (id, schedule_key, category, event_id, notification_id, scheduled_for, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    'mapping-1',
    'class:class-1:2027-02-01:09:00',
    'class',
    'class-1',
    'native-notification-id',
    BACKUP_TIME,
    BACKUP_TIME
  );
}

async function count(database: SQLiteTestDatabase, table: string): Promise<number> {
  const row = await database.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM ${table}`
  );
  if (!row) throw new Error(`Count for ${table} was unavailable.`);
  return row.count;
}
