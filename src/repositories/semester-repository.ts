import type { SQLiteBindValue } from 'expo-sqlite';

import { ConflictError, ValidationError } from '@/domain/errors';
import {
  normalizeIdentifier,
  normalizeIsoDate,
  normalizeRequiredText,
} from '@/domain/validation';
import {
  generateRecordId,
  type TransactionalRepositoryDatabase,
  withRepositoryError,
} from '@/repositories/repository-utils';

export type Semester = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  createdAt: string;
  updatedAt: string;
};

export type CreateSemesterInput = {
  name: string;
  startDate: string;
  endDate: string;
  isCurrent?: boolean;
};

export type UpdateSemesterInput = Partial<Pick<CreateSemesterInput, 'name' | 'startDate' | 'endDate'>>;

type SemesterRow = Omit<Semester, 'isCurrent'> & { isCurrent: number };

const SEMESTER_COLUMNS = `
  id,
  name,
  start_date AS startDate,
  end_date AS endDate,
  is_current AS isCurrent,
  created_at AS createdAt,
  updated_at AS updatedAt
`;

export class SemesterRepository {
  constructor(private readonly database: TransactionalRepositoryDatabase) {}

  async create(input: CreateSemesterInput): Promise<Semester> {
    const name = normalizeRequiredText(input.name, 'Semester name');
    const startDate = normalizeIsoDate(input.startDate, 'Semester start date');
    const endDate = normalizeIsoDate(input.endDate, 'Semester end date');
    validateDateRange(startDate, endDate);
    const isCurrent = input.isCurrent ?? false;
    if (typeof isCurrent !== 'boolean') {
      throw new ValidationError('Current-semester flag must be a boolean.');
    }

    return withRepositoryError('create semester', async () => {
      let created: Semester | null = null;
      await this.database.withTransactionAsync(async () => {
        await this.assertNoOverlap(startDate, endDate);
        const id = await generateRecordId(this.database);
        const now = new Date().toISOString();
        if (isCurrent) {
          await this.database.runAsync(
            'UPDATE semesters SET is_current = 0, updated_at = ? WHERE is_current = 1',
            now
          );
        }
        const result = await this.database.runAsync(
          `INSERT INTO semesters
            (id, name, start_date, end_date, is_current, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          id,
          name,
          startDate,
          endDate,
          isCurrent ? 1 : 0,
          now,
          now
        );
        if (result.changes !== 1) {
          throw new Error('SQLite did not insert the semester.');
        }
        created = { id, name, startDate, endDate, isCurrent, createdAt: now, updatedAt: now };
      });

      if (!created) throw new Error('The semester transaction completed without a result.');
      return created;
    });
  }

  async getAll(): Promise<Semester[]> {
    return withRepositoryError('retrieve semesters', async () => {
      const rows = await this.database.getAllAsync<SemesterRow>(
        `SELECT ${SEMESTER_COLUMNS}
         FROM semesters
         ORDER BY start_date ASC, id ASC`
      );
      return rows.map(mapSemester);
    });
  }

  async getById(id: string): Promise<Semester | null> {
    const semesterId = normalizeIdentifier(id, 'Semester ID');
    return withRepositoryError('retrieve semester', async () => {
      const row = await this.database.getFirstAsync<SemesterRow>(
        `SELECT ${SEMESTER_COLUMNS} FROM semesters WHERE id = ?`,
        semesterId
      );
      return row ? mapSemester(row) : null;
    });
  }

  async getCurrent(): Promise<Semester | null> {
    return withRepositoryError('retrieve current semester', async () => {
      const row = await this.database.getFirstAsync<SemesterRow>(
        `SELECT ${SEMESTER_COLUMNS} FROM semesters WHERE is_current = 1`
      );
      return row ? mapSemester(row) : null;
    });
  }

  async update(id: string, patch: UpdateSemesterInput): Promise<Semester | null> {
    const semesterId = normalizeIdentifier(id, 'Semester ID');
    const updates: [string, SQLiteBindValue][] = [];
    if (patch.name !== undefined) {
      updates.push(['name', normalizeRequiredText(patch.name, 'Semester name')]);
    }
    if (patch.startDate !== undefined) {
      updates.push(['start_date', normalizeIsoDate(patch.startDate, 'Semester start date')]);
    }
    if (patch.endDate !== undefined) {
      updates.push(['end_date', normalizeIsoDate(patch.endDate, 'Semester end date')]);
    }
    if (updates.length === 0) {
      throw new ValidationError('At least one semester field must be provided.');
    }

    return withRepositoryError('update semester', async () => {
      let updated: Semester | null = null;
      await this.database.withTransactionAsync(async () => {
        const current = await this.getById(semesterId);
        if (!current) return;

        const startDate =
          patch.startDate === undefined ? current.startDate : normalizeIsoDate(patch.startDate, 'Semester start date');
        const endDate =
          patch.endDate === undefined ? current.endDate : normalizeIsoDate(patch.endDate, 'Semester end date');
        validateDateRange(startDate, endDate);
        if (patch.startDate !== undefined || patch.endDate !== undefined) {
          await this.assertNoOverlap(startDate, endDate, semesterId);
        }

        const updatedAt = new Date().toISOString();
        const assignments = updates.map(([column]) => `${column} = ?`);
        const values = updates.map(([, value]) => value);
        assignments.push('updated_at = ?');
        values.push(updatedAt);
        const result = await this.database.runAsync(
          `UPDATE semesters SET ${assignments.join(', ')} WHERE id = ?`,
          ...values,
          semesterId
        );
        if (result.changes === 1) {
          updated = { ...current, name: patch.name?.trim() ?? current.name, startDate, endDate, updatedAt };
        }
      });
      return updated;
    });
  }

  async setActiveSemester(id: string): Promise<Semester | null> {
    const semesterId = normalizeIdentifier(id, 'Semester ID');
    return withRepositoryError('set active semester', async () => {
      let updated: Semester | null = null;
      await this.database.withTransactionAsync(async () => {
        const existing = await this.getById(semesterId);
        if (!existing) return;

        const updatedAt = new Date().toISOString();
        await this.database.runAsync(
          `UPDATE semesters
           SET is_current = 0, updated_at = ?
           WHERE is_current = 1 AND id <> ?`,
          updatedAt,
          semesterId
        );
        const result = await this.database.runAsync(
          'UPDATE semesters SET is_current = 1, updated_at = ? WHERE id = ?',
          updatedAt,
          semesterId
        );
        if (result.changes === 1) {
          updated = { ...existing, isCurrent: true, updatedAt };
        }
      });
      return updated;
    });
  }

  private async assertNoOverlap(
    startDate: string,
    endDate: string,
    excludeId?: string
  ): Promise<void> {
    const query =
      excludeId === undefined
        ? `SELECT id FROM semesters WHERE start_date <= ? AND end_date >= ? LIMIT 1`
        : `SELECT id FROM semesters
           WHERE start_date <= ? AND end_date >= ? AND id <> ?
           LIMIT 1`;
    const values: SQLiteBindValue[] = [endDate, startDate];
    if (excludeId !== undefined) values.push(excludeId);

    const conflict = await this.database.getFirstAsync<{ id: string }>(query, ...values);
    if (conflict) {
      throw new ConflictError('The semester dates overlap an existing semester.');
    }
  }
}

function validateDateRange(startDate: string, endDate: string): void {
  if (startDate > endDate) {
    throw new ValidationError('Semester end date must not be before its start date.');
  }
}

function mapSemester(row: SemesterRow): Semester {
  return {
    id: row.id,
    name: row.name,
    startDate: row.startDate,
    endDate: row.endDate,
    isCurrent: row.isCurrent === 1,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
