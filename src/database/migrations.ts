import type { SQLiteDatabase } from 'expo-sqlite';

export type Migration = {
  version: number;
  sql: string;
};

export const migrations: Migration[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE semesters (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL CHECK (length(trim(name)) > 0),
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        is_current INTEGER NOT NULL DEFAULT 0 CHECK (is_current IN (0, 1)),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (start_date <= end_date)
      );

      CREATE UNIQUE INDEX semesters_single_current_idx
        ON semesters (is_current)
        WHERE is_current = 1;

      CREATE TABLE courses (
        id TEXT PRIMARY KEY NOT NULL,
        semester_id TEXT REFERENCES semesters (id) ON DELETE RESTRICT,
        name TEXT NOT NULL CHECK (length(trim(name)) > 0),
        code TEXT,
        credits REAL NOT NULL DEFAULT 0 CHECK (credits >= 0),
        archived_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX courses_semester_id_idx ON courses (semester_id);
      CREATE INDEX courses_archived_at_idx ON courses (archived_at);

      CREATE TABLE assignments (
        id TEXT PRIMARY KEY NOT NULL,
        course_id TEXT NOT NULL REFERENCES courses (id) ON DELETE RESTRICT,
        title TEXT NOT NULL CHECK (length(trim(title)) > 0),
        description TEXT,
        due_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'todo'
          CHECK (status IN ('todo', 'in_progress', 'completed')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX assignments_course_id_idx ON assignments (course_id);
      CREATE INDEX assignments_due_at_idx ON assignments (due_at);

      CREATE TABLE classes (
        id TEXT PRIMARY KEY NOT NULL,
        course_id TEXT NOT NULL REFERENCES courses (id) ON DELETE RESTRICT,
        title TEXT NOT NULL CHECK (length(trim(title)) > 0),
        day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
        starts_at TEXT NOT NULL,
        ends_at TEXT NOT NULL,
        location TEXT,
        start_date TEXT,
        end_date TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (starts_at < ends_at),
        CHECK (start_date IS NULL OR end_date IS NULL OR start_date <= end_date)
      );

      CREATE INDEX classes_course_id_idx ON classes (course_id);
      CREATE INDEX classes_day_time_idx ON classes (day_of_week, starts_at);

      CREATE TABLE exams (
        id TEXT PRIMARY KEY NOT NULL,
        course_id TEXT NOT NULL REFERENCES courses (id) ON DELETE RESTRICT,
        title TEXT NOT NULL CHECK (length(trim(title)) > 0),
        starts_at TEXT NOT NULL,
        location TEXT,
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX exams_course_id_idx ON exams (course_id);
      CREATE INDEX exams_starts_at_idx ON exams (starts_at);

      CREATE TABLE grade_entries (
        id TEXT PRIMARY KEY NOT NULL,
        course_id TEXT NOT NULL REFERENCES courses (id) ON DELETE RESTRICT,
        semester_id TEXT REFERENCES semesters (id) ON DELETE RESTRICT,
        title TEXT NOT NULL CHECK (length(trim(title)) > 0),
        course_name_snapshot TEXT NOT NULL,
        course_credits_snapshot REAL NOT NULL CHECK (course_credits_snapshot >= 0),
        grade TEXT NOT NULL,
        grade_points REAL CHECK (grade_points IS NULL OR grade_points >= 0),
        notes TEXT,
        recorded_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX grade_entries_course_id_idx ON grade_entries (course_id);
      CREATE INDEX grade_entries_semester_id_idx ON grade_entries (semester_id);
      CREATE INDEX grade_entries_recorded_at_idx ON grade_entries (recorded_at);
    `,
  },
  {
    version: 2,
    sql: `
      CREATE UNIQUE INDEX grade_entries_course_semester_unique_idx
        ON grade_entries (course_id, semester_id)
        WHERE semester_id IS NOT NULL;

      CREATE UNIQUE INDEX grade_entries_course_without_semester_unique_idx
        ON grade_entries (course_id)
        WHERE semester_id IS NULL;
    `,
  },
  {
    version: 3,
    sql: `
      ALTER TABLE assignments
        ADD COLUMN priority TEXT NOT NULL DEFAULT 'medium'
        CHECK (priority IN ('low', 'medium', 'high'));
    `,
  },
  {
    version: 4,
    sql: `
      ALTER TABLE exams ADD COLUMN ends_at TEXT;
    `,
  },
  {
    version: 5,
    sql: `
      DROP INDEX grade_entries_course_semester_unique_idx;
      DROP INDEX grade_entries_course_without_semester_unique_idx;

      ALTER TABLE grade_entries
        ADD COLUMN score REAL CHECK (score IS NULL OR score >= 0);
      ALTER TABLE grade_entries
        ADD COLUMN max_score REAL CHECK (max_score IS NULL OR max_score > 0);
      ALTER TABLE grade_entries ADD COLUMN assessment_date TEXT;

      CREATE UNIQUE INDEX grade_entries_assessment_unique_idx
        ON grade_entries (course_id, lower(trim(title)), assessment_date)
        WHERE assessment_date IS NOT NULL;
    `,
  },
  {
    version: 6,
    sql: `
      CREATE TABLE attendance_records (
        id TEXT PRIMARY KEY NOT NULL,
        course_id TEXT NOT NULL REFERENCES courses (id) ON DELETE RESTRICT,
        session_date TEXT NOT NULL,
        session_start_time TEXT,
        session_end_time TEXT,
        status TEXT NOT NULL
          CHECK (status IN ('PRESENT', 'ABSENT', 'LATE', 'EXCUSED')),
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (
          session_start_time IS NULL OR (
            length(session_start_time) = 5
            AND session_start_time GLOB '[0-2][0-9]:[0-5][0-9]'
            AND substr(session_start_time, 1, 2) <= '23'
          )
        ),
        CHECK (
          session_end_time IS NULL OR (
            length(session_end_time) = 5
            AND session_end_time GLOB '[0-2][0-9]:[0-5][0-9]'
            AND substr(session_end_time, 1, 2) <= '23'
          )
        ),
        CHECK (
          session_start_time IS NULL OR
          session_end_time IS NULL OR
          session_start_time < session_end_time
        )
      );

      CREATE INDEX attendance_records_course_date_idx
        ON attendance_records (course_id, session_date DESC);
      CREATE INDEX attendance_records_status_date_idx
        ON attendance_records (status, session_date DESC);

      CREATE UNIQUE INDEX attendance_records_timed_session_unique_idx
        ON attendance_records (course_id, session_date, session_start_time)
        WHERE session_start_time IS NOT NULL;
      CREATE UNIQUE INDEX attendance_records_untimed_session_unique_idx
        ON attendance_records (course_id, session_date)
        WHERE session_start_time IS NULL;
    `,
  },
  {
    version: 7,
    sql: `
      CREATE TABLE notification_preferences (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
        exams_enabled INTEGER NOT NULL DEFAULT 1 CHECK (exams_enabled IN (0, 1)),
        classes_enabled INTEGER NOT NULL DEFAULT 1 CHECK (classes_enabled IN (0, 1)),
        deadlines_enabled INTEGER NOT NULL DEFAULT 1 CHECK (deadlines_enabled IN (0, 1)),
        exam_intervals TEXT NOT NULL DEFAULT '[1440,60]',
        class_intervals TEXT NOT NULL DEFAULT '[15]',
        deadline_intervals TEXT NOT NULL DEFAULT '[1440,60]',
        updated_at TEXT NOT NULL
      );

      INSERT INTO notification_preferences (id, updated_at)
      VALUES (1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

      CREATE TABLE scheduled_notifications (
        id TEXT PRIMARY KEY NOT NULL,
        schedule_key TEXT NOT NULL UNIQUE,
        category TEXT NOT NULL CHECK (category IN ('exam', 'class', 'deadline')),
        event_id TEXT NOT NULL,
        notification_id TEXT NOT NULL UNIQUE,
        scheduled_for TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX scheduled_notifications_event_idx
        ON scheduled_notifications (category, event_id);

      CREATE TABLE notification_history (
        id TEXT PRIMARY KEY NOT NULL,
        notification_id TEXT NOT NULL UNIQUE,
        category TEXT NOT NULL CHECK (category IN ('exam', 'class', 'deadline')),
        event_id TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        destination TEXT NOT NULL,
        scheduled_for TEXT NOT NULL,
        received_at TEXT NOT NULL,
        read_at TEXT
      );

      CREATE INDEX notification_history_received_idx
        ON notification_history (received_at DESC);
    `,
  },
  {
    version: 8,
    sql: `
      CREATE TABLE app_settings (
        id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
        appearance TEXT NOT NULL DEFAULT 'system'
          CHECK (appearance IN ('system', 'light', 'dark')),
        last_backup_at TEXT
      );

      INSERT INTO app_settings (id, appearance, last_backup_at)
      VALUES (1, 'system', NULL);
    `,
  },
];

export type MigrationDatabase = Pick<
  SQLiteDatabase,
  'execAsync' | 'getFirstAsync' | 'withTransactionAsync'
>;

export async function migrateDatabase(database: MigrationDatabase): Promise<void> {
  const versionRow = await database.getFirstAsync<{ user_version: number }>(
    'PRAGMA user_version'
  );
  if (versionRow === null) {
    throw new Error('Unable to read the SQLite schema version.');
  }

  let currentVersion = versionRow.user_version;
  const latestVersion = migrations[migrations.length - 1]?.version ?? 0;
  if (currentVersion > latestVersion) {
    throw new Error(
      `Database schema version ${currentVersion} is newer than this app supports (${latestVersion}).`
    );
  }

  for (const migration of migrations) {
    if (migration.version <= currentVersion) continue;
    if (migration.version !== currentVersion + 1) {
      throw new Error(`Missing database migration ${currentVersion + 1}.`);
    }

    await database.withTransactionAsync(async () => {
      await database.execAsync(migration.sql);
      await database.execAsync(`PRAGMA user_version = ${migration.version}`);
    });
    currentVersion = migration.version;
  }
}
