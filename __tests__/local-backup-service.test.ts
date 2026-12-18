import { getDocumentAsync } from 'expo-document-picker';
import { isAvailableAsync, shareAsync } from 'expo-sharing';

import {
  BACKUP_TABLE_NAMES,
  type BackupTables,
  type LocalBackupDocument,
} from '@/domain/backup';
import { LocalBackupService } from '@/services/local-backup-service';
import { AppSettingsRepository } from '@/repositories/app-settings-repository';
import { BackupRepository } from '@/repositories/backup-repository';

const mockFileState = {
  exists: false,
  size: 0,
  contents: '',
  uri: 'file://unitrack-backup.json',
  forcedSize: null as number | null,
};

jest.mock('expo-file-system', () => {
  class MockFile {
    uri: string;

    constructor(uri: string) {
      this.uri = uri === 'cache' ? mockFileState.uri : uri;
    }

    get exists() {
      return mockFileState.exists;
    }

    get size() {
      return mockFileState.size;
    }

    create() {
      mockFileState.exists = true;
    }

    async write(contents: string) {
      mockFileState.contents = contents;
      mockFileState.size = mockFileState.forcedSize ?? contents.length;
      mockFileState.exists = true;
    }

    async text() {
      return mockFileState.contents;
    }
  }
  return { File: MockFile, Paths: { cache: 'cache' } };
});

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn(),
  shareAsync: jest.fn(),
}));

const backupTables: BackupTables = {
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
const backup: LocalBackupDocument = {
  format: 'unitrack-local-backup',
  formatVersion: 1,
  schemaVersion: 8,
  appVersion: '1.0.0',
  exportedAt: '2027-01-02T03:04:05.000Z',
  data: { appearance: 'system', tables: backupTables },
};
const mockBackupRepository = { createBackup: jest.fn() };
const mockSettingsRepository = { recordBackupCreated: jest.fn() };

beforeEach(() => {
  jest.clearAllMocks();
  mockFileState.exists = false;
  mockFileState.size = 0;
  mockFileState.contents = '';
  mockFileState.forcedSize = null;
  (isAvailableAsync as jest.Mock).mockResolvedValue(true);
  (shareAsync as jest.Mock).mockResolvedValue(undefined);
  (getDocumentAsync as jest.Mock).mockResolvedValue({ canceled: true, assets: null });
  mockBackupRepository.createBackup.mockResolvedValue(backup);
  mockSettingsRepository.recordBackupCreated.mockResolvedValue(undefined);
});

function createService() {
  return new LocalBackupService(
    mockBackupRepository as unknown as BackupRepository,
    mockSettingsRepository as unknown as AppSettingsRepository,
    '1.0.0'
  );
}

describe('LocalBackupService', () => {
  it('creates a non-empty local file before sharing it and records its creation time', async () => {
    await expect(createService().createAndShareBackup()).resolves.toEqual({
      metadataWarning: null,
    });

    expect(mockFileState.exists).toBe(true);
    expect(mockFileState.size).toBeGreaterThan(0);
    expect(JSON.parse(mockFileState.contents)).toEqual(backup);
    const exportedAt = (JSON.parse(mockFileState.contents) as LocalBackupDocument).exportedAt;
    expect(mockSettingsRepository.recordBackupCreated).toHaveBeenCalledWith(exportedAt);
    expect(shareAsync).toHaveBeenCalledWith(
      mockFileState.uri,
      expect.objectContaining({ mimeType: 'application/json' })
    );
  });

  it('does not create a file when the device cannot share files', async () => {
    (isAvailableAsync as jest.Mock).mockResolvedValue(false);

    await expect(createService().createAndShareBackup()).rejects.toThrow(
      'File sharing is not available'
    );
    expect(mockBackupRepository.createBackup).not.toHaveBeenCalled();
    expect(mockFileState.exists).toBe(false);
  });

  it('does not share backups larger than the import limit', async () => {
    mockFileState.forcedSize = 25 * 1024 * 1024 + 1;

    await expect(createService().createAndShareBackup()).rejects.toThrow(
      'exceeds the 25 MB size limit'
    );
    expect(shareAsync).not.toHaveBeenCalled();
    expect(mockSettingsRepository.recordBackupCreated).not.toHaveBeenCalled();
  });

  it('still shares the file and reports a warning if backup metadata cannot be saved', async () => {
    const logError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockSettingsRepository.recordBackupCreated.mockRejectedValue(
      new Error('Local settings are unavailable.')
    );

    await expect(createService().createAndShareBackup()).resolves.toEqual({
      metadataWarning: 'Local settings are unavailable.',
    });

    expect(shareAsync).toHaveBeenCalled();
    expect(logError).toHaveBeenCalled();
    logError.mockRestore();
  });

  it('returns null when the user cancels backup selection', async () => {
    await expect(createService().chooseBackup()).resolves.toBeNull();
  });

  it('reads and validates the selected JSON backup', async () => {
    mockFileState.exists = true;
    mockFileState.size = JSON.stringify(backup).length;
    mockFileState.contents = JSON.stringify(backup);
    (getDocumentAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file://picked-backup.json', size: mockFileState.size }],
    });

    await expect(createService().chooseBackup()).resolves.toEqual(backup);
    expect(getDocumentAsync).toHaveBeenCalledWith({
      type: 'application/json',
      copyToCacheDirectory: true,
    });
    expect(BACKUP_TABLE_NAMES).toHaveLength(9);
  });
});
