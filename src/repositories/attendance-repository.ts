import type { SQLiteBindValue } from 'expo-sqlite';

import {
  calculateAttendanceCountsFromStatusCounts,
  calculateCourseAttendanceSummary,
  calculateOverallAttendanceSummary,
  getAttendanceLevel,
  isAttendanceStatus,
  type AttendanceStatus,
  type CourseAttendanceSummary,
  type OverallAttendanceSummary,
} from '@/domain/attendance';
import { ConflictError, ValidationError } from '@/domain/errors';
import {
  normalizeIdentifier,
  normalizeIsoDate,
  normalizeOptionalText,
  normalizeTime,
} from '@/domain/validation';
import {
  generateRecordId,
  type TransactionalRepositoryDatabase,
  withRepositoryError,
} from '@/repositories/repository-utils';

export type AttendanceRecord = {
  id: string;
  courseId: string;
  courseName: string;
  sessionDate: string;
  sessionStartTime: string | null;
  sessionEndTime: string | null;
  status: AttendanceStatus;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateAttendanceInput = {
  courseId: string;
  sessionDate: string;
  sessionStartTime?: string | null;
  sessionEndTime?: string | null;
  status: AttendanceStatus;
  notes?: string | null;
};

export type UpdateAttendanceInput = Partial<CreateAttendanceInput>;

export type AttendanceFilters = {
  courseId?: string;
  sessionDate?: string;
  status?: AttendanceStatus;
};

type AttendanceRow = Omit<AttendanceRecord, 'courseName'> & {
  courseName: string | null;
};

type AttendanceAggregateRow = {
  totalRecordedSessions: number;
  presentSessions: number;
  absentSessions: number;
  lateSessions: number;
  excusedSessions: number;
  coursesWithRecords: number;
};

const ATTENDANCE_COLUMNS = `
  attendance_records.id AS id,
  attendance_records.course_id AS courseId,
  courses.name AS courseName,
  attendance_records.session_date AS sessionDate,
  attendance_records.session_start_time AS sessionStartTime,
  attendance_records.session_end_time AS sessionEndTime,
  attendance_records.status AS status,
  attendance_records.notes AS notes,
  attendance_records.created_at AS createdAt,
  attendance_records.updated_at AS updatedAt
`;

export class AttendanceRepository {
  constructor(private readonly database: TransactionalRepositoryDatabase) {}

  async create(input: CreateAttendanceInput): Promise<AttendanceRecord> {
    const record = normalizeAttendanceInput(input);

    return withRepositoryError('create attendance record', async () => {
      const createdRecords: AttendanceRecord[] = [];
      await this.database.withTransactionAsync(async () => {
        await this.assertCourseExists(record.courseId);
        await this.assertNoDuplicate(record);

        const id = await generateRecordId(this.database);
        const now = new Date().toISOString();
        try {
          const result = await this.database.runAsync(
            `INSERT INTO attendance_records
              (id, course_id, session_date, session_start_time, session_end_time,
               status, notes, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            id,
            record.courseId,
            record.sessionDate,
            record.sessionStartTime,
            record.sessionEndTime,
            record.status,
            record.notes,
            now,
            now
          );
          if (result.changes !== 1) {
            throw new Error('SQLite did not insert the attendance record.');
          }
        } catch (error) {
          throwIfDuplicateConstraint(error);
          throw error;
        }

        createdRecords.push({ id, ...record, courseName: '', createdAt: now, updatedAt: now });
      });

      const created = createdRecords[0];
      if (!created) {
        throw new Error('The attendance-record transaction completed without a result.');
      }
      const persisted = await this.getById(created.id);
      if (!persisted) throw new Error('SQLite inserted attendance but could not retrieve it.');
      return persisted;
    });
  }

  async getAll(filters: AttendanceFilters = {}): Promise<AttendanceRecord[]> {
    const conditions: string[] = [];
    const values: SQLiteBindValue[] = [];
    if (filters.courseId !== undefined) {
      conditions.push('attendance_records.course_id = ?');
      values.push(normalizeIdentifier(filters.courseId, 'Course ID'));
    }
    if (filters.sessionDate !== undefined) {
      conditions.push('attendance_records.session_date = ?');
      values.push(normalizeIsoDate(filters.sessionDate, 'Session date'));
    }
    if (filters.status !== undefined) {
      conditions.push('attendance_records.status = ?');
      values.push(normalizeAttendanceStatus(filters.status));
    }

    return this.queryRecords(
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
      values,
      'retrieve attendance records'
    );
  }

  async getById(id: string): Promise<AttendanceRecord | null> {
    const recordId = normalizeIdentifier(id, 'Attendance record ID');
    return withRepositoryError('retrieve attendance record', async () => {
      const row = await this.database.getFirstAsync<AttendanceRow>(
        `SELECT ${ATTENDANCE_COLUMNS}
         FROM attendance_records
         LEFT JOIN courses ON courses.id = attendance_records.course_id
         WHERE attendance_records.id = ?`,
        recordId
      );
      return row ? mapAttendance(row) : null;
    });
  }

  async getByCourse(courseId: string): Promise<AttendanceRecord[]> {
    return this.getAll({ courseId });
  }

  async getByDate(sessionDate: string): Promise<AttendanceRecord[]> {
    return this.getAll({ sessionDate });
  }

  async getByStatus(status: AttendanceStatus): Promise<AttendanceRecord[]> {
    return this.getAll({ status });
  }

  async getRecent(limit = 20): Promise<AttendanceRecord[]> {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new ValidationError('Attendance history limit must be a positive integer.');
    }
    return withRepositoryError('retrieve recent attendance records', async () => {
      const rows = await this.database.getAllAsync<AttendanceRow>(
        `SELECT ${ATTENDANCE_COLUMNS}
         FROM attendance_records
         LEFT JOIN courses ON courses.id = attendance_records.course_id
         ORDER BY attendance_records.session_date DESC,
                  attendance_records.session_start_time DESC,
                  attendance_records.created_at DESC
         LIMIT ?`,
        limit
      );
      return rows.map(mapAttendance);
    });
  }

  async update(id: string, patch: UpdateAttendanceInput): Promise<AttendanceRecord | null> {
    const recordId = normalizeIdentifier(id, 'Attendance record ID');
    const normalized = normalizeAttendancePatch(patch);
    if (normalized.updates.length === 0) {
      throw new ValidationError('At least one attendance field must be provided.');
    }

    return withRepositoryError('update attendance record', async () => {
      let changed = false;
      await this.database.withTransactionAsync(async () => {
        const current = await this.getById(recordId);
        if (!current) return;

        const next = { ...current, ...normalized.patch };
        validateTimeRange(next.sessionStartTime, next.sessionEndTime);
        await this.assertCourseExists(next.courseId);
        await this.assertNoDuplicate(next, recordId);

        const updatedAt = new Date().toISOString();
        const assignments = normalized.updates.map(([column]) => `${column} = ?`);
        const values = normalized.updates.map(([, value]) => value);
        assignments.push('updated_at = ?');
        values.push(updatedAt);
        try {
          const result = await this.database.runAsync(
            `UPDATE attendance_records
             SET ${assignments.join(', ')}
             WHERE id = ?`,
            ...values,
            recordId
          );
          changed = result.changes === 1;
        } catch (error) {
          throwIfDuplicateConstraint(error);
          throw error;
        }
      });
      return changed ? this.getById(recordId) : null;
    });
  }

  async delete(id: string): Promise<boolean> {
    const recordId = normalizeIdentifier(id, 'Attendance record ID');
    return withRepositoryError('delete attendance record', async () => {
      const result = await this.database.runAsync(
        'DELETE FROM attendance_records WHERE id = ?',
        recordId
      );
      return result.changes > 0;
    });
  }

  async getCourseSummaries(): Promise<CourseAttendanceSummary[]> {
    const records = await this.getAll();
    return summarizeByCourse(records);
  }

  async getOverallSummary(): Promise<OverallAttendanceSummary> {
    return withRepositoryError('retrieve overall attendance summary', async () => {
      const row = await this.database.getFirstAsync<AttendanceAggregateRow>(
        `SELECT
           COUNT(*) AS totalRecordedSessions,
           COUNT(CASE WHEN status = 'PRESENT' THEN 1 END) AS presentSessions,
           COUNT(CASE WHEN status = 'ABSENT' THEN 1 END) AS absentSessions,
           COUNT(CASE WHEN status = 'LATE' THEN 1 END) AS lateSessions,
           COUNT(CASE WHEN status = 'EXCUSED' THEN 1 END) AS excusedSessions,
           COUNT(DISTINCT course_id) AS coursesWithRecords
         FROM attendance_records`
      );
      if (!row) throw new Error('SQLite did not return the attendance summary.');

      const counts = calculateAttendanceCountsFromStatusCounts({
        PRESENT: row.presentSessions,
        ABSENT: row.absentSessions,
        LATE: row.lateSessions,
        EXCUSED: row.excusedSessions,
      });
      return {
        ...counts,
        coursesWithRecords: row.coursesWithRecords,
        level: getAttendanceLevel(counts.attendancePercentage),
      };
    });
  }

  async getOverview(): Promise<{
    records: AttendanceRecord[];
    courses: CourseAttendanceSummary[];
    summary: OverallAttendanceSummary;
  }> {
    const records = await this.getAll();
    const courses = summarizeByCourse(records);
    return {
      records,
      courses,
      summary: calculateOverallAttendanceSummary(courses),
    };
  }

  private async queryRecords(
    whereClause: string,
    values: SQLiteBindValue[],
    operation: string
  ): Promise<AttendanceRecord[]> {
    return withRepositoryError(operation, async () => {
      const rows = await this.database.getAllAsync<AttendanceRow>(
        `SELECT ${ATTENDANCE_COLUMNS}
         FROM attendance_records
         LEFT JOIN courses ON courses.id = attendance_records.course_id
         ${whereClause}
         ORDER BY attendance_records.session_date DESC,
                  attendance_records.session_start_time DESC,
                  attendance_records.created_at DESC`,
        ...values
      );
      return rows.map(mapAttendance);
    });
  }

  private async assertCourseExists(courseId: string): Promise<void> {
    const row = await this.database.getFirstAsync<{ id: string }>(
      'SELECT id FROM courses WHERE id = ?',
      courseId
    );
    if (!row) throw new ValidationError('Choose an existing course for this attendance record.');
  }

  private async assertNoDuplicate(
    record: Pick<AttendanceRecord, 'courseId' | 'sessionDate' | 'sessionStartTime'>,
    excludeId?: string
  ): Promise<void> {
    const timeCondition =
      record.sessionStartTime === null
        ? 'session_start_time IS NULL'
        : 'session_start_time = ?';
    const values: SQLiteBindValue[] = [record.courseId, record.sessionDate];
    if (record.sessionStartTime !== null) values.push(record.sessionStartTime);
    let excludeCondition = '';
    if (excludeId !== undefined) {
      excludeCondition = ' AND id <> ?';
      values.push(excludeId);
    }

    const duplicate = await this.database.getFirstAsync<{ id: string }>(
      `SELECT id
       FROM attendance_records
       WHERE course_id = ? AND session_date = ? AND ${timeCondition}${excludeCondition}
       LIMIT 1`,
      ...values
    );
    if (duplicate) {
      throw new ConflictError('Attendance has already been recorded for this course session.');
    }
  }
}

function normalizeAttendanceInput(input: CreateAttendanceInput) {
  const normalized = {
    courseId: normalizeIdentifier(input.courseId, 'Course ID'),
    sessionDate: normalizeIsoDate(input.sessionDate, 'Session date'),
    sessionStartTime: normalizeOptionalTime(input.sessionStartTime, 'Session start time'),
    sessionEndTime: normalizeOptionalTime(input.sessionEndTime, 'Session end time'),
    status: normalizeAttendanceStatus(input.status),
    notes: normalizeOptionalText(input.notes, 'Attendance notes'),
  };
  validateTimeRange(normalized.sessionStartTime, normalized.sessionEndTime);
  return normalized;
}

function normalizeAttendancePatch(patch: UpdateAttendanceInput) {
  const updates: [string, SQLiteBindValue][] = [];
  const normalized: Partial<
    Omit<AttendanceRecord, 'id' | 'courseName' | 'createdAt' | 'updatedAt'>
  > = {};
  if (patch.courseId !== undefined) {
    normalized.courseId = normalizeIdentifier(patch.courseId, 'Course ID');
    updates.push(['course_id', normalized.courseId]);
  }
  if (patch.sessionDate !== undefined) {
    normalized.sessionDate = normalizeIsoDate(patch.sessionDate, 'Session date');
    updates.push(['session_date', normalized.sessionDate]);
  }
  if (patch.sessionStartTime !== undefined) {
    normalized.sessionStartTime = normalizeOptionalTime(
      patch.sessionStartTime,
      'Session start time'
    );
    updates.push(['session_start_time', normalized.sessionStartTime]);
  }
  if (patch.sessionEndTime !== undefined) {
    normalized.sessionEndTime = normalizeOptionalTime(patch.sessionEndTime, 'Session end time');
    updates.push(['session_end_time', normalized.sessionEndTime]);
  }
  if (patch.status !== undefined) {
    normalized.status = normalizeAttendanceStatus(patch.status);
    updates.push(['status', normalized.status]);
  }
  if (patch.notes !== undefined) {
    normalized.notes = normalizeOptionalText(patch.notes, 'Attendance notes');
    updates.push(['notes', normalized.notes]);
  }

  return { updates, patch: normalized };
}

function normalizeOptionalTime(value: string | null | undefined, label: string): string | null {
  return value == null ? null : normalizeTime(value, label);
}

function normalizeAttendanceStatus(value: unknown): AttendanceStatus {
  if (!isAttendanceStatus(value)) {
    throw new ValidationError('Choose a valid attendance status.');
  }
  return value;
}

function validateTimeRange(start: string | null, end: string | null): void {
  if (start !== null && end !== null && start >= end) {
    throw new ValidationError('Session end time must be after its start time.');
  }
}

function throwIfDuplicateConstraint(error: unknown): void {
  if (
    error instanceof Error &&
    error.message.includes('UNIQUE constraint failed: attendance_records.')
  ) {
    throw new ConflictError('Attendance has already been recorded for this course session.');
  }
}

function mapAttendance(row: AttendanceRow): AttendanceRecord {
  if (!isAttendanceStatus(row.status)) {
    throw new Error('The stored attendance status is invalid.');
  }
  return {
    id: row.id,
    courseId: row.courseId,
    courseName: row.courseName ?? 'Course unavailable',
    sessionDate: row.sessionDate,
    sessionStartTime: row.sessionStartTime,
    sessionEndTime: row.sessionEndTime,
    status: row.status,
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function summarizeByCourse(records: AttendanceRecord[]): CourseAttendanceSummary[] {
  const groups = new Map<string, AttendanceRecord[]>();
  for (const record of records) {
    const group = groups.get(record.courseId);
    if (group) group.push(record);
    else groups.set(record.courseId, [record]);
  }

  return [...groups.entries()]
    .map(([courseId, courseRecords]) =>
      calculateCourseAttendanceSummary(
        courseId,
        courseRecords[0]?.courseName ?? 'Course unavailable',
        courseRecords
      )
    )
    .sort((first, second) => first.courseName.localeCompare(second.courseName));
}

