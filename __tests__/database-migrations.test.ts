import {
  migrateDatabase,
  migrations,
  type MigrationDatabase,
} from '@/database/migrations';
import {
  createTemporaryDatabaseFile,
  SQLiteTestDatabase,
} from '../test-support/sqlite-test-database';

function createDatabase(initialVersion = 0, failOnMigration = false) {
  let version = initialVersion;
  const statements: string[] = [];

  const database = {
    execAsync: jest.fn(async (sql: string) => {
      statements.push(sql);
      if (failOnMigration && sql === migrations[0]?.sql) {
        throw new Error('Migration failed');
      }

      const versionUpdate = /^PRAGMA user_version = (\d+)$/.exec(sql);
      if (versionUpdate) version = Number(versionUpdate[1]);
    }),
    getFirstAsync: jest.fn(async () => ({ user_version: version })),
    withTransactionAsync: jest.fn(async (task: () => Promise<void>) => task()),
  };

  return {
    database: database as unknown as MigrationDatabase,
    statements,
    transaction: database.withTransactionAsync,
  };
}

describe('database migrations', () => {
  it('applies each new migration in a transaction and records its version', async () => {
    const { database, statements, transaction } = createDatabase();

    await migrateDatabase(database);

    expect(transaction).toHaveBeenCalledTimes(migrations.length);
    expect(statements).toContain(migrations[0]?.sql);
    expect(statements).toContain(`PRAGMA user_version = ${migrations[0]?.version}`);
  });

  it('does not reapply migrations when the database is current', async () => {
    const latestVersion = migrations[migrations.length - 1]?.version ?? 0;
    const { database, statements, transaction } = createDatabase(latestVersion);

    await migrateDatabase(database);

    expect(transaction).not.toHaveBeenCalled();
    expect(statements).toHaveLength(0);
  });

  it('rejects databases created by a newer app version', async () => {
    const latestVersion = migrations[migrations.length - 1]?.version ?? 0;
    const { database, transaction } = createDatabase(latestVersion + 1);

    await expect(migrateDatabase(database)).rejects.toThrow(
      'is newer than this app supports'
    );
    expect(transaction).not.toHaveBeenCalled();
  });

  it('propagates migration failures without recording the new version', async () => {
    const { database, statements } = createDatabase(0, true);

    await expect(migrateDatabase(database)).rejects.toThrow('Migration failed');
    expect(statements).not.toContain('PRAGMA user_version = 1');
  });

  it('upgrades a version-7 database without changing its academic records', async () => {
    const file = createTemporaryDatabaseFile();
    const database = new SQLiteTestDatabase(file.path);

    try {
      for (const migration of migrations.filter(({ version }) => version <= 7)) {
        await database.withTransactionAsync(async () => {
          await database.execAsync(migration.sql);
          await database.execAsync(`PRAGMA user_version = ${migration.version}`);
        });
      }
      await database.runAsync(
        `INSERT INTO courses
          (id, name, credits, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
        'preserved-course',
        'Existing course',
        3,
        '2027-01-01T00:00:00.000Z',
        '2027-01-01T00:00:00.000Z'
      );

      await migrateDatabase(database as unknown as MigrationDatabase);

      const version = await database.getFirstAsync<{ user_version: number }>(
        'PRAGMA user_version'
      );
      const course = await database.getFirstAsync<{ name: string }>(
        'SELECT name FROM courses WHERE id = ?',
        'preserved-course'
      );
      const appearance = await database.getFirstAsync<{ appearance: string }>(
        'SELECT appearance FROM app_settings WHERE id = 1'
      );
      expect(version?.user_version).toBe(8);
      expect(course?.name).toBe('Existing course');
      expect(appearance?.appearance).toBe('system');
    } finally {
      database.close();
      file.cleanup();
    }
  });
});
