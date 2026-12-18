import { AppSettingsRepository } from '@/repositories/app-settings-repository';
import {
  asRepositoryDatabase,
  createTemporaryDatabaseFile,
  SQLiteTestDatabase,
} from '../test-support/sqlite-test-database';

describe('AppSettingsRepository', () => {
  let file: ReturnType<typeof createTemporaryDatabaseFile>;
  let database: SQLiteTestDatabase;
  let repository: AppSettingsRepository;

  beforeEach(async () => {
    file = createTemporaryDatabaseFile();
    database = new SQLiteTestDatabase(file.path);
    await database.initializeSchema();
    repository = new AppSettingsRepository(asRepositoryDatabase(database));
  });

  afterEach(() => {
    database.close();
    file.cleanup();
  });

  it('persists and validates appearance preferences', async () => {
    await expect(repository.getAppearance()).resolves.toBe('system');
    await expect(repository.updateAppearance('dark')).resolves.toBe('dark');
    await expect(repository.getAppearance()).resolves.toBe('dark');
    await expect(repository.updateAppearance('sepia')).rejects.toThrow(
      'Choose system, light, or dark appearance'
    );
  });

  it('tracks a valid backup timestamp independently of the appearance', async () => {
    await expect(repository.getLastBackupAt()).resolves.toBeNull();
    await repository.recordBackupCreated('2027-01-02T03:04:05.000Z');

    await expect(repository.getLastBackupAt()).resolves.toBe('2027-01-02T03:04:05.000Z');
    await expect(repository.getAppearance()).resolves.toBe('system');
    await expect(repository.recordBackupCreated('invalid')).rejects.toThrow(
      'Backup date must be an ISO 8601'
    );
  });
});
