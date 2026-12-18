import { router, useFocusEffect } from 'expo-router';
import {
  CalendarDays,
  GraduationCap,
  Pencil,
  Plus,
  Trash2,
  TrendingUp,
} from 'lucide-react-native';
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
import { calculateAssessmentPercentage } from '@/domain/grade-calculations';
import { GradeRepository, type GradeEntry } from '@/repositories/grade-repository';
import { radii, spacing } from '@/theme/colors';
import { useThemeColors } from '@/theme/use-theme-colors';

type GradesSnapshot =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | {
      status: 'ready';
      entries: GradeEntry[];
      summary: Awaited<ReturnType<GradeRepository['getOverview']>>['summary'];
    };

export default function GradesScreen() {
  const database = useDatabase();
  const colors = useThemeColors();
  const repository = useMemo(() => new GradeRepository(database), [database]);
  const [snapshot, setSnapshot] = useState<GradesSnapshot>({ status: 'loading' });
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadGrades = useCallback(async () => {
    setSnapshot({ status: 'loading' });
    try {
      const overview = await repository.getOverview();
      setSnapshot({ status: 'ready', entries: overview.entries, summary: overview.summary });
    } catch (caught) {
      console.error('Failed to load grades.', caught);
      setSnapshot({
        status: 'error',
        message: caught instanceof Error ? caught.message : 'Grade records could not be loaded.',
      });
    }
  }, [repository]);

  useFocusEffect(
    useCallback(() => {
      void loadGrades();
    }, [loadGrades])
  );

  const assessmentGroups = useMemo(() => {
    if (snapshot.status !== 'ready') return [];
    const groups = new Map<string, { courseName: string; entries: GradeEntry[] }>();
    for (const entry of snapshot.entries) {
      const group = groups.get(entry.courseId);
      if (group) group.entries.push(entry);
      else groups.set(entry.courseId, { courseName: entry.courseNameSnapshot, entries: [entry] });
    }
    return [...groups.values()];
  }, [snapshot]);

  const deleteGrade = async (entry: GradeEntry) => {
    setDeletingId(entry.id);
    try {
      const deleted = await repository.delete(entry.id);
      if (!deleted) throw new Error('This grade record no longer exists.');
      await loadGrades();
    } catch (caught) {
      Alert.alert(
        'Could not delete grade',
        caught instanceof Error ? caught.message : 'Please try again.'
      );
    } finally {
      setDeletingId(null);
    }
  };

  const confirmDelete = (entry: GradeEntry) => {
    Alert.alert('Delete grade?', `${entry.title} will be permanently removed.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => void deleteGrade(entry),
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
            eyebrow="ACADEMIC PERFORMANCE"
            title="Grades"
            subtitle="Track assessment results and your estimated GPA."
          />
          <Button
            label="Add grade"
            icon={Plus}
            onPress={() => router.push('/grade-form')}
            accessibilityHint="Opens the form to record an assessment grade"
          />

          {snapshot.status === 'loading' ? (
            <View accessibilityRole="progressbar" style={styles.loading}>
              <ActivityIndicator color={colors.primary} />
              <Text style={[styles.loadingText, { color: colors.textMuted }]}>Loading grades…</Text>
            </View>
          ) : snapshot.status === 'error' ? (
            <Card style={styles.messageCard}>
              <Text style={[styles.errorTitle, { color: colors.text }]}>Grades unavailable</Text>
              <Text style={[styles.errorMessage, { color: colors.textMuted }]}>
                {snapshot.message}
              </Text>
              <Button label="Try again" onPress={() => void loadGrades()} />
            </Card>
          ) : snapshot.entries.length === 0 ? (
            <Card style={styles.emptyCard}>
              <EmptyState
                icon={GraduationCap}
                title="No grades recorded"
                description="Add an assessment result to see course performance and your GPA estimate."
              />
            </Card>
          ) : (
            <>
              <Card style={styles.summaryCard}>
                <View style={styles.summaryHeading}>
                  <View style={[styles.summaryIcon, { backgroundColor: colors.primarySoft }]}>
                    <TrendingUp color={colors.primary} size={19} />
                  </View>
                  <View style={styles.summaryTitleWrap}>
                    <Text style={[styles.summaryEyebrow, { color: colors.textMuted }]}>
                      ESTIMATED OVERALL GPA
                    </Text>
                    <Text style={[styles.summaryGpa, { color: colors.text }]}>
                      {snapshot.summary.overallGpa === null
                        ? '—'
                        : `${snapshot.summary.overallGpa.toFixed(2)} / 4.00`}
                    </Text>
                  </View>
                </View>
                <View style={[styles.summaryStats, { borderTopColor: colors.border }]}>
                  <SummaryStat
                    label="COURSES"
                    value={String(snapshot.summary.courseCount)}
                    colors={colors}
                  />
                  <SummaryStat
                    label="ASSESSMENTS"
                    value={String(snapshot.summary.assessmentCount)}
                    colors={colors}
                  />
                  <SummaryStat
                    label="OVERALL"
                    value={
                      snapshot.summary.overallPercentage === null
                        ? '—'
                        : `${snapshot.summary.overallPercentage.toFixed(1)}%`
                    }
                    colors={colors}
                  />
                </View>
                <Text style={[styles.disclaimer, { color: colors.textMuted }]}>
                  Estimate using the default percentage-based 4.0 scale; your institution may use a
                  different policy.
                </Text>
                {snapshot.summary.bestCourse || snapshot.summary.lowestCourse ? (
                  <View style={styles.highlights}>
                    {snapshot.summary.bestCourse ? (
                      <Text style={[styles.highlightText, { color: colors.success }]}>
                        Best: {snapshot.summary.bestCourse.courseName} ·{' '}
                        {snapshot.summary.bestCourse.percentage?.toFixed(1)}%
                      </Text>
                    ) : null}
                    {snapshot.summary.lowestCourse ? (
                      <Text style={[styles.highlightText, { color: colors.textMuted }]}>
                        Lowest: {snapshot.summary.lowestCourse.courseName} ·{' '}
                        {snapshot.summary.lowestCourse.percentage?.toFixed(1)}%
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </Card>

              <Text style={[styles.sectionTitle, { color: colors.text }]}>Course performance</Text>
              <View style={styles.courseResults}>
                {snapshot.summary.courses.map((course, index) => (
                  <Card key={`${course.courseId}-${course.semesterId ?? 'no-semester'}-${index}`}>
                    <View style={styles.courseResultHeader}>
                      <View style={styles.courseResultTitleWrap}>
                        <Text style={[styles.courseResultTitle, { color: colors.text }]}>
                          {course.courseName}
                        </Text>
                        <Text style={[styles.courseResultMeta, { color: colors.textMuted }]}>
                          {course.credits > 0 ? `${course.credits} credits` : 'No GPA credit hours'}
                          {course.assessmentCount > 0
                            ? ` · ${course.assessmentCount} ${course.assessmentCount === 1 ? 'assessment' : 'assessments'}`
                            : ' · Saved grade'}
                        </Text>
                      </View>
                      <Text style={[styles.courseResultGrade, { color: colors.primary }]}>
                        {course.letterGrade ?? '—'}
                      </Text>
                    </View>
                    {course.percentage !== null ? (
                      <>
                        <View style={[styles.progressTrack, { backgroundColor: colors.surfaceSubtle }]}>
                          <View
                            style={[
                              styles.progressFill,
                              {
                                width: `${course.percentage}%`,
                                backgroundColor: colors.primary,
                              },
                            ]}
                          />
                        </View>
                        <View style={styles.resultValueRow}>
                          <Text style={[styles.resultValue, { color: colors.text }]}>
                            {course.percentage.toFixed(1)}%
                          </Text>
                          <Text style={[styles.resultValue, { color: colors.textMuted }]}>
                            {course.gradePoints === null
                              ? 'GPA unavailable'
                              : `${course.gradePoints.toFixed(1)} points`}
                          </Text>
                        </View>
                      </>
                    ) : (
                      <Text style={[styles.legacyHint, { color: colors.textMuted }]}>
                        This saved grade predates assessment score tracking; no percentage is
                        inferred.
                      </Text>
                    )}
                  </Card>
                ))}
              </View>

              <Text style={[styles.sectionTitle, styles.assessmentsTitle, { color: colors.text }]}>
                Assessments
              </Text>
              {assessmentGroups.map((group) => (
                <View key={group.entries[0]?.courseId} style={styles.assessmentGroup}>
                  <Text style={[styles.groupTitle, { color: colors.textMuted }]}>
                    {group.courseName}
                  </Text>
                  {group.entries.map((entry) => {
                    const percentage =
                      entry.score !== null && entry.maxScore !== null
                        ? calculateAssessmentPercentage(entry.score, entry.maxScore)
                        : null;
                    const deleting = deletingId === entry.id;
                    return (
                      <Card key={entry.id} style={styles.assessmentCard}>
                        <View style={styles.assessmentHeading}>
                          <View style={styles.assessmentTitleWrap}>
                            <Text style={[styles.assessmentTitle, { color: colors.text }]}>
                              {entry.title}
                            </Text>
                            <View style={styles.assessmentDateRow}>
                              <CalendarDays color={colors.textMuted} size={13} />
                              <Text style={[styles.assessmentDate, { color: colors.textMuted }]}>
                                {entry.assessmentDate
                                  ? formatAssessmentDate(entry.assessmentDate)
                                  : 'Saved grade · date unavailable'}
                              </Text>
                            </View>
                          </View>
                          <View style={styles.assessmentGradeWrap}>
                            <Text style={[styles.assessmentLetter, { color: colors.primary }]}>
                              {entry.grade}
                            </Text>
                            <Text style={[styles.assessmentPercent, { color: colors.textMuted }]}>
                              {percentage === null
                                ? '—'
                                : `${percentage.toFixed(1)}%`}
                            </Text>
                          </View>
                        </View>
                        {entry.score !== null && entry.maxScore !== null ? (
                          <Text style={[styles.scoreText, { color: colors.textMuted }]}>
                            {entry.score} / {entry.maxScore}
                          </Text>
                        ) : (
                          <Text style={[styles.legacyHint, { color: colors.textMuted }]}>
                            Legacy grade entry; assessment scores were not saved.
                          </Text>
                        )}
                        {entry.notes ? (
                          <Text style={[styles.notes, { color: colors.textMuted }]}>
                            {entry.notes}
                          </Text>
                        ) : null}
                        <View style={styles.actions}>
                          <View style={styles.actionButton}>
                            <Button
                              label="Edit"
                              icon={Pencil}
                              variant="secondary"
                              disabled={deleting}
                              onPress={() =>
                                router.push({
                                  pathname: '/grade-form',
                                  params: { id: entry.id },
                                })
                              }
                            />
                          </View>
                          <View style={styles.actionButton}>
                            <Button
                              label="Delete"
                              icon={Trash2}
                              variant="danger"
                              disabled={deleting}
                              loading={deleting}
                              onPress={() => confirmDelete(entry)}
                            />
                          </View>
                        </View>
                      </Card>
                    );
                  })}
                </View>
              ))}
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
  value: string;
  colors: ReturnType<typeof useThemeColors>;
}) {
  return (
    <View style={styles.summaryStat}>
      <Text style={[styles.summaryStatValue, { color: colors.text }]}>{value}</Text>
      <Text style={[styles.summaryStatLabel, { color: colors.textMuted }]}>{label}</Text>
    </View>
  );
}

function formatAssessmentDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(`${value}T00:00:00`));
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.xl, paddingBottom: spacing.xxxl },
  backButton: { alignSelf: 'flex-start', marginBottom: spacing.xl },
  backLabel: { fontSize: 14, fontWeight: '700' },
  loading: { minHeight: 180, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: spacing.md, fontSize: 13 },
  messageCard: { padding: spacing.lg, marginTop: spacing.xl },
  errorTitle: { fontSize: 16, fontWeight: '800' },
  errorMessage: { marginVertical: spacing.md, fontSize: 13, lineHeight: 19 },
  emptyCard: { marginTop: spacing.sm },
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
  summaryTitleWrap: { flex: 1 },
  summaryEyebrow: { fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  summaryGpa: { marginTop: 2, fontSize: 25, lineHeight: 31, fontWeight: '800' },
  summaryStats: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: spacing.md,
    marginTop: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  summaryStat: { flex: 1, alignItems: 'center' },
  summaryStatValue: { fontSize: 16, fontWeight: '800' },
  summaryStatLabel: { marginTop: spacing.xs, fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  disclaimer: { marginTop: spacing.md, fontSize: 11, lineHeight: 16 },
  highlights: { gap: spacing.xs, marginTop: spacing.md },
  highlightText: { fontSize: 12, fontWeight: '700' },
  sectionTitle: { marginBottom: spacing.md, fontSize: 17, fontWeight: '800' },
  courseResults: { gap: spacing.sm, marginBottom: spacing.xxl },
  courseResultHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  courseResultTitleWrap: { flex: 1, marginRight: spacing.md },
  courseResultTitle: { fontSize: 14, fontWeight: '800' },
  courseResultMeta: { marginTop: spacing.xs, fontSize: 11 },
  courseResultGrade: { fontSize: 18, fontWeight: '800' },
  progressTrack: { height: 7, borderRadius: radii.pill, marginTop: spacing.md, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: radii.pill },
  resultValueRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.xs },
  resultValue: { fontSize: 12, fontWeight: '700' },
  legacyHint: { marginTop: spacing.sm, fontSize: 12, lineHeight: 17 },
  assessmentsTitle: { marginTop: spacing.xs },
  assessmentGroup: { marginBottom: spacing.lg },
  groupTitle: { marginBottom: spacing.sm, fontSize: 12, fontWeight: '800', letterSpacing: 0.4 },
  assessmentCard: { padding: spacing.md, marginBottom: spacing.sm },
  assessmentHeading: { flexDirection: 'row', alignItems: 'center' },
  assessmentTitleWrap: { flex: 1, marginRight: spacing.sm },
  assessmentTitle: { fontSize: 14, fontWeight: '800' },
  assessmentDateRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.xs },
  assessmentDate: { fontSize: 11 },
  assessmentGradeWrap: { alignItems: 'flex-end' },
  assessmentLetter: { fontSize: 17, fontWeight: '800' },
  assessmentPercent: { marginTop: 1, fontSize: 11, fontWeight: '700' },
  scoreText: { marginTop: spacing.sm, fontSize: 12, fontWeight: '600' },
  notes: { marginTop: spacing.sm, fontSize: 12, lineHeight: 17 },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  actionButton: { flex: 1 },
});
