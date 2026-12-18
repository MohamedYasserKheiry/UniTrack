import {
  BACKUP_TABLE_NAMES,
  parseLocalBackupJson,
  validateLocalBackupDocument,
  type BackupTables,
  type LocalBackupDocument,
} from '@/domain/backup';

const tables: BackupTables = {
  semesters: [],
  courses: [],
  assignments: [],
  classes: [],
  exams: [],
  grade_entries: [],
  attendance_records: [],
  notification_preferences: [],
  notification_history: [],
};

const validBackup: LocalBackupDocument = {
  format: 'unitrack-local-backup',
  formatVersion: 1,
  schemaVersion: 8,
  appVersion: '1.0.0',
  exportedAt: '2027-01-02T03:04:05.000Z',
  data: { appearance: 'dark', tables },
};

describe('local backup format', () => {
  it('parses a supported empty backup', () => {
    expect(parseLocalBackupJson(JSON.stringify(validBackup))).toEqual(validBackup);
  });

  it('rejects invalid JSON and unrelated files', () => {
    expect(() => parseLocalBackupJson('{broken')).toThrow('not valid JSON');
    expect(() => validateLocalBackupDocument({ format: 'other' })).toThrow(
      'not a valid UniTrack backup'
    );
  });

  it('rejects unsupported formats and missing tables', () => {
    expect(() =>
      validateLocalBackupDocument({ ...validBackup, formatVersion: 2 })
    ).toThrow('format version 2 is not supported');
    expect(() =>
      validateLocalBackupDocument({
        ...validBackup,
        data: { ...validBackup.data, tables: { courses: [] } },
      })
    ).toThrow('missing required data tables');
  });

  it('rejects invalid appearance values and nested or non-finite row data', () => {
    expect(() =>
      validateLocalBackupDocument({
        ...validBackup,
        data: { ...validBackup.data, appearance: 'sepia' },
      })
    ).toThrow('backup settings are invalid');

    expect(() =>
      validateLocalBackupDocument({
        ...validBackup,
        data: {
          ...validBackup.data,
          tables: {
            ...validBackup.data.tables,
            courses: [{ id: 'course-1', invalid: { nested: true } }],
          },
        },
      })
    ).toThrow('courses backup data is invalid');
  });

  it('rejects invalid schema versions and timestamps', () => {
    expect(() =>
      validateLocalBackupDocument({ ...validBackup, schemaVersion: 0 })
    ).toThrow('database version is invalid');
    expect(() =>
      validateLocalBackupDocument({ ...validBackup, exportedAt: 'not-a-date' })
    ).toThrow('Backup date must be an ISO 8601');
  });
});
