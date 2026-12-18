import type { SQLiteBindValue } from 'expo-sqlite';

import { ConflictError, ValidationError } from '@/domain/errors';
import { calculateDaysUntil } from '@/domain/dates';
import { getLocalDateString, getScheduleWeekStart } from '@/domain/schedule';
import {
  normalizeIdentifier,
  normalizeIsoDateTime,
  normalizeOptionalText,
  normalizeRequiredText,
} from '@/domain/validation';
import {
  generateRecordId,
  type TransactionalRepositoryDatabase,
  withRepositoryError,
} from '@/repositories/repository-utils';
import { ClassScheduleRepository } from '@/repositories/class-schedule-repository';

export type Exam = {
  id: string;
  courseId: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  location: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateExamInput = {
  courseId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  location?: string | null;
  notes?: string | null;
};

export type UpdateExamInput = Partial<CreateExamInput>;

type ExamRow = Exam;

const EXAM_COLUMNS = `
  exams.id AS id,
  exams.course_id AS courseId,
  exams.title AS title,
  exams.starts_at AS startsAt,
  exams.ends_at AS endsAt,
  exams.location AS location,
  exams.notes AS notes,
  exams.created_at AS createdAt,
  exams.updated_at AS updatedAt
`;

export class ExamRepository {
  constructor(private readonly database: TransactionalRepositoryDatabase) {}

  async create(input: CreateExamInput): Promise<Exam> {
    const courseId = normalizeIdentifier(input.courseId, 'Course ID');
    const title = normalizeRequiredText(input.title, 'Exam title');
    const startsAt = normalizeIsoDateTime(input.startsAt, 'Exam start time');
    const endsAt = normalizeIsoDateTime(input.endsAt, 'Exam end time');
    validateExamInterval(startsAt, endsAt);
    const location = normalizeOptionalText(input.location, 'Exam location');
    const notes = normalizeOptionalText(input.notes, 'Exam notes');

    return withRepositoryError('create exam', async () => {
      let created: Exam | null = null;
      await this.database.withTransactionAsync(async () => {
        const exam = { courseId, title, startsAt, endsAt };
        await this.assertNoConflicts(exam);
        const id = await generateRecordId(this.database);
        const now = new Date().toISOString();
        const result = await this.database.runAsync(
          `INSERT INTO exams
            (id, course_id, title, starts_at, ends_at, location, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id,
          courseId,
          title,
          startsAt,
          endsAt,
          location,
          notes,
          now,
          now
        );
        if (result.changes !== 1) throw new Error('SQLite did not insert the exam.');
        created = { id, ...exam, location, notes, createdAt: now, updatedAt: now };
      });
      if (!created) throw new Error('The exam transaction completed without a result.');
      return created;
    });
  }

  async getById(id: string): Promise<Exam | null> {
    const examId = normalizeIdentifier(id, 'Exam ID');
    return withRepositoryError('retrieve exam', async () => {
      const row = await this.database.getFirstAsync<ExamRow>(
        `SELECT ${EXAM_COLUMNS} FROM exams WHERE exams.id = ?`,
        examId
      );
      return row ? mapExam(row) : null;
    });
  }

  async getUpcoming(
    from: string = new Date().toISOString(),
    through?: string
  ): Promise<Exam[]> {
    const start = normalizeIsoDateTime(from, 'Upcoming-exam start date');
    const end = through === undefined ? undefined : normalizeIsoDateTime(through, 'Upcoming-exam end date');
    if (end !== undefined && start > end) {
      throw new ValidationError('Upcoming-exam start date must not be after its end date.');
    }
    return this.getByDateRange(start, end);
  }

  async getPast(before: string = new Date().toISOString()): Promise<Exam[]> {
    const end = normalizeIsoDateTime(before, 'Past-exam end date');
    return this.queryExams('WHERE exams.starts_at < ?', [end], 'retrieve past exams');
  }

  async getByDateRange(from: string, through?: string): Promise<Exam[]> {
    const start = normalizeIsoDateTime(from, 'Exam date lower bound');
    const end = through === undefined ? undefined : normalizeIsoDateTime(through, 'Exam date upper bound');
    if (end !== undefined && start > end) {
      throw new ValidationError('Exam date lower bound must not be after the upper bound.');
    }
    const conditions = ['exams.starts_at >= ?'];
    const values: SQLiteBindValue[] = [start];
    if (end !== undefined) {
      conditions.push('exams.starts_at <= ?');
      values.push(end);
    }
    return this.queryExams(
      `WHERE ${conditions.join(' AND ')}`,
      values,
      'retrieve exams by date'
    );
  }

  async getByCourse(courseId: string): Promise<Exam[]> {
    const id = normalizeIdentifier(courseId, 'Course ID');
    return this.queryExams('WHERE exams.course_id = ?', [id], 'retrieve exams for course');
  }

  async getBySemester(semesterId: string): Promise<Exam[]> {
    const id = normalizeIdentifier(semesterId, 'Semester ID');
    return this.queryExams(
      'JOIN courses ON courses.id = exams.course_id WHERE courses.semester_id = ?',
      [id],
      'retrieve exams for semester'
    );
  }

  async update(id: string, patch: UpdateExamInput): Promise<Exam | null> {
    const examId = normalizeIdentifier(id, 'Exam ID');
    const updates: [string, SQLiteBindValue][] = [];
    const normalized: Partial<Omit<Exam, 'id' | 'createdAt' | 'updatedAt'>> = {};
    if (patch.courseId !== undefined) {
      normalized.courseId = normalizeIdentifier(patch.courseId, 'Course ID');
      updates.push(['course_id', normalized.courseId]);
    }
    if (patch.title !== undefined) {
      normalized.title = normalizeRequiredText(patch.title, 'Exam title');
      updates.push(['title', normalized.title]);
    }
    if (patch.startsAt !== undefined) {
      normalized.startsAt = normalizeIsoDateTime(patch.startsAt, 'Exam start time');
      updates.push(['starts_at', normalized.startsAt]);
    }
    if (patch.endsAt !== undefined) {
      normalized.endsAt = normalizeIsoDateTime(patch.endsAt, 'Exam end time');
      updates.push(['ends_at', normalized.endsAt]);
    }
    if (patch.location !== undefined) {
      normalized.location = normalizeOptionalText(patch.location, 'Exam location');
      updates.push(['location', normalized.location]);
    }
    if (patch.notes !== undefined) {
      normalized.notes = normalizeOptionalText(patch.notes, 'Exam notes');
      updates.push(['notes', normalized.notes]);
    }
    if (updates.length === 0) {
      throw new ValidationError('At least one exam field must be provided.');
    }

    return withRepositoryError('update exam', async () => {
      let updated: Exam | null = null;
      await this.database.withTransactionAsync(async () => {
        const current = await this.getById(examId);
        if (!current) return;
        const next = { ...current, ...normalized };
        if (next.endsAt !== null) validateExamInterval(next.startsAt, next.endsAt);
        await this.assertNoConflicts(next, examId);

        const updatedAt = new Date().toISOString();
        const assignments = updates.map(([column]) => `${column} = ?`);
        const values = updates.map(([, value]) => value);
        assignments.push('updated_at = ?');
        values.push(updatedAt);
        const result = await this.database.runAsync(
          `UPDATE exams SET ${assignments.join(', ')} WHERE id = ?`,
          ...values,
          examId
        );
        if (result.changes === 1) updated = { ...next, updatedAt };
      });
      return updated;
    });
  }

  async delete(id: string): Promise<boolean> {
    const examId = normalizeIdentifier(id, 'Exam ID');
    return withRepositoryError('delete exam', async () => {
      const result = await this.database.runAsync('DELETE FROM exams WHERE id = ?', examId);
      return result.changes > 0;
    });
  }

  async getDaysUntilExam(id: string, from: Date = new Date()): Promise<number | null> {
    const exam = await this.getById(id);
    return exam ? calculateDaysUntil(exam.startsAt, from) : null;
  }

  private async queryExams(
    clause: string,
    values: SQLiteBindValue[],
    operation: string
  ): Promise<Exam[]> {
    return withRepositoryError(operation, async () => {
      const rows = await this.database.getAllAsync<ExamRow>(
        `SELECT ${EXAM_COLUMNS} FROM exams ${clause} ORDER BY exams.starts_at ASC, exams.id ASC`,
        ...values
      );
      return rows.map(mapExam);
    });
  }

  private async assertNoConflicts(
    exam: Pick<Exam, 'courseId' | 'title' | 'startsAt' | 'endsAt'>,
    excludeId?: string
  ): Promise<void> {
    const duplicateValues: SQLiteBindValue[] = [exam.courseId, exam.title, exam.startsAt];
    const excludeClause = excludeId === undefined ? '' : ' AND exams.id <> ?';
    if (excludeId !== undefined) duplicateValues.push(excludeId);

    const duplicate = await this.database.getFirstAsync<{ id: string }>(
      `SELECT exams.id
       FROM exams
       WHERE exams.course_id = ?
         AND lower(trim(exams.title)) = lower(?)
         AND exams.starts_at = ?${excludeClause}
       LIMIT 1`,
      ...duplicateValues
    );
    if (duplicate) {
      throw new ConflictError('An exam with this course, title, and start time already exists.');
    }

    if (exam.endsAt === null) return;

    const overlapValues: SQLiteBindValue[] = [exam.endsAt, exam.startsAt, exam.startsAt, exam.endsAt];
    const overlapExcludeClause = excludeId === undefined ? '' : ' AND exams.id <> ?';
    if (excludeId !== undefined) overlapValues.push(excludeId);
    const overlappingExam = await this.database.getFirstAsync<{ id: string }>(
      `SELECT exams.id
       FROM exams
       WHERE exams.starts_at < ?
         AND (
           exams.ends_at > ?
           OR (exams.ends_at IS NULL AND exams.starts_at >= ? AND exams.starts_at < ?)
         )${overlapExcludeClause}
       LIMIT 1`,
      ...overlapValues
    );
    if (overlappingExam) {
      throw new ConflictError('This exam overlaps another exam. Choose a different time.');
    }

    const start = new Date(exam.startsAt);
    const end = new Date(exam.endsAt);
    const weekday = start.getDay();
    const startTime = formatLocalTime(start);
    const endTime = formatLocalTime(end);
    const weekStart = getScheduleWeekStart(start);
    const sessions = await new ClassScheduleRepository(this.database).getWeeklySchedule(weekStart);
    const overlappingClass = sessions.some(
      (session) =>
        session.courseId !== exam.courseId &&
        session.dayOfWeek === weekday &&
        session.startsAt < endTime &&
        session.endsAt > startTime
    );
    if (overlappingClass) {
      throw new ConflictError('This exam overlaps a scheduled class. Choose a different time.');
    }
  }
}

function validateExamInterval(startsAt: string, endsAt: string): void {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  if (end <= start || getLocalDateString(start) !== getLocalDateString(end)) {
    throw new ValidationError('Exam end time must be later than its start time on the same date.');
  }
}

function formatLocalTime(value: Date): string {
  return `${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`;
}

function mapExam(row: ExamRow): Exam {
  return {
    id: row.id,
    courseId: row.courseId,
    title: row.title,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    location: row.location,
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
