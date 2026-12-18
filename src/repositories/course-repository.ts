import type { SQLiteBindValue } from 'expo-sqlite';

import { ValidationError } from '@/domain/errors';
import {
  normalizeIdentifier,
  normalizeOptionalText,
  normalizeRequiredText,
  validateNonNegativeNumber,
} from '@/domain/validation';
import {
  generateRecordId,
  type RepositoryDatabase,
  withRepositoryError,
} from '@/repositories/repository-utils';

export type Course = {
  id: string;
  semesterId: string | null;
  name: string;
  code: string | null;
  credits: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateCourseInput = {
  name: string;
  semesterId?: string | null;
  code?: string | null;
  credits: number;
};

export type UpdateCourseInput = Partial<CreateCourseInput>;

type CourseRow = {
  id: string;
  semesterId: string | null;
  name: string;
  code: string | null;
  credits: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

const COURSE_COLUMNS = `
  id,
  semester_id AS semesterId,
  name,
  code,
  credits,
  archived_at AS archivedAt,
  created_at AS createdAt,
  updated_at AS updatedAt
`;

export class CourseRepository {
  constructor(private readonly database: RepositoryDatabase) {}

  async create(input: CreateCourseInput): Promise<Course> {
    const name = normalizeRequiredText(input.name, 'Course name');
    const semesterId =
      input.semesterId == null
        ? null
        : normalizeIdentifier(input.semesterId, 'Semester ID');
    const code = normalizeOptionalText(input.code, 'Course code');
    const credits = validateNonNegativeNumber(input.credits, 'Course credits');

    return withRepositoryError('create course', async () => {
      const id = await generateRecordId(this.database);
      const now = new Date().toISOString();
      const result = await this.database.runAsync(
        `INSERT INTO courses
          (id, semester_id, name, code, credits, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        id,
        semesterId,
        name,
        code,
        credits,
        now,
        now
      );
      if (result.changes !== 1) {
        throw new Error('SQLite did not insert the course.');
      }

      return {
        id,
        semesterId,
        name,
        code,
        credits,
        archivedAt: null,
        createdAt: now,
        updatedAt: now,
      };
    });
  }

  async getAllActive(): Promise<Course[]> {
    return this.getAllByArchived(false);
  }

  async getAllArchived(): Promise<Course[]> {
    return this.getAllByArchived(true);
  }

  private async getAllByArchived(archived: boolean): Promise<Course[]> {
    return withRepositoryError(`retrieve ${archived ? 'archived' : 'active'} courses`, async () => {
      const rows = await this.database.getAllAsync<CourseRow>(
        `SELECT ${COURSE_COLUMNS}
         FROM courses
         WHERE archived_at IS ${archived ? 'NOT ' : ''}NULL
         ORDER BY name COLLATE NOCASE ASC, id ASC`
      );
      return rows.map(mapCourse);
    });
  }

  async getById(id: string): Promise<Course | null> {
    const courseId = normalizeIdentifier(id, 'Course ID');
    return withRepositoryError('retrieve course', async () => {
      const row = await this.database.getFirstAsync<CourseRow>(
        `SELECT ${COURSE_COLUMNS} FROM courses WHERE id = ?`,
        courseId
      );
      return row ? mapCourse(row) : null;
    });
  }

  async update(id: string, patch: UpdateCourseInput): Promise<Course | null> {
    const courseId = normalizeIdentifier(id, 'Course ID');
    const updates: [string, SQLiteBindValue][] = [];

    if (patch.name !== undefined) {
      updates.push(['name', normalizeRequiredText(patch.name, 'Course name')]);
    }
    if (patch.semesterId !== undefined) {
      updates.push([
        'semester_id',
        patch.semesterId === null
          ? null
          : normalizeIdentifier(patch.semesterId, 'Semester ID'),
      ]);
    }
    if (patch.code !== undefined) {
      updates.push(['code', normalizeOptionalText(patch.code, 'Course code')]);
    }
    if (patch.credits !== undefined) {
      updates.push(['credits', validateNonNegativeNumber(patch.credits, 'Course credits')]);
    }
    if (updates.length === 0) {
      throw new ValidationError('At least one course field must be provided.');
    }

    return withRepositoryError('update course', async () => {
      const updatedAt = new Date().toISOString();
      const assignments = updates.map(([column]) => `${column} = ?`);
      const values = updates.map(([, value]) => value);
      assignments.push('updated_at = ?');
      values.push(updatedAt);

      const result = await this.database.runAsync(
        `UPDATE courses SET ${assignments.join(', ')} WHERE id = ?`,
        ...values,
        courseId
      );
      if (result.changes === 0) return null;
      return this.getById(courseId);
    });
  }

  async archive(id: string): Promise<Course | null> {
    return this.setArchivedAt(id, new Date().toISOString());
  }

  async restore(id: string): Promise<Course | null> {
    return this.setArchivedAt(id, null);
  }

  private async setArchivedAt(id: string, archivedAt: string | null): Promise<Course | null> {
    const courseId = normalizeIdentifier(id, 'Course ID');
    return withRepositoryError(
      archivedAt === null ? 'restore course' : 'archive course',
      async () => {
        const updatedAt = new Date().toISOString();
        const result = await this.database.runAsync(
          'UPDATE courses SET archived_at = ?, updated_at = ? WHERE id = ?',
          archivedAt,
          updatedAt,
          courseId
        );
        if (result.changes === 0) return null;
        return this.getById(courseId);
      }
    );
  }
}

function mapCourse(row: CourseRow): Course {
  return {
    id: row.id,
    semesterId: row.semesterId,
    name: row.name,
    code: row.code,
    credits: row.credits,
    archivedAt: row.archivedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
