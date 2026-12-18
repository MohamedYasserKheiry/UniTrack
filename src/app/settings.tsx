import Constants from 'expo-constants';
import { router, useFocusEffect } from 'expo-router';
import { Bell, Download, Moon, Smartphone, Sun, Trash2, Upload } from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { useDatabase } from '@/database/DatabaseProvider';
import type { LocalBackupDocument } from '@/domain/backup';
import type { AppearanceMode } from '@/domain/settings';
import { AppSettingsRepository } from '@/repositories/app-settings-repository';
import { BackupRepository } from '@/repositories/backup-repository';
import { LocalBackupService } from '@/services/local-backup-service';
import { synchronizeRemindersAfterChange } from '@/services/notification-service';
import { useAppearance } from '@/theme/AppearanceProvider';
import { radii, spacing } from '@/theme/colors';
import { useThemeColors } from '@/theme/use-theme-colors';

type SettingsNotice = {
  kind: 'success' | 'error' | 'warning';
  message: string;
};

type BackupInfo =
  | { status: 'loading' }
  | { status: 'ready'; lastBackupAt: string | null }
  | { status: 'error'; message: string };

type BusyAction = 'appearance' | 'export' | 'import' | 'restore' | 'reset' | null;

const appearanceOptions: {
  mode: AppearanceMode;
  label: string;
  Icon: typeof Sun;
}[] = [
  { mode: 'system', label: 'System', Icon: Smartphone },
  { mode: 'light', label: 'Light', Icon: Sun },
  { mode: 'dark', label: 'Dark', Icon: Moon },
];

export default function SettingsScreen() {
  const database = useDatabase();
  const colors = useThemeColors();
  const appearance = useAppearance();
  const settingsRepository = useMemo(
    () => new AppSettingsRepository(database),
    [database]
  );
  const backupRepository = useMemo(() => new BackupRepository(database), [database]);
  const transferService = useMemo(
    () =>
      new LocalBackupService(
        backupRepository,
        settingsRepository,
        Constants.expoConfig?.version ?? 'unavailable'
      ),
    [backupRepository, settingsRepository]
  );
  const [backupInfo, setBackupInfo] = useState<BackupInfo>({ status: 'loading' });
  const [notice, setNotice] = useState<SettingsNotice | null>(null);
  const [busy, setBusy] = useState<BusyAction>(null);

  const loadBackupInfo = useCallback(async () => {
    setBackupInfo({ status: 'loading' });
    try {
      setBackupInfo({
        status: 'ready',
        lastBackupAt: await settingsRepository.getLastBackupAt(),
      });
    } catch (caught) {
      console.error('Failed to load local backup information.', caught);
      setBackupInfo({
        status: 'error',
        message:
          caught instanceof Error
            ? caught.message
            : 'Backup information could not be loaded.',
      });
    }
  }, [settingsRepository]);

  useFocusEffect(
    useCallback(() => {
      void loadBackupInfo();
    }, [loadBackupInfo])
  );

  const chooseAppearance = async (mode: AppearanceMode) => {
    if (!appearance || busy !== null) return;
    setNotice(null);
    setBusy('appearance');
    try {
      await appearance.updateMode(mode);
      setNotice({ kind: 'success', message: `${capitalize(mode)} appearance saved.` });
    } catch (caught) {
      setNotice({
        kind: 'error',
        message:
          caught instanceof Error ? caught.message : 'Appearance could not be saved.',
      });
    } finally {
      setBusy(null);
    }
  };

  const exportBackup = async () => {
    setNotice(null);
    setBusy('export');
    try {
      const result = await transferService.createAndShareBackup();
      await loadBackupInfo();
      setNotice(
        result.metadataWarning
          ? {
              kind: 'warning',
              message: `Backup file created and shared, but the last-backup date could not be saved: ${result.metadataWarning}`,
            }
          : { kind: 'success', message: 'Backup file created and ready to share.' }
      );
    } catch (caught) {
      setNotice({
        kind: 'error',
        message: caught instanceof Error ? caught.message : 'Backup could not be exported.',
      });
    } finally {
      setBusy(null);
    }
  };

  const chooseBackupToRestore = async () => {
    setNotice(null);
    setBusy('import');
    try {
      const backup = await transferService.chooseBackup();
      if (!backup) {
        setBusy(null);
        return;
      }
      Alert.alert(
        'Replace local data?',
          'Restoring this backup replaces the current courses, assignments, schedule, exams, grades, attendance, semesters, notification preferences, and notification history on this device.',
        [
          { text: 'Cancel', style: 'cancel', onPress: () => setBusy(null) },
          {
            text: 'Restore backup',
            style: 'destructive',
            onPress: () => restoreBackup(backup),
          },
        ]
      );
    } catch (caught) {
      setNotice({
        kind: 'error',
        message: caught instanceof Error ? caught.message : 'Backup could not be opened.',
      });
      setBusy(null);
    }
  };

  async function restoreBackup(backup: LocalBackupDocument) {
    setNotice(null);
    setBusy('restore');
    try {
      const result = await backupRepository.restoreBackup(backup);
      await appearance?.reload();
      const reminderWarning = await synchronizeRemindersAfterChange(database);
      await loadBackupInfo();
      setNotice(
        reminderWarning
          ? {
              kind: 'warning',
              message: `Backup restored (${result.restoredRecords} records), but reminders could not be refreshed: ${reminderWarning}`,
            }
          : {
              kind: 'success',
              message: `Backup restored (${result.restoredRecords} records).`,
            }
      );
    } catch (caught) {
      setNotice({
        kind: 'error',
        message: caught instanceof Error ? caught.message : 'Backup could not be restored.',
      });
    } finally {
      setBusy(null);
    }
  }

  const confirmReset = () => {
    Alert.alert(
      'Reset all local data?',
      'This permanently removes all academic records and notification history from this device, resets notification preferences and appearance, and clears the last-backup date. This cannot be undone without a backup.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset data',
          style: 'destructive',
          onPress: resetData,
        },
      ]
    );
  };

  const resetData = async () => {
    setNotice(null);
    setBusy('reset');
    try {
      await backupRepository.resetAllData();
      await appearance?.reload();
      const reminderWarning = await synchronizeRemindersAfterChange(database);
      await loadBackupInfo();
      setNotice(
        reminderWarning
          ? {
              kind: 'warning',
              message: `Local data was reset, but reminders could not be refreshed: ${reminderWarning}`,
            }
          : { kind: 'success', message: 'All local academic data has been reset.' }
      );
    } catch (caught) {
      setNotice({
        kind: 'error',
        message: caught instanceof Error ? caught.message : 'Local data could not be reset.',
      });
    } finally {
      setBusy(null);
    }
  };

  const version = Constants.expoConfig?.version ?? 'Unavailable';

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Animated.View entering={FadeInDown.duration(350)}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={() => router.back()}
            style={styles.backButton}
          >
            <Text style={[styles.backLabel, { color: colors.primary }]}>More</Text>
          </Pressable>
          <ScreenHeader
            eyebrow="MAKE IT YOURS"
            title="Settings"
            subtitle="Choose how UniTrack looks and manage your on-device data."
          />

          <Text style={[styles.sectionTitle, { color: colors.text }]}>Appearance</Text>
          <Card style={styles.sectionCard}>
            <Text style={[styles.description, { color: colors.textMuted }]}>
              Use your device setting or choose a theme for UniTrack.
            </Text>
            <View style={styles.appearanceOptions}>
              {appearanceOptions.map(({ mode, label, Icon }) => (
                <Pressable
                  key={mode}
                  accessibilityRole="radio"
                  accessibilityLabel={`${label} appearance`}
                  accessibilityState={{ checked: appearance?.mode === mode, disabled: busy !== null }}
                  disabled={busy !== null}
                  onPress={() => void chooseAppearance(mode)}
                  style={({ pressed }) => [
                    styles.appearanceOption,
                    {
                      backgroundColor:
                        appearance?.mode === mode ? colors.primarySoft : colors.surface,
                      borderColor:
                        appearance?.mode === mode ? colors.primary : colors.border,
                      opacity: pressed || busy !== null ? 0.75 : 1,
                    },
                  ]}
                >
                  <Icon
                    color={appearance?.mode === mode ? colors.primary : colors.textMuted}
                    size={17}
                  />
                  <Text
                    style={[
                      styles.appearanceLabel,
                      { color: appearance?.mode === mode ? colors.primary : colors.text },
                    ]}
                  >
                    {label}
                  </Text>
                </Pressable>
              ))}
            </View>
            {appearance?.error ? (
              <View style={styles.appearanceError}>
                <Text style={[styles.errorText, { color: colors.danger }]}>
                  Appearance setting could not be loaded: {appearance.error}
                </Text>
                <Button label="Try again" variant="ghost" onPress={() => void appearance.reload()} />
              </View>
            ) : null}
          </Card>

          <Text style={[styles.sectionTitle, { color: colors.text }]}>Data management</Text>
          <Card style={styles.sectionCard}>
            <Text style={[styles.description, { color: colors.textMuted }]}>
              Backups contain your academic records, appearance preference, and notification preferences/history.
              Scheduled device notification IDs are rebuilt on this device after restore.
            </Text>
            {backupInfo.status === 'loading' ? (
              <View style={styles.backupInfo}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={[styles.metadata, { color: colors.textMuted }]}>
                  Loading backup information…
                </Text>
              </View>
            ) : backupInfo.status === 'error' ? (
              <Text style={[styles.errorText, { color: colors.danger }]}>
                {backupInfo.message}
              </Text>
            ) : (
              <Text style={[styles.metadata, { color: colors.textMuted }]}>
                {backupInfo.lastBackupAt
                  ? `Last backup created ${formatDate(backupInfo.lastBackupAt)}`
                  : 'No backup created yet'}
              </Text>
            )}
            <Text style={[styles.privacyNote, { color: colors.textMuted }]}>
              Backups are limited to 25 MB. Exported JSON files are not encrypted; store them somewhere private.
            </Text>
            <View style={styles.dataActions}>
              <Button
                label="Create and export backup"
                icon={Download}
                loading={busy === 'export'}
                disabled={busy !== null}
                onPress={() => void exportBackup()}
                accessibilityHint="Creates a backup file and opens the device share sheet"
              />
              <Button
                label="Restore from backup"
                icon={Upload}
                variant="secondary"
                loading={busy === 'import' || busy === 'restore'}
                disabled={busy !== null}
                onPress={() => void chooseBackupToRestore()}
                accessibilityHint="Selects a UniTrack backup and asks before replacing local data"
              />
              <Button
                label="Reset all local data"
                icon={Trash2}
                variant="danger"
                loading={busy === 'reset'}
                disabled={busy !== null}
                onPress={confirmReset}
                accessibilityHint="Permanently deletes academic records after confirmation"
              />
            </View>
          </Card>

          <Text style={[styles.sectionTitle, { color: colors.text }]}>Preferences</Text>
          <Button
            label="Notification preferences"
            icon={Bell}
            variant="secondary"
            disabled={busy !== null}
            onPress={() => router.push('/notifications')}
            accessibilityHint="Opens academic reminder preferences and history"
          />

          <Text style={[styles.sectionTitle, { color: colors.text }]}>About</Text>
          <Card style={styles.sectionCard}>
            <Text style={[styles.aboutTitle, { color: colors.text }]}>
              {Constants.expoConfig?.name ?? 'UniTrack'}
            </Text>
            <Text style={[styles.metadata, { color: colors.textMuted }]}>Version {version}</Text>
            <Text style={[styles.description, styles.aboutDescription, { color: colors.textMuted }]}>
              UniTrack stores academic records locally on this device. No account or network
              connection is required for core features.
            </Text>
          </Card>

          {notice ? (
            <View
              accessibilityRole="alert"
              style={[
                styles.notice,
                {
                  backgroundColor:
                    notice.kind === 'success'
                      ? colors.primarySoft
                      : `${notice.kind === 'warning' ? colors.warning : colors.danger}18`,
                  borderColor:
                    notice.kind === 'success'
                      ? colors.primary
                      : notice.kind === 'warning'
                        ? colors.warning
                        : colors.danger,
                },
              ]}
            >
              <Text
                style={[
                  styles.noticeText,
                  {
                    color:
                      notice.kind === 'success'
                        ? colors.primary
                        : notice.kind === 'warning'
                          ? colors.warning
                          : colors.danger,
                  },
                ]}
              >
                {notice.message}
              </Text>
            </View>
          ) : null}
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.xl, paddingTop: spacing.xl, paddingBottom: spacing.xxxl },
  backButton: { alignSelf: 'flex-start', marginBottom: spacing.lg, paddingVertical: spacing.xs },
  backLabel: { fontSize: 14, fontWeight: '700' },
  sectionTitle: { fontSize: 16, fontWeight: '800', marginBottom: spacing.sm, marginTop: spacing.lg },
  sectionCard: { marginBottom: spacing.md },
  description: { fontSize: 13, lineHeight: 19 },
  appearanceOptions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  appearanceOption: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderRadius: radii.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  appearanceLabel: { fontSize: 13, fontWeight: '700' },
  appearanceError: { marginTop: spacing.md, gap: spacing.xs },
  backupInfo: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md },
  metadata: { fontSize: 12, lineHeight: 18, marginTop: spacing.md },
  privacyNote: { fontSize: 12, lineHeight: 18, marginTop: spacing.md },
  dataActions: { gap: spacing.sm, marginTop: spacing.lg },
  errorText: { fontSize: 13, lineHeight: 19 },
  aboutTitle: { fontSize: 16, fontWeight: '800' },
  aboutDescription: { marginTop: spacing.md },
  notice: { borderWidth: 1, borderRadius: radii.sm, padding: spacing.md, marginTop: spacing.xl },
  noticeText: { fontSize: 13, lineHeight: 19, fontWeight: '600' },
});
