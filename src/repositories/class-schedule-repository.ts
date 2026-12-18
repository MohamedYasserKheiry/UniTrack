import type { SQLiteBindValue } from 'expo-sqlite';

import { ConflictError, ValidationError } from '@/domain/errors';
import {
  normalizeIdentifier,
  normalizeIsoDate,
  normalizeOptionalText,
  normalizeRequiredText,
  normalizeTime,
  validateWeekday,
} from '@/domain/validation';
import {
  generateRecordId,
  type TransactionalRepositoryDatabase,
  withRepositoryError,
} from '@/repositories/repository-utils';

export type ClassSession = {
  id: string;
  courseId: string;
  title: string;
  dayOfWeek: number;
  startsAt: string;
  endsAt: string;
  location: string | null;
  startDate: string | null;
  endDate: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateClassSessionInput = {
  courseId: string;
  title: string;
  dayOfWeek: number;
  startsAt: string;
  endsAt: string;
  location?: string | null;
  startDate?: string | null;
  endDate?: string | null;
};

export type UpdateClassSessionInput = Partial<CreateClassSessionInput>;

type ClassSessionRow = ClassSession;
type ScheduleConflictRow = Pick<ClassSession, 'id' | 'startDate' | 'endDate'>;
type NormalizedSessionInput = Omit<CreateClassSessionInput, 'location' | 'startDate' | 'endDate'> & {
  location: string | null;
  startDate: string | null;
  endDate: string | null;
};

const SESSION_COLUMNS = `
  classes.id AS id,
  classes.course_id AS courseId,
  classes.title AS title,
  classes.day_of_week AS dayOfWeek,
  classes.starts_at AS startsAt,
  classes.ends_at AS endsAt,
  classes.location AS location,
  classes.start_date AS startDate,
  classes.end_date AS endDate,
  classes.created_at AS createdAt,
  classes.updated_at AS updatedAt
`;

export class ClassScheduleRepository {
  constructor(private readonly database: TransactionalRepositoryDatabase) {}

  async create(input: CreateClassSessionInput): Promise<ClassSession> {
    const session = normalizeSessionInput(input);

    return withRepositoryError('create class session', async () => {
      let created: ClassSession | null = null;
      await this.database.withTransactionAsync(async () => {
        await this.assertNoOverlap(session);
        const id = await generateRecordId(this.database);
        const now = new Date().toISOString();
        const result = await this.database.runAsync(
          `INSERT INTO classes
            (id, course_id, title, day_of_week, starts_at, ends_at, location,
             start_date, end_date, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id,
          session.courseId,
          session.title,
          session.dayOfWeek,
          session.startsAt,
          session.endsAt,
          session.location,
          session.startDate,
          session.endDate,
          now,
          now
        );
        if (result.changes !== 1) {
          throw new Error('SQLite did not insert the class session.');
        }
        created = { id, ...session, createdAt: now, updatedAt: now };
      });

      if (!created) throw new Error('The class session transaction completed without a result.');
      return created;
    });
  }

  async getWeeklySchedule(weekStart: string): Promise<ClassSession[]> {
    const startDate = normalizeIsoDate(weekStart, 'Week start');
    const endDate = addDays(startDate, 6);

    return withRepositoryError('retrieve weekly class schedule', async () => {
      const rows = await this.database.getAllAsync<ClassSessionRow>(
        `SELECT ${SESSION_COLUMNS}
         FROM classes
        JOIN courses ON courses.id = classes.course_id
         WHERE (start_date IS NULL OR start_date <= ?)
           AND (end_date IS NULL OR end_date >= ?)
          AND courses.archived_at IS NULL
         ORDER BY day_of_week ASC, starts_at ASC`,
        endDate,
        startDate
      );

      return rows
        .filter((session) => occursDuringWeek(session, startDate))
        .map(mapSession);
    });
  }

  async getByCourse(courseId: string): Promise<ClassSession[]> {
    const id = normalizeIdentifier(courseId, 'Course ID');
    return withRepositoryError('retrieve class sessions for course', async () => {
      const rows = await this.database.getAllAsync<ClassSessionRow>(
        `SELECT ${SESSION_COLUMNS}
         FROM classes
         WHERE course_id = ?
         ORDER BY day_of_week ASC, starts_at ASC`,
        id
      );
      return rows.map(mapSession);
    });
  }

  async getById(id: string): Promise<ClassSession | null> {
    const sessionId = normalizeIdentifier(id, 'Class session ID');
    return withRepositoryError('retrieve class session', async () => {
      const row = await this.database.getFirstAsync<ClassSessionRow>(
        `SELECT ${SESSION_COLUMNS} FROM classes WHERE id = ?`,
        sessionId
      );
      return row ? mapSession(row) : null;
    });
  }

  async update(id: string, patch: UpdateClassSessionInput): Promise<ClassSession | null> {
    const sessionId = normalizeIdentifier(id, 'Class session ID');
    const normalized = normalizeSessionPatch(patch);
    if (normalized.updates.length === 0) {
      throw new ValidationError('At least one class session field must be provided.');
    }

    return withRepositoryError('update class session', async () => {
      let updated: ClassSession | null = null;
      await this.database.withTransactionAsync(async () => {
        const current = await this.getById(sessionId);
        if (!current) return;

        const next = { ...current, ...normalized.patch };
        validateTimeRange(next.startsAt, next.endsAt);
        validateDateRange(next.startDate, next.endDate);
        await this.assertNoOverlap(next, sessionId);

        const updatedAt = new Date().toISOString();
        const assignments = normalized.updates.map(([column]) => `${column} = ?`);
        const values = normalized.updates.map(([, value]) => value);
        assignments.push('updated_at = ?');
        values.push(updatedAt);

        const result = await this.database.runAsync(
          `UPDATE classes SET ${assignments.join(', ')} WHERE id = ?`,
          ...values,
          sessionId
        );
        if (result.changes === 1) {
          updated = { ...next, updatedAt };
        }
      });
      return updated;
    });
  }

  async delete(id: string): Promise<boolean> {
    const sessionId = normalizeIdentifier(id, 'Class session ID');
    return withRepositoryError('delete class session', async () => {
      const result = await this.database.runAsync('DELETE FROM classes WHERE id = ?', sessionId);
      return result.changes > 0;
    });
  }

  private async assertNoOverlap(
    session: Pick<
      ClassSession,
      'dayOfWeek' | 'startsAt' | 'endsAt' | 'startDate' | 'endDate'
    >,
    excludeId?: string
  ): Promise<void> {
    const values: SQLiteBindValue[] = [session.dayOfWeek, session.endsAt, session.startsAt];
    const excludeClause = excludeId === undefined ? '' : ' AND classes.id <> ?';
    if (excludeId !== undefined) values.push(excludeId);

    const candidates = await this.database.getAllAsync<ScheduleConflictRow>(
      `SELECT classes.id,
              classes.start_date AS startDate,
              classes.end_date AS endDate
       FROM classes
       JOIN courses ON courses.id = classes.course_id
       WHERE courses.archived_at IS NULL
         AND classes.day_of_week = ?
         AND classes.starts_at < ?
         AND classes.ends_at > ?${excludeClause}`,
      ...values
    );

    const overlaps = candidates.some((candidate) =>
      dateRangesOverlap(session.startDate, session.endDate, candidate.startDate, candidate.endDate)
    );
    if (overlaps) {
      throw new ConflictError('This class session overlaps an existing session.');
    }
  }
}

function normalizeSessionInput(input: CreateClassSessionInput): NormalizedSessionInput {
  const session: NormalizedSessionInput = {
    courseId: normalizeIdentifier(input.courseId, 'Course ID'),
    title: normalizeRequiredText(input.title, 'Class title'),
    dayOfWeek: validateWeekday(input.dayOfWeek),
    startsAt: normalizeTime(input.startsAt, 'Class start time'),
    endsAt: normalizeTime(input.endsAt, 'Class end time'),
    location: normalizeOptionalText(input.location, 'Class location'),
    startDate: input.startDate == null ? null : normalizeIsoDate(input.startDate, 'Class start date'),
    endDate: input.endDate == null ? null : normalizeIsoDate(input.endDate, 'Class end date'),
  };
  validateTimeRange(session.startsAt, session.endsAt);
  validateDateRange(session.startDate, session.endDate);
  return session;
}

function normalizeSessionPatch(patch: UpdateClassSessionInput): {
  updates: [string, SQLiteBindValue][];
  patch: Partial<Omit<ClassSession, 'id' | 'createdAt' | 'updatedAt'>>;
} {
  const updates: [string, SQLiteBindValue][] = [];
  const normalized: Partial<Omit<ClassSession, 'id' | 'createdAt' | 'updatedAt'>> = {};
  if (patch.courseId !== undefined) {
    normalized.courseId = normalizeIdentifier(patch.courseId, 'Course ID');
    updates.push(['course_id', normalized.courseId]);
  }
  if (patch.title !== undefined) {
    normalized.title = normalizeRequiredText(patch.title, 'Class title');
    updates.push(['title', normalized.title]);
  }
  if (patch.dayOfWeek !== undefined) {
    normalized.dayOfWeek = validateWeekday(patch.dayOfWeek);
    updates.push(['day_of_week', normalized.dayOfWeek]);
  }
  if (patch.startsAt !== undefined) {
    normalized.startsAt = normalizeTime(patch.startsAt, 'Class start time');
    updates.push(['starts_at', normalized.startsAt]);
  }
  if (patch.endsAt !== undefined) {
    normalized.endsAt = normalizeTime(patch.endsAt, 'Class end time');
    updates.push(['ends_at', normalized.endsAt]);
  }
  if (patch.location !== undefined) {
    normalized.location = normalizeOptionalText(patch.location, 'Class location');
    updates.push(['location', normalized.location]);
  }
  if (patch.startDate !== undefined) {
    normalized.startDate =
      patch.startDate === null ? null : normalizeIsoDate(patch.startDate, 'Class start date');
    updates.push(['start_date', normalized.startDate]);
  }
  if (patch.endDate !== undefined) {
    normalized.endDate =
      patch.endDate === null ? null : normalizeIsoDate(patch.endDate, 'Class end date');
    updates.push(['end_date', normalized.endDate]);
  }
  return { updates, patch: normalized };
}

function validateTimeRange(startsAt: string, endsAt: string): void {
  if (startsAt >= endsAt) {
    throw new ValidationError('Class end time must be after its start time.');
  }
}

function validateDateRange(startDate: string | null, endDate: string | null): void {
  if (startDate !== null && endDate !== null && startDate > endDate) {
    throw new ValidationError('Class end date must not be before its start date.');
  }
}

function dateRangesOverlap(
  firstStart: string | null,
  firstEnd: string | null,
  secondStart: string | null,
  secondEnd: string | null
): boolean {
  return (
    (firstEnd === null || secondStart === null || firstEnd >= secondStart) &&
    (secondEnd === null || firstStart === null || secondEnd >= firstStart)
  );
}

function occursDuringWeek(session: ClassSession, weekStart: string): boolean {
  const start = new Date(`${weekStart}T00:00:00.000Z`);
  const dayOffset = (session.dayOfWeek - start.getUTCDay() + 7) % 7;
  start.setUTCDate(start.getUTCDate() + dayOffset);
  const occurrence = start.toISOString().slice(0, 10);
  return (
    (session.startDate === null || session.startDate <= occurrence) &&
    (session.endDate === null || session.endDate >= occurrence)
  );
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function mapSession(row: ClassSessionRow): ClassSession {
  return {
    id: row.id,
    courseId: row.courseId,
    title: row.title,
    dayOfWeek: row.dayOfWeek,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    location: row.location,
    startDate: row.startDate,
    endDate: row.endDate,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
