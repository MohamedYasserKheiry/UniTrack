import { router, useFocusEffect } from 'expo-router';
import {
  BarChart3,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  GraduationCap,
  Lightbulb,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react-native';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  AnalyticsBarChart,
  AnalyticsTrendChart,
} from '@/components/analytics/AnalyticsCharts';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { useDatabase } from '@/database/DatabaseProvider';
import {
  calculateAcademicAnalytics,
  type AnalyticsSummary,
} from '@/domain/analytics';
import { AssignmentRepository } from '@/repositories/assignment-repository';
import { AttendanceRepository } from '@/repositories/attendance-repository';
import { CourseRepository, type Course } from '@/repositories/course-repository';
import { ExamRepository } from '@/repositories/exam-repository';
import { GradeRepository } from '@/repositories/grade-repository';
import { SemesterRepository, type Semester } from '@/repositories/semester-repository';
import { spacing } from '@/theme/colors';
import { useThemeColors } from '@/theme/use-theme-colors';

type AnalyticsData = {
  courses: Course[];
  grades: Awaited<ReturnType<GradeRepository['getAll']>>;
  assignments: Awaited<ReturnType<AssignmentRepository['getAll']>>;
  exams: Awaited<ReturnType<ExamRepository['getUpcoming']>>;
  attendance: Awaited<ReturnType<AttendanceRepository['getAll']>>;
  semesters: Semester[];
  now: Date;
};

type AnalyticsSnapshot =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: AnalyticsData };

export default function AnalyticsScreen() {
  const database = useDatabase();
  const colors = useThemeColors();
  const courseRepository = useMemo(() => new CourseRepository(database), [database]);
  const gradeRepository = useMemo(() => new GradeRepository(database), [database]);
  const assignmentRepository = useMemo(() => new AssignmentRepository(database), [database]);
  const examRepository = useMemo(() => new ExamRepository(database), [database]);
  const attendanceRepository = useMemo(() => new AttendanceRepository(database), [database]);
  const semesterRepository = useMemo(() => new SemesterRepository(database), [database]);
  const [snapshot, setSnapshot] = useState<AnalyticsSnapshot>({ status: 'loading' });
  const [periodId, setPeriodId] = useState<string | null>(null);
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const loadRequestId = useRef(0);

  const loadAnalytics = useCallback(async () => {
    const requestId = ++loadRequestId.current;
    setSnapshot({ status: 'loading' });
    const now = new Date();
    try {
      const [
        activeCourses,
        archivedCourses,
        gradeOverview,
        assignments,
        upcomingExams,
        pastExams,
        attendanceOverview,
        semesters,
      ] = await Promise.all([
        courseRepository.getAllActive(),
        courseRepository.getAllArchived(),
        gradeRepository.getOverview(),
        assignmentRepository.getAll(),
        examRepository.getUpcoming(now.toISOString()),
        examRepository.getPast(now.toISOString()),
        attendanceRepository.getOverview(),
        semesterRepository.getAll(),
      ]);
      if (loadRequestId.current === requestId) {
        setSnapshot({
          status: 'ready',
          data: {
            courses: [...activeCourses, ...archivedCourses],
            grades: gradeOverview.entries,
            assignments,
            exams: [...pastExams, ...upcomingExams],
            attendance: attendanceOverview.records,
            semesters,
            now,
          },
        });
      }
    } catch (caught) {
      console.error('Failed to load academic analytics.', caught);
      if (loadRequestId.current === requestId) {
        setSnapshot({
          status: 'error',
          message:
            caught instanceof Error ? caught.message : 'Academic analytics could not be loaded.',
        });
      }
    }
  }, [
    assignmentRepository,
    attendanceRepository,
    courseRepository,
    examRepository,
    gradeRepository,
    semesterRepository,
  ]);

  useFocusEffect(
    useCallback(() => {
      void loadAnalytics();
      return () => {
        loadRequestId.current += 1;
      };
    }, [loadAnalytics])
  );

  const result = useMemo(() => {
    if (snapshot.status !== 'ready') return null;
    try {
      return {
        status: 'ready' as const,
        summary: calculateAcademicAnalytics({
          ...snapshot.data,
          periodId,
        }),
      };
    } catch (caught) {
      console.error('Failed to calculate academic analytics.', caught);
      return {
        status: 'error' as const,
        message:
          caught instanceof Error ? caught.message : 'Academic analytics could not be calculated.',
      };
    }
  }, [periodId, snapshot]);

  const selectedCourse = useMemo(() => {
    if (result?.status !== 'ready') return null;
    return (
      result.summary.courses.find((item) => item.course.id === selectedCourseId) ?? null
    );
  }, [result, selectedCourseId]);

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
            eyebrow="YOUR ACADEMIC STORY"
            title="Analytics"
            subtitle="Understand your progress using the records you have saved."
          />

          {snapshot.status === 'loading' ? (
            <View accessibilityRole="progressbar" style={styles.loading}>
              <ActivityIndicator color={colors.primary} />
              <Text style={[styles.loadingText, { color: colors.textMuted }]}>
                Calculating academic insights…
              </Text>
            </View>
          ) : snapshot.status === 'error' ? (
            <Card style={styles.messageCard}>
              <Text style={[styles.errorTitle, { color: colors.text }]}>
                Analytics unavailable
              </Text>
              <Text style={[styles.errorMessage, { color: colors.textMuted }]}>
                {snapshot.message}
              </Text>
              <Button label="Try again" onPress={() => void loadAnalytics()} />
            </Card>
          ) : result?.status === 'error' ? (
            <Card style={styles.messageCard}>
              <Text style={[styles.errorTitle, { color: colors.text }]}>
                Analytics could not be calculated
              </Text>
              <Text style={[styles.errorMessage, { color: colors.textMuted }]}>
                {result.message}
              </Text>
            </Card>
          ) : result?.status === 'ready' ? (
            <AnalyticsContent
              summary={result.summary}
              semesters={snapshot.data.semesters}
              periodId={periodId}
              onChangePeriod={setPeriodId}
              selectedCourseId={selectedCourseId}
              selectedCourse={selectedCourse}
              onSelectCourse={setSelectedCourseId}
            />
          ) : null}
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

function AnalyticsContent({
  summary,
  semesters,
  periodId,
  onChangePeriod,
  selectedCourseId,
  selectedCourse,
  onSelectCourse,
}: {
  summary: AnalyticsSummary;
  semesters: Semester[];
  periodId: string | null;
  onChangePeriod: (id: string | null) => void;
  selectedCourseId: string | null;
  selectedCourse: AnalyticsSummary['courses'][number] | null;
  onSelectCourse: (id: string | null) => void;
}) {
  const colors = useThemeColors();
  const coursePoints = summary.courses
    .filter((course) => course.averagePercentage !== null)
    .sort((first, second) => (second.averagePercentage ?? 0) - (first.averagePercentage ?? 0))
    .map((course) => ({
      label: course.course.name,
      value: course.averagePercentage ?? 0,
    }));
  const assignmentPoints = [
    { label: 'Completed', value: summary.completedAssignments },
    { label: 'Pending', value: summary.pendingAssignments },
    { label: 'Overdue', value: summary.overdueAssignments },
  ].filter((point) => point.value > 0);

  return (
    <>
      <View style={styles.sectionHeading}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Time period</Text>
        <Text style={[styles.periodHint, { color: colors.textMuted }]}>
          Select an existing semester or all saved records.
        </Text>
      </View>
      <ScrollView
        horizontal
        accessibilityRole="tablist"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.periodOptions}
      >
        <PeriodChip
          label="All time"
          selected={periodId === null}
          onPress={() => onChangePeriod(null)}
        />
        {semesters.map((semester) => (
          <PeriodChip
            key={semester.id}
            label={`${semester.name}${semester.isCurrent ? ' · Current' : ''}`}
            selected={periodId === semester.id}
            onPress={() => onChangePeriod(semester.id)}
          />
        ))}
      </ScrollView>

      <View style={styles.statsGrid}>
        <MetricCard
          icon={GraduationCap}
          label={periodId === null ? 'CUMULATIVE GPA' : 'SEMESTER GPA'}
          value={formatGpa(summary.periodGpa)}
          detail={
            periodId === null
              ? 'Credit weighted across recorded grades'
              : summary.periodLabel
          }
          color={colors.primary}
        />
        <MetricCard
          icon={TrendingUp}
          label="ASSESSMENT AVERAGE"
          value={formatPercent(summary.overallPercentage)}
          detail="Weighted by recorded maximum scores"
          color={colors.success}
        />
        <MetricCard
          icon={BookOpen}
          label="COURSES"
          value={String(summary.totalCourseCount)}
          detail={`${summary.activeCourseCount} active · ${summary.archivedCourseCount} archived`}
          color={colors.accent}
        />
        <MetricCard
          icon={CheckCircle2}
          label="RECORDED GRADES"
          value={String(summary.gradeEntryCount)}
          detail="Saved assessment records in this period"
          color={colors.primary}
        />
      </View>

      <Text style={[styles.currentGpaHint, { color: colors.textMuted }]}>
        {summary.currentSemesterName
          ? `Current semester GPA (${summary.currentSemesterName}): ${formatGpa(summary.currentSemesterGpa)}`
          : 'No current semester is set; current-semester GPA is unavailable.'}
      </Text>

      <SectionHeading title="Academic insights" />
      {summary.insights.length === 0 ? (
        <Card style={styles.emptyCard}>
          <EmptyState
            icon={Lightbulb}
            title="Insights need more data"
            description="Record grades, attendance, or assignments to see observations based on your academic history."
            compact
          />
        </Card>
      ) : (
        <View style={styles.insightList}>
          {summary.insights.map((insight) => (
            <Card key={insight.id} style={styles.insightCard}>
              <Text style={[styles.insightKind, { color: insight.kind === 'recommendation' ? colors.warning : colors.primary }]}>
                {insight.kind === 'recommendation' ? 'SUGGESTION' : 'OBSERVATION'}
              </Text>
              <Text style={[styles.insightText, { color: colors.text }]}>{insight.text}</Text>
            </Card>
          ))}
        </View>
      )}

      <SectionHeading title="Progress over time" />
      <AnalyticsTrendChart
        title="GPA progression"
        points={summary.gpaTrend}
        maxValue={4}
        suffix=""
        emptyMessage="No GPA history is available for this period. Add grades to existing semesters to build a trend."
      />
      <AnalyticsTrendChart
        title="Assessment average progression"
        points={summary.performanceTrend}
        maxValue={100}
        suffix="%"
        emptyMessage="No dated assessment scores are available for this period."
      />
      <Text style={[styles.chartFootnote, { color: colors.textMuted }]}>
        GPA progression uses saved semester records. Assessment trends use dated scores; entries without an assessment date are not plotted.
      </Text>

      <SectionHeading title="Grade distribution" />
      <AnalyticsBarChart
        title="Recorded grade labels"
        points={summary.gradeDistribution.map(({ label, count }) => ({
          label,
          value: count,
        }))}
        maxValue={Math.max(...summary.gradeDistribution.map((grade) => grade.count), 1)}
        suffix=""
        emptyMessage="No grade entries are recorded for this period."
      />

      <SectionHeading title="Course comparison" />
      <AnalyticsBarChart
        title="Score-weighted course averages"
        points={coursePoints}
        maxValue={100}
        suffix="%"
        emptyMessage="Comparable course averages need saved scores and maximum scores."
      />
      {summary.courses.length === 0 ? (
        <Card style={styles.emptyCard}>
          <EmptyState
            icon={BookOpen}
            title="No courses yet"
            description="Add a course to see course-level academic details."
            compact
          />
        </Card>
      ) : (
        <View style={styles.coursePicker}>
          {summary.courses.map((course) => {
            const selected = selectedCourseId === course.course.id;
            return (
              <Pressable
                key={course.course.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`View ${course.course.name} analytics`}
                onPress={() => onSelectCourse(selected ? null : course.course.id)}
                style={[
                  styles.courseOption,
                  {
                    borderColor: selected ? colors.primary : colors.border,
                    backgroundColor: selected ? colors.primarySoft : colors.surface,
                  },
                ]}
              >
                <Text style={[styles.courseOptionName, { color: colors.text }]}>
                  {course.course.name}
                </Text>
                <Text style={[styles.courseOptionValue, { color: colors.textMuted }]}>
                  {formatPercent(course.averagePercentage)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
      {selectedCourse ? <CourseDetail course={selectedCourse} /> : null}

      <SectionHeading title="Attendance" />
      <Card style={styles.summaryCard}>
        <View style={styles.summaryHeader}>
          <ClipboardCheck color={colors.primary} size={19} />
          <View style={styles.summaryHeaderText}>
            <Text style={[styles.summaryValue, { color: colors.text }]}>
              {formatPercent(summary.attendance.attendancePercentage)}
            </Text>
            <Text style={[styles.summaryDescription, { color: colors.textMuted }]}>
              Recorded attendance rate
            </Text>
          </View>
        </View>
        <View style={[styles.summaryStats, { borderTopColor: colors.border }]}>
          <SmallMetric label="Recorded" value={summary.attendance.totalRecordedSessions} />
          <SmallMetric label="Attended" value={summary.attendance.attendedSessions} />
          <SmallMetric label="Absent" value={summary.attendance.absentSessions} />
          <SmallMetric label="Excused" value={summary.attendance.excusedSessions} />
        </View>
        <Text style={[styles.chartFootnote, { color: colors.textMuted }]}>
          Counts are from saved attendance records; the app does not record cancelled scheduled classes.
        </Text>
      </Card>
      <AnalyticsTrendChart
        title="Monthly recorded attendance"
        points={summary.attendanceTrend}
        maxValue={100}
        suffix="%"
        emptyMessage="No dated attendance records are available for this period."
      />

      <SectionHeading title="Assignments" />
      <Card style={styles.summaryCard}>
        <View style={styles.summaryHeader}>
          <CheckCircle2 color={colors.success} size={19} />
          <View style={styles.summaryHeaderText}>
            <Text style={[styles.summaryValue, { color: colors.text }]}>
              {formatPercent(summary.assignmentCompletionPercentage)}
            </Text>
            <Text style={[styles.summaryDescription, { color: colors.textMuted }]}>
              Completion of saved assignments
            </Text>
          </View>
        </View>
        <View style={[styles.summaryStats, { borderTopColor: colors.border }]}>
          <SmallMetric label="Total" value={summary.assignmentCount} />
          <SmallMetric label="Done" value={summary.completedAssignments} />
          <SmallMetric label="Pending" value={summary.pendingAssignments} />
          <SmallMetric label="Overdue" value={summary.overdueAssignments} />
        </View>
        <Text style={[styles.chartFootnote, { color: colors.textMuted }]}>
          Assignment outcomes are not linked to grade entries, so assignment grade averages are unavailable.
        </Text>
      </Card>
      <AnalyticsBarChart
        title="Assignment status"
        points={assignmentPoints}
        maxValue={Math.max(summary.assignmentCount, 1)}
        suffix=""
        emptyMessage="No assignments are recorded for this period."
      />

      <SectionHeading title="Examinations" />
      <Card style={styles.summaryCard}>
        <View style={styles.summaryHeader}>
          <CalendarClock color={colors.primary} size={19} />
          <View style={styles.summaryHeaderText}>
            <Text style={[styles.summaryValue, { color: colors.text }]}>
              {summary.upcomingExams + summary.pastScheduledExams}
            </Text>
            <Text style={[styles.summaryDescription, { color: colors.textMuted }]}>
              Scheduled exams in this period
            </Text>
          </View>
        </View>
        <View style={[styles.summaryStats, { borderTopColor: colors.border }]}>
          <SmallMetric label="Upcoming" value={summary.upcomingExams} />
          <SmallMetric label="Past scheduled" value={summary.pastScheduledExams} />
        </View>
        <Text style={[styles.chartFootnote, { color: colors.textMuted }]}>
          Past dates do not confirm an exam was completed. Exam scores are not stored or linked to exam records.
        </Text>
      </Card>

      <View style={styles.bottomActions}>
        <Button
          label="Open Grades"
          icon={GraduationCap}
          variant="secondary"
          onPress={() => router.push('/grades')}
        />
        <Button
          label="Open Attendance"
          icon={ClipboardCheck}
          variant="ghost"
          onPress={() => router.push('/attendance')}
        />
      </View>
    </>
  );
}

function CourseDetail({ course }: { course: AnalyticsSummary['courses'][number] }) {
  const colors = useThemeColors();
  return (
    <Card style={styles.courseDetail}>
      <View style={styles.courseDetailHeading}>
        <View style={styles.courseDetailTitleWrap}>
          <Text style={[styles.courseDetailTitle, { color: colors.text }]}>
            {course.course.name}
          </Text>
          <Text style={[styles.courseDetailMeta, { color: colors.textMuted }]}>
            {course.course.credits} {course.course.credits === 1 ? 'credit' : 'credits'}
            {course.course.archivedAt ? ' · Archived' : ' · Active'}
          </Text>
        </View>
        <BarChart3 color={colors.primary} size={19} />
      </View>
      <DetailRow label="Recorded grades" value={String(course.gradeCount)} />
      <DetailRow label="Course average" value={formatPercent(course.averagePercentage)} />
      <DetailRow
        label="Attendance"
        value={
          course.attendance.attendancePercentage === null
            ? 'No records'
            : `${course.attendance.attendancePercentage.toFixed(1)}% (${course.attendance.totalRecordedSessions} recorded)`
        }
      />
      <DetailRow
        label="Assignments"
        value={`${course.completedAssignments}/${course.assignmentCount} completed · ${course.overdueAssignments} overdue`}
      />
      <DetailRow
        label="Exam schedule"
        value={`${course.upcomingExams} upcoming · ${course.pastExams} past scheduled`}
      />
      <Text style={[styles.chartFootnote, { color: colors.textMuted }]}>
        Assignment and exam score averages are unavailable because results are not linked to those records.
      </Text>
    </Card>
  );
}

function PeriodChip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const colors = useThemeColors();
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        styles.periodChip,
        {
          backgroundColor: selected ? colors.primarySoft : colors.surface,
          borderColor: selected ? colors.primary : colors.border,
        },
      ]}
    >
      <Text style={[styles.periodChipLabel, { color: selected ? colors.primary : colors.textMuted }]}>
        {label}
      </Text>
    </Pressable>
  );
}

function MetricCard({
  icon: Icon,
  label,
  value,
  detail,
  color,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  detail: string;
  color: string;
}) {
  const colors = useThemeColors();
  return (
    <Card style={styles.metricCard}>
      <View style={[styles.metricIcon, { backgroundColor: `${color}1A` }]}>
        <Icon color={color} size={17} />
      </View>
      <Text style={[styles.metricLabel, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.metricValue, { color: colors.text }]}>{value}</Text>
      <Text numberOfLines={2} style={[styles.metricDetail, { color: colors.textMuted }]}>
        {detail}
      </Text>
    </Card>
  );
}

function SectionHeading({ title }: { title: string }) {
  const colors = useThemeColors();
  return (
    <View style={styles.sectionHeading}>
      <Text style={[styles.sectionTitle, { color: colors.text }]}>{title}</Text>
    </View>
  );
}

function SmallMetric({ label, value }: { label: string; value: number }) {
  const colors = useThemeColors();
  return (
    <View style={styles.smallMetric}>
      <Text style={[styles.smallMetricValue, { color: colors.text }]}>{value}</Text>
      <Text style={[styles.smallMetricLabel, { color: colors.textMuted }]}>{label}</Text>
    </View>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  const colors = useThemeColors();
  return (
    <View style={[styles.detailRow, { borderBottomColor: colors.border }]}>
      <Text style={[styles.detailLabel, { color: colors.textMuted }]}>{label}</Text>
      <Text style={[styles.detailValue, { color: colors.text }]}>{value}</Text>
    </View>
  );
}

function formatGpa(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(2)} / 4.00`;
}

function formatPercent(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(1)}%`;
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.xl, paddingBottom: spacing.xxxl },
  backButton: { alignSelf: 'flex-start', marginBottom: spacing.xl },
  backLabel: { fontSize: 14, fontWeight: '700' },
  loading: { minHeight: 220, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: spacing.md, fontSize: 13 },
  messageCard: { padding: spacing.lg },
  errorTitle: { fontSize: 16, fontWeight: '800' },
  errorMessage: { marginVertical: spacing.md, fontSize: 13, lineHeight: 19 },
  sectionHeading: { marginTop: spacing.xxl, marginBottom: spacing.sm },
  sectionTitle: { fontSize: 17, fontWeight: '800' },
  periodHint: { marginTop: spacing.xs, fontSize: 11 },
  periodOptions: { gap: spacing.sm, paddingVertical: spacing.xs },
  periodChip: { minHeight: 36, justifyContent: 'center', paddingHorizontal: spacing.md, borderWidth: 1, borderRadius: 999 },
  periodChipLabel: { fontSize: 11, fontWeight: '700' },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.lg },
  metricCard: { width: '48%', minHeight: 132, padding: spacing.md },
  metricIcon: { width: 31, height: 31, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  metricLabel: { marginTop: spacing.sm, fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  metricValue: { marginTop: 3, fontSize: 17, fontWeight: '900' },
  metricDetail: { marginTop: 3, fontSize: 10, lineHeight: 14 },
  currentGpaHint: { marginTop: spacing.sm, fontSize: 11, textAlign: 'right' },
  emptyCard: { marginTop: spacing.sm },
  insightList: { gap: spacing.sm },
  insightCard: { padding: spacing.md },
  insightKind: { fontSize: 9, fontWeight: '900', letterSpacing: 0.6 },
  insightText: { marginTop: spacing.xs, fontSize: 12, lineHeight: 18 },
  chartFootnote: { marginTop: spacing.sm, fontSize: 10, lineHeight: 15 },
  coursePicker: { gap: spacing.xs, marginTop: spacing.md },
  courseOption: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md, borderWidth: 1, borderRadius: 14 },
  courseOptionName: { flex: 1, marginRight: spacing.sm, fontSize: 12, fontWeight: '700' },
  courseOptionValue: { fontSize: 11, fontWeight: '700' },
  courseDetail: { marginTop: spacing.md, padding: spacing.md },
  courseDetailHeading: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm },
  courseDetailTitleWrap: { flex: 1 },
  courseDetailTitle: { fontSize: 15, fontWeight: '800' },
  courseDetailMeta: { marginTop: 3, fontSize: 11 },
  detailRow: { minHeight: 35, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  detailLabel: { flex: 1, fontSize: 11 },
  detailValue: { flex: 1, fontSize: 11, fontWeight: '700', textAlign: 'right' },
  summaryCard: { marginTop: spacing.sm },
  summaryHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  summaryHeaderText: { flex: 1 },
  summaryValue: { fontSize: 20, fontWeight: '900' },
  summaryDescription: { marginTop: 2, fontSize: 11 },
  summaryStats: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.xs, marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth },
  smallMetric: { minWidth: 48, alignItems: 'center' },
  smallMetricValue: { fontSize: 14, fontWeight: '800' },
  smallMetricLabel: { marginTop: 3, fontSize: 9 },
  bottomActions: { gap: spacing.sm, marginTop: spacing.xxl },
});
