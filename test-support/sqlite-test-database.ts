import type { SQLiteRunResult, SQLiteVariadicBindParams } from 'expo-sqlite';

import { migrateDatabase, type MigrationDatabase } from '@/database/migrations';
import type {
  RepositoryDatabase,
  TransactionalRepositoryDatabase,
} from '@/repositories/repository-utils';

type NodeSqlValue = string | number | bigint | null | Uint8Array;

type NodeStatement = {
  get(...params: NodeSqlValue[]): Record<string, unknown> | undefined;
  all(...params: NodeSqlValue[]): Record<string, unknown>[];
  run(...params: NodeSqlValue[]): {
    changes: number | bigint;
    lastInsertRowid: number | bigint;
  };
};

type NodeDatabase = {
  exec(source: string): void;
  prepare(source: string): NodeStatement;
  close(): void;
};

const { DatabaseSync } = require('node:sqlite') as {
  DatabaseSync: new (
    path: string,
    options: { enableForeignKeyConstraints: boolean }
  ) => NodeDatabase;
};
const { mkdtempSync, rmSync, rmdirSync } = require('node:fs') as {
  mkdtempSync(prefix: string): string;
  rmSync(path: string, options: { force: boolean }): void;
  rmdirSync(path: string): void;
};
const { tmpdir } = require('node:os') as { tmpdir(): string };
const { join } = require('node:path') as { join(...parts: string[]): string };

export class SQLiteTestDatabase {
  private readonly connection: NodeDatabase;

  constructor(path: string) {
    this.connection = new DatabaseSync(path, { enableForeignKeyConstraints: true });
  }

  async initializeSchema(): Promise<void> {
    await migrateDatabase(this as unknown as MigrationDatabase);
  }

  async execAsync(source: string): Promise<void> {
    this.connection.exec(source);
  }

  async runAsync(
    source: string,
    ...params: SQLiteVariadicBindParams
  ): Promise<SQLiteRunResult> {
    const result = this.connection.prepare(source).run(...toNodeValues(params));
    return {
      changes: Number(result.changes),
      lastInsertRowId: Number(result.lastInsertRowid),
    };
  }

  async getFirstAsync<T>(
    source: string,
    ...params: SQLiteVariadicBindParams
  ): Promise<T | null> {
    const row = this.connection.prepare(source).get(...toNodeValues(params));
    return row === undefined ? null : (row as T);
  }

  async getAllAsync<T>(source: string, ...params: SQLiteVariadicBindParams): Promise<T[]> {
    return this.connection.prepare(source).all(...toNodeValues(params)) as T[];
  }

  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    this.connection.exec('BEGIN IMMEDIATE');
    try {
      await task();
      this.connection.exec('COMMIT');
    } catch (error) {
      this.connection.exec('ROLLBACK');
      throw error;
    }
  }

  close(): void {
    this.connection.close();
  }
}

export function asRepositoryDatabase(database: SQLiteTestDatabase): RepositoryDatabase {
  return database as unknown as RepositoryDatabase;
}

export function asTransactionalRepositoryDatabase(
  database: SQLiteTestDatabase
): TransactionalRepositoryDatabase {
  return database as unknown as TransactionalRepositoryDatabase;
}

export function createTemporaryDatabaseFile() {
  const directory = mkdtempSync(join(tmpdir(), 'unitrack-repository-test-'));
  const path = join(directory, 'unitrack.db');

  return {
    path,
    cleanup() {
      rmSync(path, { force: true });
      rmSync(`${path}-wal`, { force: true });
      rmSync(`${path}-shm`, { force: true });
      rmdirSync(directory);
    },
  };
}

function toNodeValues(params: SQLiteVariadicBindParams) {
  return params.map((value) => {
    if (typeof value === 'boolean') return Number(value);
    if (
      value === null ||
      typeof value === 'string' ||
      typeof value === 'number' ||
      value instanceof Uint8Array
    ) {
      return value;
    }
    throw new TypeError('The test database received an unsupported SQLite bind value.');
  });
}
