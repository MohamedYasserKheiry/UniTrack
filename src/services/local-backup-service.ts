import { File, Paths } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';

import {
  MAX_BACKUP_FILE_BYTES,
  parseLocalBackupJson,
  type LocalBackupDocument,
} from '@/domain/backup';
import { ValidationError } from '@/domain/errors';
import { AppSettingsRepository } from '@/repositories/app-settings-repository';
import { BackupRepository } from '@/repositories/backup-repository';

export type BackupExportResult = {
  metadataWarning: string | null;
};

export class LocalBackupService {
  constructor(
    private readonly backups: BackupRepository,
    private readonly settings: AppSettingsRepository,
    private readonly appVersion: string
  ) {}

  async createAndShareBackup(): Promise<BackupExportResult> {
    if (!(await Sharing.isAvailableAsync())) {
      throw new Error('File sharing is not available on this device.');
    }

    const exportedAt = new Date().toISOString();
    const backup = await this.backups.createBackup(this.appVersion, exportedAt);
    const file = new File(Paths.cache, createBackupFileName(backup.exportedAt));
    file.create();
    await file.write(JSON.stringify(backup, null, 2));
    if (!file.exists || file.size === null || file.size === 0) {
      throw new Error('The backup file could not be created.');
    }
    if (file.size > MAX_BACKUP_FILE_BYTES) {
      throw new Error('The backup exceeds the 25 MB size limit and cannot be exported.');
    }

    let metadataWarning: string | null = null;
    try {
      await this.settings.recordBackupCreated(backup.exportedAt);
    } catch (error) {
      console.error('Backup file was created, but its timestamp could not be saved.', error);
      metadataWarning =
        error instanceof Error ? error.message : 'Backup date could not be saved.';
    }

    try {
      await Sharing.shareAsync(file.uri, {
        dialogTitle: 'Share UniTrack backup',
        mimeType: 'application/json',
      });
    } catch (error) {
      const reason = error instanceof Error ? ` ${error.message}` : '';
      throw new Error(`The backup file was created, but could not be shared.${reason}`);
    }
    return { metadataWarning };
  }

  async chooseBackup(): Promise<LocalBackupDocument | null> {
    const result = await DocumentPicker.getDocumentAsync({
      type: 'application/json',
      copyToCacheDirectory: true,
    });
    if (result.canceled) return null;

    const asset = result.assets[0];
    if (!asset) throw new ValidationError('No backup file was selected.');
    if (asset.size !== undefined && asset.size > MAX_BACKUP_FILE_BYTES) {
      throw new ValidationError('The selected backup exceeds the 25 MB size limit.');
    }

    const file = new File(asset.uri);
    if (!file.exists || file.size === null || file.size === 0) {
      throw new ValidationError('The selected backup file is empty or unavailable.');
    }
    if (file.size > MAX_BACKUP_FILE_BYTES) {
      throw new ValidationError('The selected backup exceeds the 25 MB size limit.');
    }

    return parseLocalBackupJson(await file.text());
  }
}

function createBackupFileName(exportedAt: string): string {
  const safeTimestamp = exportedAt.replace(/[:.]/g, '-');
  return `unitrack-backup-${safeTimestamp}.json`;
}
