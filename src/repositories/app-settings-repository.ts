import {
  isAppearanceMode,
  validateAppearanceMode,
  type AppearanceMode,
} from '@/domain/settings';
import { normalizeIsoDateTime } from '@/domain/validation';
import {
  type RepositoryDatabase,
  withRepositoryError,
} from '@/repositories/repository-utils';

export class AppSettingsRepository {
  constructor(private readonly database: RepositoryDatabase) {}

  async getAppearance(): Promise<AppearanceMode> {
    return withRepositoryError('retrieve appearance settings', async () => {
      const row = await this.database.getFirstAsync<{ appearance: string }>(
        'SELECT appearance FROM app_settings WHERE id = 1'
      );
      if (!row) throw new Error('App settings have not been initialized.');
      if (!isAppearanceMode(row.appearance)) {
        throw new Error('The saved appearance preference is invalid.');
      }
      return row.appearance;
    });
  }

  async updateAppearance(value: unknown): Promise<AppearanceMode> {
    const appearance = validateAppearanceMode(value);
    return withRepositoryError('save appearance settings', async () => {
      const result = await this.database.runAsync(
        'UPDATE app_settings SET appearance = ? WHERE id = 1',
        appearance
      );
      if (result.changes !== 1) throw new Error('App settings have not been initialized.');
      return appearance;
    });
  }

  async getLastBackupAt(): Promise<string | null> {
    return withRepositoryError('retrieve backup information', async () => {
      const row = await this.database.getFirstAsync<{ lastBackupAt: string | null }>(
        'SELECT last_backup_at AS lastBackupAt FROM app_settings WHERE id = 1'
      );
      if (!row) throw new Error('App settings have not been initialized.');
      return row.lastBackupAt;
    });
  }

  async recordBackupCreated(at: string = new Date().toISOString()): Promise<void> {
    const timestamp = normalizeIsoDateTime(at, 'Backup date');
    await withRepositoryError('save backup information', async () => {
      const result = await this.database.runAsync(
        'UPDATE app_settings SET last_backup_at = ? WHERE id = 1',
        timestamp
      );
      if (result.changes !== 1) throw new Error('App settings have not been initialized.');
    });
  }
}
