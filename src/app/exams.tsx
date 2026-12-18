import { router, useFocusEffect } from 'expo-router';
import { CalendarDays, Clock3, MapPin, Pencil, Plus, Trash2 } from 'lucide-react-native';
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
import { EmptyState } from '@/components/ui/EmptyState';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { useDatabase } from '@/database/DatabaseProvider';
import { calculateDaysUntil } from '@/domain/dates';
import type { Exam } from '@/repositories/exam-repository';
import { ExamRepository } from '@/repositories/exam-repository';
import { synchronizeRemindersAfterChange } from '@/services/notification-service';
import type { Course } from '@/repositories/course-repository';
import { CourseRepository } from '@/repositories/course-repository';
import { radii, spacing } from '@/theme/colors';
import { useThemeColors } from '@/theme/use-theme-colors';

type ExamFilter = 'upcoming' | 'past';
type ExamSnapshot =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | {
      status: 'ready';
      upcoming: Exam[];
      past: Exam[];
      coursesById: Record<string, Course>;
    };

export default function ExamsScreen() {
  const database = useDatabase();
  const colors = useThemeColors();
  const examRepository = useMemo(() => new ExamRepository(database), [database]);
  const courseRepository = useMemo(() => new CourseRepository(database), [database]);
  const [filter, setFilter] = useState<ExamFilter>('upcoming');
  const [snapshot, setSnapshot] = useState<ExamSnapshot>({ status: 'loading' });
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadExams = useCallback(async () => {
    setSnapshot({ status: 'loading' });
    try {
      const [upcoming, past, activeCourses, archivedCourses] = await Promise.all([
        examRepository.getUpcoming(),
        examRepository.getPast(),
        courseRepository.getAllActive(),
        courseRepository.getAllArchived(),
      ]);
      const coursesById: Record<string, Course> = {};
      for (const course of [...activeCourses, ...archivedCourses]) {
        coursesById[course.id] = course;
      }
      setSnapshot({ status: 'ready', upcoming, past, coursesById });
    } catch (caught) {
      console.error('Failed to load exams.', caught);
      setSnapshot({
        status: 'error',
        message: caught instanceof Error ? caught.message : 'Exams could not be loaded.',
      });
    }
  }, [courseRepository, examRepository]);

  useFocusEffect(
    useCallback(() => {
      void loadExams();
    }, [loadExams])
  );

  const visibleExams =
    snapshot.status === 'ready'
      ? filter === 'upcoming'
        ? snapshot.upcoming
        : snapshot.past
      : [];

  const deleteExam = async (exam: Exam) => {
    setDeletingId(exam.id);
    try {
      const deleted = await examRepository.delete(exam.id);
      if (!deleted) throw new Error('This exam no longer exists.');
      const reminderError = await synchronizeRemindersAfterChange(database);
      await loadExams();
      Alert.alert(
        reminderError ? 'Exam deleted; reminders need attention' : 'Exam deleted',
        reminderError
          ? `${exam.title} was removed, but reminders could not be updated: ${reminderError}`
          : `${exam.title} was removed from your exams.`
      );
    } catch (caught) {
      Alert.alert(
        'Could not delete exam',
        caught instanceof Error ? caught.message : 'Please try again.'
      );
    } finally {
      setDeletingId(null);
    }
  };

  const confirmDelete = (exam: Exam) => {
    Alert.alert('Delete exam?', `${exam.title} will be permanently removed.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => void deleteExam(exam),
      },
    ]);
  };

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
            eyebrow="PLAN AHEAD"
            title="Exams"
            subtitle="Keep upcoming tests and past exam details together."
          />

          <Button
            label="Add exam"
            icon={Plus}
            onPress={() => router.push('/exam-form')}
            accessibilityHint="Opens the form to add an exam"
          />

          <View
            accessibilityRole="tablist"
            style={[styles.filterBar, { backgroundColor: colors.surfaceSubtle }]}
          >
            {([
              ['upcoming', 'Upcoming'],
              ['past', 'Past'],
            ] as const).map(([id, label]) => {
              const selected = filter === id;
              return (
                <Pressable
                  key={id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  onPress={() => setFilter(id)}
                  style={[styles.filterTab, selected && { backgroundColor: colors.surface }]}
                >
                  <Text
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

          {snapshot.status === 'loading' ? (
            <View accessibilityRole="progressbar" style={styles.loading}>
              <ActivityIndicator color={colors.primary} />
              <Text style={[styles.loadingText, { color: colors.textMuted }]}>Loading exams…</Text>
            </View>
          ) : snapshot.status === 'error' ? (
            <Card style={styles.messageCard}>
              <Text style={[styles.errorTitle, { color: colors.text }]}>Exams unavailable</Text>
              <Text style={[styles.errorMessage, { color: colors.textMuted }]}>
                {snapshot.message}
              </Text>
              <Button label="Try again" onPress={() => void loadExams()} />
            </Card>
          ) : visibleExams.length === 0 ? (
            <Card style={styles.emptyCard}>
              <EmptyState
                icon={CalendarDays}
                title={filter === 'upcoming' ? 'No upcoming exams' : 'No past exams'}
                description={
                  filter === 'upcoming'
                    ? 'Exams you add will appear here with their course and time.'
                    : 'Completed exam details will be kept here.'
                }
              />
            </Card>
          ) : (
            <View style={styles.examList}>
              <Text style={[styles.count, { color: colors.textMuted }]}>
                {visibleExams.length} {visibleExams.length === 1 ? 'exam' : 'exams'}
              </Text>
              {visibleExams.map((exam) => {
                const course = snapshot.coursesById[exam.courseId];
                const daysUntil = calculateDaysUntil(exam.startsAt);
                const isDeleting = deletingId === exam.id;
                return (
                  <Card key={exam.id} style={styles.examCard}>
                    <View style={styles.examHeading}>
                      <View style={styles.titleWrap}>
                        <Text style={[styles.examTitle, { color: colors.text }]}>{exam.title}</Text>
                        <Text style={[styles.courseName, { color: colors.textMuted }]}>
                          {course?.name ?? 'Course unavailable'}
                          {course?.archivedAt ? ' · Archived' : ''}
                        </Text>
                      </View>
                      {filter === 'upcoming' ? (
                        <View style={[styles.countdown, { backgroundColor: colors.primarySoft }]}>
                          <Text style={[styles.countdownText, { color: colors.primary }]}>
                            {daysUntil === 0 ? 'Today' : `${daysUntil}d`}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <View style={styles.detailRow}>
                      <CalendarDays color={colors.primary} size={15} />
                      <Text style={[styles.detailText, { color: colors.text }]}>
                        {formatExamDate(exam.startsAt)}
                      </Text>
                    </View>
                    <View style={styles.detailRow}>
                      <Clock3 color={colors.primary} size={15} />
                      <Text style={[styles.detailText, { color: colors.text }]}>
                        {formatExamTime(exam.startsAt)}
                        {exam.endsAt ? ` – ${formatExamTime(exam.endsAt)}` : ' · End time not set'}
                      </Text>
                    </View>
                    {exam.location ? (
                      <View style={styles.detailRow}>
                        <MapPin color={colors.textMuted} size={15} />
                        <Text style={[styles.detailText, { color: colors.textMuted }]}>
                          {exam.location}
                        </Text>
                      </View>
                    ) : null}
                    {exam.notes ? (
                      <Text style={[styles.notes, { color: colors.textMuted }]}>{exam.notes}</Text>
                    ) : null}
                    <View style={styles.actions}>
                      <View style={styles.actionButton}>
                        <Button
                          label="Edit"
                          icon={Pencil}
                          variant="secondary"
                          disabled={isDeleting}
                          onPress={() =>
                            router.push({ pathname: '/exam-form', params: { id: exam.id } })
                          }
                        />
                      </View>
                      <View style={styles.actionButton}>
                        <Button
                          label="Delete"
                          icon={Trash2}
                          variant="danger"
                          disabled={isDeleting}
                          loading={isDeleting}
                          onPress={() => confirmDelete(exam)}
                        />
                      </View>
                    </View>
                  </Card>
                );
              })}
            </View>
          )}
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

function formatExamDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(value));
}

function formatExamTime(value: string) {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(
    new Date(value)
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.xl, paddingTop: spacing.xl, paddingBottom: spacing.xxxl },
  backButton: { alignSelf: 'flex-start', marginBottom: spacing.xl },
  backLabel: { fontSize: 14, fontWeight: '700' },
  filterBar: {
    flexDirection: 'row',
    padding: 4,
    marginTop: spacing.xl,
    marginBottom: spacing.lg,
    borderRadius: radii.sm,
  },
  filterTab: {
    flex: 1,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm - 3,
  },
  filterLabel: { fontSize: 13, fontWeight: '700' },
  loading: { minHeight: 180, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: spacing.md, fontSize: 13 },
  messageCard: { padding: spacing.lg },
  errorTitle: { fontSize: 16, fontWeight: '800' },
  errorMessage: { marginVertical: spacing.md, fontSize: 13, lineHeight: 19 },
  emptyCard: { marginTop: spacing.xs },
  examList: { gap: spacing.md },
  count: { marginBottom: spacing.xs, fontSize: 12, fontWeight: '700' },
  examCard: { padding: spacing.lg },
  examHeading: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: spacing.md },
  titleWrap: { flex: 1, marginRight: spacing.sm },
  examTitle: { fontSize: 16, lineHeight: 22, fontWeight: '800' },
  courseName: { marginTop: spacing.xs, fontSize: 12 },
  countdown: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radii.pill },
  countdownText: { fontSize: 11, fontWeight: '800' },
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm },
  detailText: { flex: 1, fontSize: 13, fontWeight: '600' },
  notes: { marginTop: spacing.md, fontSize: 13, lineHeight: 19 },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  actionButton: { flex: 1 },
});
