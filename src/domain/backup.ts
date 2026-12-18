import { ValidationError } from '@/domain/errors';
import { isAppearanceMode, type AppearanceMode } from '@/domain/settings';
import { normalizeIsoDateTime } from '@/domain/validation';

export const BACKUP_FORMAT = 'unitrack-local-backup';
export const BACKUP_FORMAT_VERSION = 1;
export const MAX_BACKUP_FILE_BYTES = 25 * 1024 * 1024;

export const BACKUP_TABLE_NAMES = [
  'semesters',
  'courses',
  'assignments',
  'classes',
  'exams',
  'grade_entries',
  'attendance_records',
  'notification_preferences',
  'notification_history',
] as const;

export type BackupTableName = (typeof BACKUP_TABLE_NAMES)[number];
export type BackupValue = string | number | null;
export type BackupRow = Record<string, BackupValue>;
export type BackupTables = Record<BackupTableName, BackupRow[]>;

export type LocalBackupDocument = {
  format: typeof BACKUP_FORMAT;
  formatVersion: typeof BACKUP_FORMAT_VERSION;
  schemaVersion: number;
  appVersion: string;
  exportedAt: string;
  data: {
    appearance: AppearanceMode;
    tables: BackupTables;
  };
};

export function createLocalBackupDocument(input: {
  schemaVersion: number;
  appVersion: string;
  exportedAt: string;
  appearance: AppearanceMode;
  tables: BackupTables;
}): LocalBackupDocument {
  return {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion: input.schemaVersion,
    appVersion: input.appVersion,
    exportedAt: input.exportedAt,
    data: {
      appearance: input.appearance,
      tables: input.tables,
    },
  };
}

export function parseLocalBackupJson(contents: string): LocalBackupDocument {
  let value: unknown;
  try {
    value = JSON.parse(contents);
  } catch {
    throw new ValidationError('The selected file is not valid JSON.');
  }
  return validateLocalBackupDocument(value);
}

export function validateLocalBackupDocument(value: unknown): LocalBackupDocument {
  if (!isRecord(value) || !hasExactKeys(value, [
    'format',
    'formatVersion',
    'schemaVersion',
    'appVersion',
    'exportedAt',
    'data',
  ])) {
    throw new ValidationError('This file is not a valid UniTrack backup.');
  }
  if (value.format !== BACKUP_FORMAT) {
    throw new ValidationError('This file was not created by UniTrack.');
  }
  if (value.formatVersion !== BACKUP_FORMAT_VERSION) {
    throw new ValidationError(
      `Backup format version ${String(value.formatVersion)} is not supported.`
    );
  }
  if (
    typeof value.schemaVersion !== 'number' ||
    !Number.isInteger(value.schemaVersion) ||
    value.schemaVersion < 1
  ) {
    throw new ValidationError('The backup database version is invalid.');
  }
  if (typeof value.appVersion !== 'string' || value.appVersion.trim().length === 0) {
    throw new ValidationError('The backup app version is missing.');
  }
  if (typeof value.exportedAt !== 'string') {
    throw new ValidationError('The backup date is invalid.');
  }
  const exportedAt = normalizeIsoDateTime(value.exportedAt, 'Backup date');
  if (
    !isRecord(value.data) ||
    !hasExactKeys(value.data, ['appearance', 'tables']) ||
    !isAppearanceMode(value.data.appearance)
  ) {
    throw new ValidationError('The backup settings are invalid.');
  }
  if (!isRecord(value.data.tables) || !hasExactKeys(value.data.tables, BACKUP_TABLE_NAMES)) {
    throw new ValidationError('The backup is missing required data tables.');
  }

  const tables = {} as BackupTables;
  for (const tableName of BACKUP_TABLE_NAMES) {
    const rows = value.data.tables[tableName];
    if (!Array.isArray(rows) || rows.some((row) => !isBackupRow(row))) {
      throw new ValidationError(`The ${tableName} backup data is invalid.`);
    }
    tables[tableName] = rows;
  }

  return {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion: value.schemaVersion,
    appVersion: value.appVersion,
    exportedAt,
    data: {
      appearance: value.data.appearance,
      tables,
    },
  };
}

function isBackupRow(value: unknown): value is BackupRow {
  if (!isRecord(value)) return false;
  return Object.values(value).every(
    (field) =>
      field === null ||
      typeof field === 'string' ||
      (typeof field === 'number' && Number.isFinite(field))
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(
  value: Record<string, unknown>,
  expectedKeys: readonly string[]
): boolean {
  const actual = Object.keys(value).sort();
  const expected = [...expectedKeys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}
