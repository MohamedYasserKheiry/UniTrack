import { router, useFocusEffect, type Href } from 'expo-router';
import { BellOff, CalendarClock, Check, ClipboardList, Clock3, Trash2 } from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import {
  formatReminderInterval,
  type NotificationCategory,
  type NotificationHistoryItem,
  type NotificationPreferences,
} from '@/domain/notifications';
import { useDatabase } from '@/database/DatabaseProvider';
import {
  AcademicNotificationService,
  getNotificationPermissionStatus,
  requestNotificationPermission,
} from '@/services/notification-service';
import { NotificationRepository } from '@/repositories/notification-repository';
import { radii, spacing } from '@/theme/colors';
import { useThemeColors } from '@/theme/use-theme-colors';

type SettingsSnapshot =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | {
      status: 'ready';
      preferences: NotificationPreferences;
      history: NotificationHistoryItem[];
      permission: 'granted' | 'denied' | 'unknown';
    };

const categoryConfig: {
  category: NotificationCategory;
  title: string;
  description: string;
  enabledKey: 'examsEnabled' | 'classesEnabled' | 'deadlinesEnabled';
  intervalsKey: 'examIntervals' | 'classIntervals' | 'deadlineIntervals';
  intervals: number[];
}[] = [
  {
    category: 'exam',
    title: 'Exam reminders',
    description: 'Remind me before upcoming exams.',
    enabledKey: 'examsEnabled',
    intervalsKey: 'examIntervals',
    intervals: [10080, 1440, 60, 30],
  },
  {
    category: 'class',
    title: 'Class reminders',
    description: 'Remind me before recurring classes.',
    enabledKey: 'classesEnabled',
    intervalsKey: 'classIntervals',
    intervals: [60, 30, 15, 5],
  },
  {
    category: 'deadline',
    title: 'Deadline reminders',
    description: 'Remind me before pending assignments are due.',
    enabledKey: 'deadlinesEnabled',
    intervalsKey: 'deadlineIntervals',
    intervals: [10080, 1440, 60, 30],
  },
];

export default function NotificationsScreen() {
  const database = useDatabase();
  const colors = useThemeColors();
  const repository = useMemo(() => new NotificationRepository(database), [database]);
  const service = useMemo(() => new AcademicNotificationService(database), [database]);
  const [snapshot, setSnapshot] = useState<SettingsSnapshot>({ status: 'loading' });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setSnapshot({ status: 'loading' });
    try {
      const [preferences, history, permission] = await Promise.all([
        repository.getPreferences(),
        repository.getHistory(),
        getNotificationPermissionStatus(),
      ]);
      setSnapshot({ status: 'ready', preferences, history, permission });
      setErrorMessage(null);
    } catch (caught) {
      console.error('Failed to load notification settings.', caught);
      setSnapshot({
        status: 'error',
        message:
          caught instanceof Error ? caught.message : 'Notification settings could not be loaded.',
      });
    }
  }, [repository]);

  useFocusEffect(
    useCallback(() => {
      void loadSettings();
    }, [loadSettings])
  );

  const updatePreference = async (patch: Partial<NotificationPreferences>) => {
    if (snapshot.status !== 'ready') return;
    setErrorMessage(null);
    try {
      if (patch.enabled === true) {
        const granted = await requestNotificationPermission();
        if (!granted) {
          setSnapshot({ ...snapshot, permission: 'denied' });
          setErrorMessage(
            'Notification permission was not granted. You can enable it in device settings.'
          );
          return;
        }
      }

      const preferences = await repository.updatePreferences(patch);
      await service.synchronize();
      const permission = await getNotificationPermissionStatus();
      setSnapshot({ ...snapshot, preferences, permission });
    } catch (caught) {
      console.error('Failed to update notification preferences.', caught);
      setErrorMessage(
        caught instanceof Error
          ? caught.message
          : 'Notification settings could not be updated. Please try again.'
      );
    }
  };

  const updateIntervals = async (
    intervalsKey: 'examIntervals' | 'classIntervals' | 'deadlineIntervals',
    interval: number
  ) => {
    if (snapshot.status !== 'ready') return;
    const current = snapshot.preferences[intervalsKey];
    const intervals = current.includes(interval)
      ? current.filter((value) => value !== interval)
      : [...current, interval];
    if (intervals.length === 0) {
      setErrorMessage('Select at least one reminder time for this category.');
      return;
    }
    await updatePreference({ [intervalsKey]: intervals });
  };

  const markRead = async (item: NotificationHistoryItem) => {
    try {
      await repository.markRead(item.id);
      await loadSettings();
      router.push(item.destination as Href);
    } catch (caught) {
      Alert.alert(
        'Could not open notification',
        caught instanceof Error ? caught.message : 'Please try again.'
      );
    }
  };

  const markAllRead = async () => {
    try {
      await repository.markAllRead();
      await loadSettings();
    } catch (caught) {
      Alert.alert(
        'Could not update notifications',
        caught instanceof Error ? caught.message : 'Please try again.'
      );
    }
  };

  const deleteHistory = async (item: NotificationHistoryItem) => {
    try {
      await repository.deleteHistory(item.id);
      await loadSettings();
    } catch (caught) {
      Alert.alert(
        'Could not remove notification',
        caught instanceof Error ? caught.message : 'Please try again.'
      );
    }
  };

  const unreadCount =
    snapshot.status === 'ready'
      ? snapshot.history.filter((item) => item.readAt === null).length
      : 0;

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
            eyebrow="STAY INFORMED"
            title="Notifications"
            subtitle="Choose which academic reminders you want to receive."
          />

          {snapshot.status === 'loading' ? (
            <View accessibilityRole="progressbar" style={styles.loading}>
              <ActivityIndicator color={colors.primary} />
              <Text style={[styles.loadingText, { color: colors.textMuted }]}>
                Loading notification settings…
              </Text>
            </View>
          ) : snapshot.status === 'error' ? (
            <Card style={styles.messageCard}>
              <Text style={[styles.errorTitle, { color: colors.text }]}>
                Notification settings unavailable
              </Text>
              <Text style={[styles.errorMessage, { color: colors.textMuted }]}>
                {snapshot.message}
              </Text>
              <Button label="Try again" onPress={() => void loadSettings()} />
            </Card>
          ) : (
            <>
              <Card style={styles.preferencesCard}>
                <PreferenceRow
                  title="All academic reminders"
                  description={
                    snapshot.permission === 'denied'
                      ? 'Permission is off in device settings.'
                      : 'Enable or pause every academic reminder.'
                  }
                  enabled={snapshot.preferences.enabled}
                  disabled={snapshot.permission === 'denied' && !snapshot.preferences.enabled}
                  onToggle={(value) => void updatePreference({ enabled: value })}
                />
                {snapshot.permission !== 'granted' ? (
                  <Text style={[styles.permissionNote, { color: colors.textMuted }]}>
                    {snapshot.permission === 'denied'
                      ? 'Allow notifications in your device settings, then try enabling reminders again.'
                      : 'Your device will ask for notification permission when you enable reminders.'}
                  </Text>
                ) : null}
                {categoryConfig.map((category) => (
                  <View
                    key={category.category}
                    style={[styles.categoryBlock, { borderTopColor: colors.border }]}
                  >
                    <PreferenceRow
                      title={category.title}
                      description={category.description}
                      enabled={snapshot.preferences[category.enabledKey]}
                      disabled={!snapshot.preferences.enabled}
                      onToggle={(value) =>
                        void updatePreference({ [category.enabledKey]: value })
                      }
                    />
                    <Text style={[styles.intervalLabel, { color: colors.textMuted }]}>
                      Remind me
                    </Text>
                    <View style={styles.intervalOptions}>
                      {category.intervals.map((interval) => {
                        const selected = snapshot.preferences[category.intervalsKey].includes(
                          interval
                        );
                        return (
                          <Pressable
                            key={interval}
                            accessibilityRole="checkbox"
                            accessibilityState={{
                              checked: selected,
                              disabled: !snapshot.preferences.enabled,
                            }}
                            disabled={!snapshot.preferences.enabled}
                            onPress={() =>
                              void updateIntervals(category.intervalsKey, interval)
                            }
                            style={[
                              styles.intervalChip,
                              {
                                backgroundColor: selected
                                  ? colors.primarySoft
                                  : colors.surfaceSubtle,
                                borderColor: selected ? colors.primary : colors.border,
                                opacity: snapshot.preferences.enabled ? 1 : 0.5,
                              },
                            ]}
                          >
                            {selected ? <Check color={colors.primary} size={12} /> : null}
                            <Text
                              style={[
                                styles.intervalText,
                                { color: selected ? colors.primary : colors.textMuted },
                              ]}
                            >
                              {formatReminderInterval(interval)}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ))}
              </Card>
              {errorMessage ? (
                <Text accessibilityRole="alert" style={[styles.formError, { color: colors.danger }]}>
                  {errorMessage}
                </Text>
              ) : null}

              <View style={styles.historyHeader}>
                <View>
                  <Text style={[styles.sectionTitle, { color: colors.text }]}>
                    Notification history
                  </Text>
                  <Text style={[styles.historySubtitle, { color: colors.textMuted }]}>
                    {unreadCount} unread
                  </Text>
                </View>
                {unreadCount > 0 ? (
                  <Pressable accessibilityRole="button" onPress={() => void markAllRead()}>
                    <Text style={[styles.markAll, { color: colors.primary }]}>Mark all read</Text>
                  </Pressable>
                ) : null}
              </View>

              {snapshot.history.length === 0 ? (
                <Card style={styles.emptyCard}>
                  <EmptyState
                    icon={BellOff}
                    title="No notifications yet"
                    description="Received academic reminders will appear here."
                  />
                </Card>
              ) : (
                <View style={styles.historyList}>
                  {snapshot.history.map((item) => (
                    <HistoryCard
                      key={item.id}
                      item={item}
                      onOpen={() => void markRead(item)}
                      onDelete={() => void deleteHistory(item)}
                    />
                  ))}
                </View>
              )}
            </>
          )}
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

function PreferenceRow({
  title,
  description,
  enabled,
  disabled,
  onToggle,
}: {
  title: string;
  description: string;
  enabled: boolean;
  disabled?: boolean;
  onToggle: (value: boolean) => void;
}) {
  const colors = useThemeColors();
  return (
    <View style={styles.preferenceRow}>
      <View style={styles.preferenceCopy}>
        <Text style={[styles.preferenceTitle, { color: colors.text }]}>{title}</Text>
        <Text style={[styles.preferenceDescription, { color: colors.textMuted }]}>
          {description}
        </Text>
      </View>
      <Switch
        accessibilityLabel={title}
        accessibilityRole="switch"
        value={enabled}
        disabled={disabled}
        onValueChange={onToggle}
        trackColor={{ false: colors.border, true: colors.primarySoft }}
        thumbColor={enabled ? colors.primary : colors.surface}
      />
    </View>
  );
}

function HistoryCard({
  item,
  onOpen,
  onDelete,
}: {
  item: NotificationHistoryItem;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const colors = useThemeColors();
  const CategoryIcon =
    item.category === 'exam'
      ? CalendarClock
      : item.category === 'class'
        ? Clock3
        : ClipboardList;

  return (
    <Card
      style={{
        ...styles.historyCard,
        ...(item.readAt === null ? { borderColor: colors.primary } : {}),
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open notification: ${item.title}`}
        onPress={onOpen}
        style={styles.historyPressable}
      >
        <View style={[styles.historyIcon, { backgroundColor: colors.primarySoft }]}>
          <CategoryIcon color={colors.primary} size={17} />
        </View>
        <View style={styles.historyCopy}>
          <Text style={[styles.historyTitle, { color: colors.text }]}>{item.title}</Text>
          <Text style={[styles.historyBody, { color: colors.textMuted }]}>{item.body}</Text>
          <Text style={[styles.historyDate, { color: colors.textMuted }]}>
            {formatHistoryDate(item.receivedAt)}
          </Text>
        </View>
        {item.readAt === null ? (
          <View accessibilityLabel="Unread" style={[styles.unreadDot, { backgroundColor: colors.primary }]} />
        ) : null}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Remove notification: ${item.title}`}
        onPress={onDelete}
        style={styles.removeButton}
      >
        <Trash2 color={colors.textMuted} size={15} />
      </Pressable>
    </Card>
  );
}

function formatHistoryDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.xl, paddingBottom: spacing.xxxl },
  backButton: { alignSelf: 'flex-start', marginBottom: spacing.xl },
  backLabel: { fontSize: 14, fontWeight: '700' },
  loading: { minHeight: 180, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: spacing.md, fontSize: 13 },
  messageCard: { padding: spacing.lg },
  errorTitle: { fontSize: 16, fontWeight: '800' },
  errorMessage: { marginVertical: spacing.md, fontSize: 13, lineHeight: 19 },
  preferencesCard: { marginTop: spacing.xl, padding: spacing.lg },
  preferenceRow: { minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  preferenceCopy: { flex: 1 },
  preferenceTitle: { fontSize: 14, fontWeight: '800' },
  preferenceDescription: { marginTop: spacing.xs, fontSize: 11, lineHeight: 16 },
  permissionNote: { marginTop: spacing.xs, fontSize: 11, lineHeight: 16 },
  categoryBlock: { paddingTop: spacing.md, marginTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth },
  intervalLabel: { marginTop: spacing.xs, marginBottom: spacing.sm, fontSize: 11, fontWeight: '700' },
  intervalOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  intervalChip: { minHeight: 30, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: spacing.sm, borderWidth: 1, borderRadius: radii.pill },
  intervalText: { fontSize: 10, fontWeight: '700' },
  formError: { marginTop: spacing.sm, fontSize: 12, lineHeight: 18 },
  historyHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.xxl, marginBottom: spacing.md },
  sectionTitle: { fontSize: 17, fontWeight: '800' },
  historySubtitle: { marginTop: spacing.xs, fontSize: 11 },
  markAll: { fontSize: 12, fontWeight: '700' },
  emptyCard: { padding: spacing.md },
  historyList: { gap: spacing.sm },
  historyCard: { padding: spacing.md },
  historyPressable: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  historyIcon: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: radii.sm },
  historyCopy: { flex: 1 },
  historyTitle: { fontSize: 13, fontWeight: '800' },
  historyBody: { marginTop: spacing.xs, fontSize: 12, lineHeight: 17 },
  historyDate: { marginTop: spacing.xs, fontSize: 10 },
  unreadDot: { width: 7, height: 7, marginTop: 4, borderRadius: radii.pill },
  removeButton: { alignSelf: 'flex-end', padding: spacing.xs },
});
