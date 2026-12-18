import * as SQLite from 'expo-sqlite';

import { migrateDatabase } from '@/database/migrations';

export const DATABASE_NAME = 'unitrack.db';

let databasePromise: Promise<SQLite.SQLiteDatabase> | undefined;

async function openAndMigrateDatabase(): Promise<SQLite.SQLiteDatabase> {
  const database = await SQLite.openDatabaseAsync(DATABASE_NAME);

  try {
    await database.execAsync("PRAGMA journal_mode = 'wal'");
    await database.execAsync('PRAGMA foreign_keys = ON');

    const foreignKeys = await database.getFirstAsync<{ foreign_keys: number }>(
      'PRAGMA foreign_keys'
    );
    if (foreignKeys?.foreign_keys !== 1) {
      throw new Error('SQLite foreign-key enforcement could not be enabled.');
    }

    await migrateDatabase(database);
    return database;
  } catch (error) {
    await database.closeAsync().catch((closeError: unknown) => {
      console.error('Failed to close SQLite after database initialization failed.', closeError);
    });
    throw error;
  }
}

export function initializeDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!databasePromise) {
    databasePromise = openAndMigrateDatabase().catch((error: unknown) => {
      databasePromise = undefined;
      throw error;
    });
  }
  return databasePromise;
}
