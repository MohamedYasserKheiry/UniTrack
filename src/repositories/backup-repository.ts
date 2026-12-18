import type { SQLiteBindValue } from 'expo-sqlite';

import {
  BACKUP_TABLE_NAMES,
  createLocalBackupDocument,
  validateLocalBackupDocument,
  type BackupRow,
  type BackupTableName,
  type BackupTables,
  type LocalBackupDocument,
} from '@/domain/backup';
import { ValidationError } from '@/domain/errors';
import { parseReminderIntervals } from '@/domain/notifications';
import { migrations } from '@/database/migrations';
import { AppSettingsRepository } from '@/repositories/app-settings-repository';
import type { TransactionalRepositoryDatabase } from '@/repositories/repository-utils';
import { withRepositoryError } from '@/repositories/repository-utils';

const INSERT_ORDER: readonly BackupTableName[] = [
  'semesters',
  'courses',
  'assignments',
  'classes',
  'exams',
  'grade_entries',
  'attendance_records',
  'notification_preferences',
  'notification_history',
];

const DELETE_ORDER: readonly BackupTableName[] = [
  'grade_entries',
  'attendance_records',
  'assignments',
  'classes',
  'exams',
  'courses',
  'semesters',
  'notification_history',
  'notification_preferences',
];

export type BackupRestoreSummary = {
  restoredRecords: number;
  appearance: LocalBackupDocument['data']['appearance'];
};

export class BackupRepository {
  private readonly settings: AppSettingsRepository;

  constructor(private readonly database: TransactionalRepositoryDatabase) {
    this.settings = new AppSettingsRepository(database);
  }

  async createBackup(
    appVersion: string,
    exportedAt: string = new Date().toISOString()
  ): Promise<LocalBackupDocument> {
    return withRepositoryError('create local backup', async () => {
      const schemaVersion = await this.getSchemaVersion();
      this.assertCurrentSchema(schemaVersion);
      const tables = {} as BackupTables;
      for (const tableName of BACKUP_TABLE_NAMES) {
        tables[tableName] = await this.database.getAllAsync<BackupRow>(
          `SELECT * FROM ${tableName}`
        );
      }

      return createLocalBackupDocument({
        schemaVersion,
        appVersion,
        exportedAt,
        appearance: await this.settings.getAppearance(),
        tables,
      });
    });
  }

  async restoreBackup(value: unknown): Promise<BackupRestoreSummary> {
    const backup = validateLocalBackupDocument(value);
    return withRepositoryError('restore local backup', async () => {
      const schemaVersion = await this.getSchemaVersion();
      this.assertCurrentSchema(schemaVersion);
      if (backup.schemaVersion !== schemaVersion) {
        throw new ValidationError(
          `This backup uses database version ${backup.schemaVersion}; this app uses version ${schemaVersion}.`
        );
      }

      const columnsByTable = await this.getValidatedTableColumns(backup.data.tables);
      const preferences = backup.data.tables.notification_preferences;
      if (preferences.length !== 1 || preferences[0]?.id !== 1) {
        throw new ValidationError('The backup notification preferences are incomplete.');
      }
      validateNotificationPreferences(preferences[0]);

      let restoredRecords = 0;
      await this.database.withTransactionAsync(async () => {
        for (const tableName of DELETE_ORDER) {
          await this.database.runAsync(`DELETE FROM ${tableName}`);
        }

        for (const tableName of INSERT_ORDER) {
          const columns = columnsByTable.get(tableName);
          if (!columns) throw new Error(`Database table ${tableName} is unavailable.`);
          for (const row of backup.data.tables[tableName]) {
            const placeholders = columns.map(() => '?').join(', ');
            const values: SQLiteBindValue[] = columns.map((column) => {
              const value = row[column];
              if (value === undefined) {
                throw new ValidationError(`The ${tableName} backup data is incomplete.`);
              }
              return value;
            });
            await this.database.runAsync(
              `INSERT INTO ${tableName} (${columns.join(', ')})
               VALUES (${placeholders})`,
              ...values
            );
            restoredRecords += 1;
          }
        }

        const appearanceResult = await this.database.runAsync(
          'UPDATE app_settings SET appearance = ? WHERE id = 1',
          backup.data.appearance
        );
        if (appearanceResult.changes !== 1) {
          throw new Error('App settings have not been initialized.');
        }
      });

      return {
        restoredRecords,
        appearance: backup.data.appearance,
      };
    });
  }

  async resetAllData(): Promise<void> {
    await withRepositoryError('reset local data', async () => {
      await this.database.withTransactionAsync(async () => {
        for (const tableName of DELETE_ORDER) {
          await this.database.runAsync(`DELETE FROM ${tableName}`);
        }
        await this.database.runAsync(
          `INSERT INTO notification_preferences
            (id, enabled, exams_enabled, classes_enabled, deadlines_enabled,
             exam_intervals, class_intervals, deadline_intervals, updated_at)
           VALUES (1, 0, 1, 1, 1, '[1440,60]', '[15]', '[1440,60]', ?)`,
          new Date().toISOString()
        );
        await this.database.runAsync(
          `UPDATE app_settings
           SET appearance = 'system', last_backup_at = NULL
           WHERE id = 1`
        );
      });
    });
  }

  private async getValidatedTableColumns(
    tables: BackupTables
  ): Promise<Map<BackupTableName, string[]>> {
    const columnsByTable = new Map<BackupTableName, string[]>();
    for (const tableName of BACKUP_TABLE_NAMES) {
      const columns = await this.getTableColumns(tableName);
      if (columns.length === 0) {
        throw new Error(`Database table ${tableName} is unavailable.`);
      }
      const expectedColumns = [...columns].sort();
      for (const row of tables[tableName]) {
        const rowColumns = Object.keys(row).sort();
        if (
          rowColumns.length !== expectedColumns.length ||
          rowColumns.some((column, index) => column !== expectedColumns[index])
        ) {
          throw new ValidationError(
            `The ${tableName} backup does not match this app's database schema.`
          );
        }
      }
      columnsByTable.set(tableName, columns);
    }
    return columnsByTable;
  }

  private async getTableColumns(tableName: BackupTableName): Promise<string[]> {
    const rows = await this.database.getAllAsync<{ name: string }>(
      `PRAGMA table_info(${tableName})`
    );
    return rows.map(({ name }) => name);
  }

  private async getSchemaVersion(): Promise<number> {
    const row = await this.database.getFirstAsync<{ user_version: number }>(
      'PRAGMA user_version'
    );
    if (row === null) throw new Error('Unable to read the SQLite schema version.');
    return row.user_version;
  }

  private assertCurrentSchema(version: number): void {
    const currentVersion = migrations[migrations.length - 1]?.version ?? 0;
    if (version !== currentVersion) {
      throw new Error(
        `Backup operations require database version ${currentVersion}, but version ${version} is active.`
      );
    }
  }
}

function validateNotificationPreferences(row: BackupRow | undefined): void {
  if (!row) throw new ValidationError('The backup notification preferences are incomplete.');
  for (const column of ['enabled', 'exams_enabled', 'classes_enabled', 'deadlines_enabled']) {
    if (row[column] !== 0 && row[column] !== 1) {
      throw new ValidationError('The backup notification preferences are invalid.');
    }
  }
  for (const [column, category] of [
    ['exam_intervals', 'exam'],
    ['class_intervals', 'class'],
    ['deadline_intervals', 'deadline'],
  ] as const) {
    const value = row[column];
    if (typeof value !== 'string') {
      throw new ValidationError('The backup notification preferences are invalid.');
    }
    parseReminderIntervals(value, category);
  }
}
