import type { SQLiteBindValue } from 'expo-sqlite';

import { ValidationError } from '@/domain/errors';
import {
  normalizeIdentifier,
  normalizeIsoDateTime,
  normalizeOptionalText,
  normalizeRequiredText,
} from '@/domain/validation';
import {
  generateRecordId,
  type RepositoryDatabase,
  withRepositoryError,
} from '@/repositories/repository-utils';

export type AssignmentStatus = 'todo' | 'in_progress' | 'completed';
export type AssignmentPriority = 'low' | 'medium' | 'high';

export type Assignment = {
  id: string;
  courseId: string;
  title: string;
  description: string | null;
  dueAt: string;
  status: AssignmentStatus;
  priority: AssignmentPriority;
  createdAt: string;
  updatedAt: string;
};

export type CreateAssignmentInput = {
  courseId: string;
  title: string;
  description?: string | null;
  dueAt: string;
  status?: AssignmentStatus;
  priority?: AssignmentPriority;
};

export type UpdateAssignmentInput = Partial<CreateAssignmentInput>;

export type AssignmentFilters = {
  courseId?: string;
  status?: AssignmentStatus;
  priority?: AssignmentPriority;
  dueAfter?: string;
  dueBefore?: string;
};

type AssignmentRow = {
  id: string;
  courseId: string;
  title: string;
  description: string | null;
  dueAt: string;
  status: AssignmentStatus;
  priority: AssignmentPriority;
  createdAt: string;
  updatedAt: string;
};

const ASSIGNMENT_COLUMNS = `
  id,
  course_id AS courseId,
  title,
  description,
  due_at AS dueAt,
  status,
  priority,
  created_at AS createdAt,
  updated_at AS updatedAt
`;
const VALID_STATUSES: readonly AssignmentStatus[] = ['todo', 'in_progress', 'completed'];
const VALID_PRIORITIES: readonly AssignmentPriority[] = ['low', 'medium', 'high'];

export class AssignmentRepository {
  constructor(private readonly database: RepositoryDatabase) {}

  async create(input: CreateAssignmentInput): Promise<Assignment> {
    const courseId = normalizeIdentifier(input.courseId, 'Course ID');
    const title = normalizeRequiredText(input.title, 'Assignment title');
    const description = normalizeOptionalText(input.description, 'Assignment description');
    const dueAt = normalizeIsoDateTime(input.dueAt, 'Assignment deadline');
    const status = input.status === undefined ? 'todo' : validateStatus(input.status);
    const priority = input.priority === undefined ? 'medium' : validatePriority(input.priority);

    return withRepositoryError('create assignment', async () => {
      const id = await generateRecordId(this.database);
      const now = new Date().toISOString();
      const result = await this.database.runAsync(
        `INSERT INTO assignments
          (id, course_id, title, description, due_at, status, priority, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        courseId,
        title,
        description,
        dueAt,
        status,
        priority,
        now,
        now
      );
      if (result.changes !== 1) {
        throw new Error('SQLite did not insert the assignment.');
      }

      return {
        id,
        courseId,
        title,
        description,
        dueAt,
        status,
        priority,
        createdAt: now,
        updatedAt: now,
      };
    });
  }

  async getAll(filters: AssignmentFilters = {}): Promise<Assignment[]> {
    const conditions: string[] = [];
    const values: SQLiteBindValue[] = [];
    let dueAfter: string | undefined;
    let dueBefore: string | undefined;

    if (filters.courseId !== undefined) {
      conditions.push('course_id = ?');
      values.push(normalizeIdentifier(filters.courseId, 'Course ID'));
    }
    if (filters.status !== undefined) {
      conditions.push('status = ?');
      values.push(validateStatus(filters.status));
    }
    if (filters.priority !== undefined) {
      conditions.push('priority = ?');
      values.push(validatePriority(filters.priority));
    }
    if (filters.dueAfter !== undefined) {
      dueAfter = normalizeIsoDateTime(filters.dueAfter, 'Deadline lower bound');
      conditions.push('due_at >= ?');
      values.push(dueAfter);
    }
    if (filters.dueBefore !== undefined) {
      dueBefore = normalizeIsoDateTime(filters.dueBefore, 'Deadline upper bound');
      conditions.push('due_at <= ?');
      values.push(dueBefore);
    }
    if (dueAfter !== undefined && dueBefore !== undefined && dueAfter > dueBefore) {
      throw new ValidationError('The deadline lower bound must not be after the upper bound.');
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    return withRepositoryError('retrieve assignments', async () => {
      const rows = await this.database.getAllAsync<AssignmentRow>(
        `SELECT ${ASSIGNMENT_COLUMNS}
         FROM assignments
         ${whereClause}
         ORDER BY due_at ASC, id ASC`,
        ...values
      );
      return rows.map(mapAssignment);
    });
  }

  async getById(id: string): Promise<Assignment | null> {
    const assignmentId = normalizeIdentifier(id, 'Assignment ID');
    return withRepositoryError('retrieve assignment', async () => {
      const row = await this.database.getFirstAsync<AssignmentRow>(
        `SELECT ${ASSIGNMENT_COLUMNS} FROM assignments WHERE id = ?`,
        assignmentId
      );
      return row ? mapAssignment(row) : null;
    });
  }

  async update(id: string, patch: UpdateAssignmentInput): Promise<Assignment | null> {
    const assignmentId = normalizeIdentifier(id, 'Assignment ID');
    const updates: [string, SQLiteBindValue][] = [];

    if (patch.courseId !== undefined) {
      updates.push(['course_id', normalizeIdentifier(patch.courseId, 'Course ID')]);
    }
    if (patch.title !== undefined) {
      updates.push(['title', normalizeRequiredText(patch.title, 'Assignment title')]);
    }
    if (patch.description !== undefined) {
      updates.push([
        'description',
        normalizeOptionalText(patch.description, 'Assignment description'),
      ]);
    }
    if (patch.dueAt !== undefined) {
      updates.push(['due_at', normalizeIsoDateTime(patch.dueAt, 'Assignment deadline')]);
    }
    if (patch.status !== undefined) {
      updates.push(['status', validateStatus(patch.status)]);
    }
    if (patch.priority !== undefined) {
      updates.push(['priority', validatePriority(patch.priority)]);
    }
    if (updates.length === 0) {
      throw new ValidationError('At least one assignment field must be provided.');
    }

    return withRepositoryError('update assignment', async () => {
      const updatedAt = new Date().toISOString();
      const assignments = updates.map(([column]) => `${column} = ?`);
      const values = updates.map(([, value]) => value);
      assignments.push('updated_at = ?');
      values.push(updatedAt);

      const result = await this.database.runAsync(
        `UPDATE assignments SET ${assignments.join(', ')} WHERE id = ?`,
        ...values,
        assignmentId
      );
      if (result.changes === 0) return null;
      return this.getById(assignmentId);
    });
  }

  async delete(id: string): Promise<boolean> {
    const assignmentId = normalizeIdentifier(id, 'Assignment ID');
    return withRepositoryError('delete assignment', async () => {
      const result = await this.database.runAsync(
        'DELETE FROM assignments WHERE id = ?',
        assignmentId
      );
      return result.changes > 0;
    });
  }

  async markCompleted(id: string): Promise<Assignment | null> {
    return this.update(id, { status: 'completed' });
  }
}

function validateStatus(value: AssignmentStatus): AssignmentStatus {
  if (!VALID_STATUSES.includes(value)) {
    throw new ValidationError('Assignment status is invalid.');
  }
  return value;
}

function validatePriority(value: AssignmentPriority): AssignmentPriority {
  if (!VALID_PRIORITIES.includes(value)) {
    throw new ValidationError('Assignment priority is invalid.');
  }
  return value;
}

function mapAssignment(row: AssignmentRow): Assignment {
  return {
    id: row.id,
    courseId: row.courseId,
    title: row.title,
    description: row.description,
    dueAt: row.dueAt,
    status: row.status,
    priority: row.priority,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
