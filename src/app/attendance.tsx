import { router, useFocusEffect } from 'expo-router';
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  ClipboardCheck,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react-native';
import { useCallback, useMemo, useRef, useState } from 'react';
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
import { EmptyState } from '@/components/ui/EmptyState';
import { InputField } from '@/components/ui/InputField';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import {
  ATTENDANCE_THRESHOLDS,
  type AttendanceStatus,
} from '@/domain/attendance';
import { useDatabase } from '@/database/DatabaseProvider';
import {
  AttendanceRepository,
  type AttendanceRecord,
} from '@/repositories/attendance-repository';
import { radii, spacing } from '@/theme/colors';
import { useThemeColors } from '@/theme/use-theme-colors';

type AttendanceSnapshot =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | {
      status: 'ready';
      records: AttendanceRecord[];
      courses: Awaited<ReturnType<AttendanceRepository['getCourseSummaries']>>;
      summary: Awaited<ReturnType<AttendanceRepository['getOverallSummary']>>;
    };

type AttendanceFilter = 'ALL' | AttendanceStatus;

const filters: { id: AttendanceFilter; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'PRESENT', label: 'Present' },
  { id: 'ABSENT', label: 'Absent' },
  { id: 'LATE', label: 'Late' },
  { id: 'EXCUSED', label: 'Excused' },
];

export default function AttendanceScreen() {
  const database = useDatabase();
  const colors = useThemeColors();
  const repository = useMemo(() => new AttendanceRepository(database), [database]);
  const [snapshot, setSnapshot] = useState<AttendanceSnapshot>({ status: 'loading' });
  const [selectedFilter, setSelectedFilter] = useState<AttendanceFilter>('ALL');
  const [searchText, setSearchText] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const loadRequestId = useRef(0);

  const loadAttendance = useCallback(async () => {
    const requestId = ++loadRequestId.current;
    setSnapshot({ status: 'loading' });
    try {
      const overview = await repository.getOverview();
      if (loadRequestId.current === requestId) {
        setSnapshot({
          status: 'ready',
          records: overview.records,
          courses: overview.courses,
          summary: overview.summary,
        });
      }
    } catch (caught) {
      console.error('Failed to load attendance records.', caught);
      if (loadRequestId.current === requestId) {
        setSnapshot({
          status: 'error',
          message:
            caught instanceof Error ? caught.message : 'Attendance records could not be loaded.',
        });
      }
    }
  }, [repository]);

  useFocusEffect(
    useCallback(() => {
      void loadAttendance();
      return () => {
        loadRequestId.current += 1;
      };
    }, [loadAttendance])
  );

  const normalizedSearch = searchText.trim().toLocaleLowerCase();
  const visibleCourses = useMemo(() => {
    if (snapshot.status !== 'ready') return [];
    return snapshot.courses.filter((course) =>
      course.courseName.toLocaleLowerCase().includes(normalizedSearch)
    );
  }, [normalizedSearch, snapshot]);

  const visibleRecords = useMemo(() => {
    if (snapshot.status !== 'ready') return [];
    return snapshot.records.filter(
      (record) =>
        (selectedFilter === 'ALL' || record.status === selectedFilter) &&
        record.courseName.toLocaleLowerCase().includes(normalizedSearch)
    );
  }, [normalizedSearch, selectedFilter, snapshot]);

  const groupedRecords = useMemo(() => groupRecordsByDate(visibleRecords), [visibleRecords]);

  const deleteRecord = async (record: AttendanceRecord) => {
    setDeletingId(record.id);
    try {
      const deleted = await repository.delete(record.id);
      if (!deleted) throw new Error('This attendance record no longer exists.');
      await loadAttendance();
      Alert.alert('Attendance deleted', `The ${record.courseName} record was removed.`);
    } catch (caught) {
      Alert.alert(
        'Could not delete attendance',
        caught instanceof Error ? caught.message : 'Please try again.'
      );
    } finally {
      setDeletingId(null);
    }
  };

  const confirmDelete = (record: AttendanceRecord) => {
    Alert.alert(
      'Delete attendance record?',
      `${record.courseName} on ${formatDate(record.sessionDate)} will be permanently removed.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => void deleteRecord(record),
        },
      ]
    );
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Animated.View entering={FadeInDown.duration(350)}>
          <ScreenHeader
            eyebrow="YOUR LEARNING HABITS"
            title="Attendance"
            subtitle="Keep a clear record of the classes you attend."
          />
          <Button
            label="Add attendance"
            icon={Plus}
            onPress={() => router.push('/attendance-form')}
            accessibilityHint="Opens the form to record a class attendance"
          />

          {snapshot.status === 'loading' ? (
            <View accessibilityRole="progressbar" style={styles.loading}>
              <ActivityIndicator color={colors.primary} />
              <Text style={[styles.loadingText, { color: colors.textMuted }]}>
                Loading attendance…
              </Text>
            </View>
          ) : snapshot.status === 'error' ? (
            <Card style={styles.messageCard}>
              <Text style={[styles.errorTitle, { color: colors.text }]}>Attendance unavailable</Text>
              <Text style={[styles.errorMessage, { color: colors.textMuted }]}>
                {snapshot.message}
              </Text>
              <Button label="Try again" onPress={() => void loadAttendance()} />
            </Card>
          ) : snapshot.records.length === 0 ? (
            <Card style={styles.emptyCard}>
              <EmptyState
                icon={ClipboardCheck}
                title="No attendance recorded"
                description="Record a class session to see your attendance history and course summaries."
              />
            </Card>
          ) : (
            <>
              <Card style={styles.summaryCard}>
                <View style={styles.summaryHeading}>
                  <View style={[styles.summaryIcon, { backgroundColor: colors.primarySoft }]}>
                    <CheckCircle2 color={colors.primary} size={20} />
                  </View>
                  <View style={styles.summaryHeadingText}>
                    <Text style={[styles.summaryEyebrow, { color: colors.textMuted }]}>
                      OVERALL ATTENDANCE
                    </Text>
                    <Text style={[styles.summaryValue, { color: colors.text }]}>
                      {formatPercentage(snapshot.summary.attendancePercentage)}
                    </Text>
                  </View>
                  <Text style={[styles.courseCount, { color: colors.textMuted }]}>
                    {snapshot.summary.coursesWithRecords}{' '}
                    {snapshot.summary.coursesWithRecords === 1 ? 'course' : 'courses'}
                  </Text>
                </View>
                {snapshot.summary.attendancePercentage !== null ? (
                  <View
                    accessibilityLabel={`Overall attendance ${formatPercentage(snapshot.summary.attendancePercentage)}`}
                    style={[styles.progressTrack, { backgroundColor: colors.surfaceSubtle }]}
                  >
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${Math.min(snapshot.summary.attendancePercentage, 100)}%`,
                          backgroundColor: colors.primary,
                        },
                      ]}
                    />
                  </View>
                ) : (
                  <Text style={[styles.unavailableHint, { color: colors.textMuted }]}>
                    No sessions are currently included in the percentage.
                  </Text>
                )}
                <View style={[styles.summaryStats, { borderTopColor: colors.border }]}>
                  <SummaryStat
                    label="SESSIONS"
                    value={snapshot.summary.totalRecordedSessions}
                    colors={colors}
                  />
                  <SummaryStat
                    label="ATTENDED"
                    value={snapshot.summary.attendedSessions}
                    colors={colors}
                  />
                  <SummaryStat
                    label="ABSENT"
                    value={snapshot.summary.absentSessions}
                    colors={colors}
                  />
                  <SummaryStat
                    label="LATE"
                    value={snapshot.summary.lateSessions}
                    colors={colors}
                  />
                  <SummaryStat
                    label="EXCUSED"
                    value={snapshot.summary.excusedSessions}
                    colors={colors}
                  />
                </View>
                <Text style={[styles.policyNote, { color: colors.textMuted }]}>
                  The {ATTENDANCE_THRESHOLDS.warning}% reminder is an app default, not official
                  university policy; a low rate may need improvement.
                </Text>
              </Card>

              <Text style={[styles.sectionTitle, { color: colors.text }]}>Course attendance</Text>
              <View style={styles.courseList}>
                {visibleCourses.map((course) => (
                  <CourseAttendanceCard key={course.courseId} course={course} />
                ))}
                {visibleCourses.length === 0 ? (
                  <Text style={[styles.noCourses, { color: colors.textMuted }]}>
                    No courses match your search.
                  </Text>
                ) : null}
              </View>

              <View style={styles.historyHeading}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Attendance history</Text>
                <Text style={[styles.historyCount, { color: colors.textMuted }]}>
                  {visibleRecords.length}
                </Text>
              </View>
              <InputField
                accessibilityLabel="Search attendance courses"
                placeholder="Search courses"
                value={searchText}
                onChangeText={setSearchText}
                icon
                autoCapitalize="none"
                returnKeyType="search"
              />

              <View
                accessibilityRole="tablist"
                style={[styles.filterBar, { backgroundColor: colors.surfaceSubtle }]}
              >
                {filters.map(({ id, label }) => {
                  const selected = selectedFilter === id;
                  return (
                    <Pressable
                      key={id}
                      accessibilityRole="tab"
                      accessibilityState={{ selected }}
                      onPress={() => setSelectedFilter(id)}
                      style={[styles.filterTab, selected && { backgroundColor: colors.surface }]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.filterLabel,
                          { color: selected ? colors.primary : colors.textMuted },
                        ]}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {groupedRecords.length === 0 ? (
                <Card style={styles.filteredEmpty}>
                  <EmptyState
                    icon={Search}
                    title="No matching records"
                    description="Try another course search or attendance filter."
                    compact
                  />
                </Card>
              ) : (
                groupedRecords.map((group) => (
                  <View key={group.date} style={styles.dateGroup}>
                    <Text style={[styles.dateHeading, { color: colors.textMuted }]}>
                      {formatDate(group.date)}
                    </Text>
                    {group.records.map((record) => (
                      <AttendanceHistoryCard
                        key={record.id}
                        record={record}
                        deleting={deletingId === record.id}
                        onEdit={() =>
                          router.push({
                            pathname: '/attendance-form',
                            params: { id: record.id },
                          })
                        }
                        onDelete={() => confirmDelete(record)}
                      />
                    ))}
                  </View>
                ))
              )}
            </>
          )}
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

function SummaryStat({
  label,
  value,
  colors,
}: {
  label: string;
  value: number;
  colors: ReturnType<typeof useThemeColors>;
}) {
  return (
    <View style={styles.summaryStat}>
      <Text style={[styles.summaryStatValue, { color: colors.text }]}>{value}</Text>
      <Text style={[styles.summaryStatLabel, { color: colors.textMuted }]}>{label}</Text>
    </View>
  );
}

function CourseAttendanceCard({
  course,
}: {
  course: Awaited<ReturnType<AttendanceRepository['getCourseSummaries']>>[number];
}) {
  const colors = useThemeColors();
  const levelColor =
    course.level === 'critical'
      ? colors.danger
      : course.level === 'warning'
        ? colors.warning
        : colors.success;
  const levelLabel =
    course.level === 'normal'
      ? 'On track'
      : course.level === 'critical'
        ? 'Critically low'
        : course.level === 'warning'
          ? `Below ${ATTENDANCE_THRESHOLDS.warning}%`
          : null;
  const LevelIcon = course.level === 'normal' ? CheckCircle2 : AlertCircle;

  return (
    <Card style={styles.courseCard}>
      <View style={styles.courseHeader}>
        <Text style={[styles.courseName, { color: colors.text }]}>{course.courseName}</Text>
        <View style={styles.coursePercentageWrap}>
          <Text style={[styles.coursePercentage, { color: course.level === 'normal' ? colors.primary : levelColor }]}>
            {formatPercentage(course.attendancePercentage)}
          </Text>
          {levelLabel ? (
            <View style={[styles.warningBadge, { backgroundColor: `${levelColor}1A` }]}>
              <LevelIcon color={levelColor} size={13} />
              <Text style={[styles.warningText, { color: levelColor }]}>{levelLabel}</Text>
            </View>
          ) : null}
        </View>
      </View>
      {course.attendancePercentage !== null ? (
        <View style={[styles.progressTrack, { backgroundColor: colors.surfaceSubtle }]}>
          <View
            style={[
              styles.progressFill,
              {
                width: `${Math.min(course.attendancePercentage, 100)}%`,
                backgroundColor: levelColor,
              },
            ]}
          />
        </View>
      ) : (
        <Text style={[styles.unavailableHint, { color: colors.textMuted }]}>
          No eligible sessions for a percentage.
        </Text>
      )}
      <Text style={[styles.courseCounts, { color: colors.textMuted }]}>
        Present {course.presentSessions} · Absent {course.absentSessions} · Late{' '}
        {course.lateSessions} · Excused {course.excusedSessions}
      </Text>
    </Card>
  );
}

function AttendanceHistoryCard({
  record,
  deleting,
  onEdit,
  onDelete,
}: {
  record: AttendanceRecord;
  deleting: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const colors = useThemeColors();
  const statusColor = getStatusColor(record.status, colors);

  return (
    <Card style={styles.historyCard}>
      <View style={styles.recordHeader}>
        <View style={styles.recordTitleWrap}>
          <Text style={[styles.recordCourse, { color: colors.text }]}>{record.courseName}</Text>
          <View style={styles.recordTime}>
            <Clock3 color={colors.textMuted} size={13} />
            <Text style={[styles.recordTimeText, { color: colors.textMuted }]}>
              {formatSessionTime(record.sessionStartTime, record.sessionEndTime)}
            </Text>
          </View>
        </View>
        <View style={[styles.statusBadge, { backgroundColor: `${statusColor}1A` }]}>
          <Text style={[styles.statusText, { color: statusColor }]}>{formatStatus(record.status)}</Text>
        </View>
      </View>
      {record.notes ? (
        <Text style={[styles.recordNotes, { color: colors.textMuted }]}>{record.notes}</Text>
      ) : null}
      <View style={styles.recordActions}>
        <View style={styles.actionButton}>
          <Button
            label="Edit"
            icon={Pencil}
            variant="secondary"
            disabled={deleting}
            onPress={onEdit}
          />
        </View>
        <View style={styles.actionButton}>
          <Button
            label="Delete"
            icon={Trash2}
            variant="danger"
            disabled={deleting}
            loading={deleting}
            onPress={onDelete}
          />
        </View>
      </View>
    </Card>
  );
}

function getStatusColor(
  status: AttendanceStatus,
  colors: ReturnType<typeof useThemeColors>
): string {
  if (status === 'PRESENT') return colors.success;
  if (status === 'ABSENT') return colors.danger;
  if (status === 'LATE') return colors.warning;
  return colors.primary;
}

function formatStatus(status: AttendanceStatus): string {
  return status.charAt(0) + status.slice(1).toLowerCase();
}

function formatPercentage(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(1)}%`;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(`${value}T12:00:00`));
}

function formatSessionTime(start: string | null, end: string | null): string {
  if (start === null) {
    if (end === null) return 'Time not recorded';
    return `Ends ${formatTime(end)}`;
  }
  if (end === null) return `Starts ${formatTime(start)}`;
  return `${formatTime(start)} – ${formatTime(end)}`;
}

function formatTime(value: string): string {
  const [hour, minute] = value.split(':').map(Number);
  const date = new Date();
  date.setHours(hour ?? 0, minute ?? 0, 0, 0);
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
}

function groupRecordsByDate(records: AttendanceRecord[]) {
  const groups = new Map<string, AttendanceRecord[]>();
  for (const record of records) {
    const group = groups.get(record.sessionDate);
    if (group) group.push(record);
    else groups.set(record.sessionDate, [record]);
  }
  return [...groups.entries()].map(([date, grouped]) => ({ date, records: grouped }));
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.xl, paddingBottom: spacing.xxxl },
  loading: { minHeight: 180, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: spacing.md, fontSize: 13 },
  messageCard: { padding: spacing.lg, marginTop: spacing.xl },
  errorTitle: { fontSize: 16, fontWeight: '800' },
  errorMessage: { marginVertical: spacing.md, fontSize: 13, lineHeight: 19 },
  emptyCard: { marginTop: spacing.xl },
  summaryCard: { marginTop: spacing.xl, marginBottom: spacing.xxl, padding: spacing.lg },
  summaryHeading: { flexDirection: 'row', alignItems: 'center' },
  summaryIcon: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm,
    marginRight: spacing.md,
  },
  summaryHeadingText: { flex: 1 },
  summaryEyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  summaryValue: { marginTop: 2, fontSize: 25, lineHeight: 31, fontWeight: '800' },
  courseCount: { fontSize: 11, fontWeight: '700' },
  progressTrack: { height: 7, borderRadius: radii.pill, marginTop: spacing.md, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: radii.pill },
  unavailableHint: { marginTop: spacing.sm, fontSize: 11, lineHeight: 16 },
  summaryStats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingTop: spacing.md,
    marginTop: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  summaryStat: { width: '33.333%', alignItems: 'center', paddingVertical: spacing.xs },
  summaryStatValue: { fontSize: 16, fontWeight: '800' },
  summaryStatLabel: { marginTop: spacing.xs, fontSize: 9, fontWeight: '800', letterSpacing: 0.45 },
  policyNote: { marginTop: spacing.md, fontSize: 10, lineHeight: 15 },
  sectionTitle: { fontSize: 17, fontWeight: '800', letterSpacing: -0.2 },
  courseList: { gap: spacing.sm, marginTop: spacing.md, marginBottom: spacing.xxl },
  courseCard: { padding: spacing.lg },
  courseHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
  courseName: { flex: 1, fontSize: 14, fontWeight: '800' },
  coursePercentageWrap: { alignItems: 'flex-end' },
  coursePercentage: { fontSize: 17, fontWeight: '800' },
  warningBadge: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.xs, paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radii.pill },
  warningText: { fontSize: 10, fontWeight: '800' },
  courseCounts: { marginTop: spacing.sm, fontSize: 11, lineHeight: 16 },
  noCourses: { paddingVertical: spacing.md, fontSize: 13 },
  historyHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md },
  historyCount: { fontSize: 12, fontWeight: '700' },
  filterBar: { flexDirection: 'row', padding: spacing.xs, marginTop: spacing.md, marginBottom: spacing.lg, borderRadius: radii.sm },
  filterTab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 34, paddingHorizontal: spacing.xs, borderRadius: radii.sm },
  filterLabel: { fontSize: 10, fontWeight: '700' },
  dateGroup: { marginBottom: spacing.lg },
  dateHeading: { marginBottom: spacing.sm, fontSize: 12, fontWeight: '800', letterSpacing: 0.5 },
  historyCard: { padding: spacing.md, marginBottom: spacing.sm },
  recordHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
  recordTitleWrap: { flex: 1 },
  recordCourse: { fontSize: 14, fontWeight: '800' },
  recordTime: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.xs },
  recordTimeText: { fontSize: 11 },
  statusBadge: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radii.pill },
  statusText: { fontSize: 10, fontWeight: '800' },
  recordNotes: { marginTop: spacing.sm, fontSize: 12, lineHeight: 17 },
  recordActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  actionButton: { flex: 1 },
  filteredEmpty: { padding: spacing.md },
});
