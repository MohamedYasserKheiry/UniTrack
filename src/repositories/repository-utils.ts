import type { SQLiteDatabase } from 'expo-sqlite';

import { ConflictError, RepositoryError, ValidationError } from '@/domain/errors';

export type RepositoryDatabase = Pick<
  SQLiteDatabase,
  'getAllAsync' | 'getFirstAsync' | 'runAsync'
>;

export type TransactionalRepositoryDatabase = RepositoryDatabase &
  Pick<SQLiteDatabase, 'withTransactionAsync'>;

export async function generateRecordId(database: RepositoryDatabase): Promise<string> {
  const row = await database.getFirstAsync<{ id: string }>(
    'SELECT lower(hex(randomblob(16))) AS id'
  );
  if (!row?.id) {
    throw new Error('SQLite did not generate a record ID.');
  }
  return row.id;
}

export async function withRepositoryError<T>(
  operation: string,
  action: () => Promise<T>
): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (
      error instanceof ConflictError ||
      error instanceof RepositoryError ||
      error instanceof ValidationError
    ) {
      throw error;
    }
    throw new RepositoryError(`Unable to ${operation}.`, error);
  }
}
