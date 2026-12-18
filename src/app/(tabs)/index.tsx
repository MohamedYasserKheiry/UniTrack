import { Link, router, useFocusEffect } from 'expo-router';
import {
  BookOpen,
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  Clock3,
  GraduationCap,
  MapPin,
  Sparkles,
} from 'lucide-react-native';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { useDatabase } from '@/database/DatabaseProvider';
import {
  ATTENDANCE_THRESHOLDS,
  type OverallAttendanceSummary,
} from '@/domain/attendance';
import {
  filterAssignments,
  isAssignmentOverdue,
  summarizeAssignments,
} from '@/domain/assignments';
import {
  getScheduleWeekStart,
  getUpcomingSessionsForToday,
} from '@/domain/schedule';
import { calculateDaysUntil } from '@/domain/dates';
import { AssignmentRepository, type Assignment } from '@/repositories/assignment-repository';
import {
  ClassScheduleRepository,
  type ClassSession,
} from '@/repositories/class-schedule-repository';
import { CourseRepository } from '@/repositories/course-repository';
import { AttendanceRepository } from '@/repositories/attendance-repository';
import { ExamRepository, type Exam } from '@/repositories/exam-repository';
import { GradeRepository } from '@/repositories/grade-repository';
import type { GradeSummary } from '@/domain/grade-calculations';
import { radii, spacing } from '@/theme/colors';
import { useThemeColors } from '@/theme/use-theme-colors';

const overview = [
  {
    label: 'COURSES',
    icon: BookOpen,
    color: '#827AF1',
  },
  {
    label: 'ASSIGNMENTS',
    icon: ClipboardCheck,
    color: '#E59C59',
  },
  {
    label: 'NEXT CLASS',
    value: '—',
    detail: 'Schedule is clear',
    icon: Clock3,
    color: '#48AE91',
  },
];

type AssignmentSnapshot =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; assignments: Assignment[] };

type DashboardClass = { session: ClassSession; courseName: string };
type DashboardExam = { exam: Exam; courseName: string };
type ScheduleSnapshot =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; classes: DashboardClass[] };
type ExamSnapshot =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; exams: DashboardExam[] };
type GradeSnapshot =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; summary: GradeSummary };
type AttendanceSnapshot =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; summary: OverallAttendanceSummary };

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function formatToday() {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(new Date());
}

function formatExamDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(
    new Date(value)
  );
}

function formatExamTime(value: string) {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(
    new Date(value)
  );
}

export default function HomeScreen() {
  const colors = useThemeColors();
  const database = useDatabase();
  const courseRepository = useMemo(() => new CourseRepository(database), [database]);
  const assignmentRepository = useMemo(() => new AssignmentRepository(database), [database]);
  const scheduleRepository = useMemo(() => new ClassScheduleRepository(database), [database]);
  const examRepository = useMemo(() => new ExamRepository(database), [database]);
  const gradeRepository = useMemo(() => new GradeRepository(database), [database]);
  const attendanceRepository = useMemo(
    () => new AttendanceRepository(database),
    [database]
  );
  const attendanceRequestId = useRef(0);
  const [courseCount, setCourseCount] = useState<number | null>(null);
  const [courseCountError, setCourseCountError] = useState(false);
  const [assignmentSnapshot, setAssignmentSnapshot] = useState<AssignmentSnapshot>({
    status: 'loading',
  });
  const [scheduleSnapshot, setScheduleSnapshot] = useState<ScheduleSnapshot>({
    status: 'loading',
  });
  const [examSnapshot, setExamSnapshot] = useState<ExamSnapshot>({ status: 'loading' });
  const [gradeSnapshot, setGradeSnapshot] = useState<GradeSnapshot>({ status: 'loading' });
  const [attendanceSnapshot, setAttendanceSnapshot] = useState<AttendanceSnapshot>({
    status: 'loading',
  });

  useFocusEffect(
    useCallback(() => {
      let active = true;
      courseRepository
        .getAllActive()
        .then((courses) => {
          if (active) {
            setCourseCount(courses.length);
            setCourseCountError(false);
          }
        })
        .catch((error: unknown) => {
          console.error('Failed to load the dashboard course count.', error);
          if (active) setCourseCountError(true);
        });
      return () => {
        active = false;
      };
    }, [courseRepository])
  );

  const loadAssignments = useCallback(async () => {
    setAssignmentSnapshot({ status: 'loading' });
    try {
      const assignments = await assignmentRepository.getAll();
      setAssignmentSnapshot({ status: 'ready', assignments });
    } catch (error: unknown) {
      console.error('Failed to load dashboard assignments.', error);
      setAssignmentSnapshot({ status: 'error' });
    }
  }, [assignmentRepository]);

  useFocusEffect(
    useCallback(() => {
      void loadAssignments();
    }, [loadAssignments])
  );

  const loadSchedule = useCallback(async () => {
    setScheduleSnapshot({ status: 'loading' });
    try {
      const now = new Date();
      const [sessions, courses] = await Promise.all([
        scheduleRepository.getWeeklySchedule(getScheduleWeekStart(now)),
        courseRepository.getAllActive(),
      ]);
      const courseNames = new Map(courses.map((course) => [course.id, course.name]));
      const classes = getUpcomingSessionsForToday(sessions, now).map((session) => ({
        session,
        courseName: courseNames.get(session.courseId) ?? 'Course unavailable',
      }));
      setScheduleSnapshot({ status: 'ready', classes });
    } catch (error: unknown) {
      console.error('Failed to load dashboard schedule.', error);
      setScheduleSnapshot({ status: 'error' });
    }
  }, [courseRepository, scheduleRepository]);

  useFocusEffect(
    useCallback(() => {
      void loadSchedule();
    }, [loadSchedule])
  );

  const loadExams = useCallback(async () => {
    setExamSnapshot({ status: 'loading' });
    try {
      const [exams, activeCourses, archivedCourses] = await Promise.all([
        examRepository.getUpcoming(),
        courseRepository.getAllActive(),
        courseRepository.getAllArchived(),
      ]);
      const courseNames = new Map<string, string>();
      for (const course of [...activeCourses, ...archivedCourses]) {
        courseNames.set(course.id, course.name);
      }
      setExamSnapshot({
        status: 'ready',
        exams: exams.slice(0, 3).map((exam) => ({
          exam,
          courseName: courseNames.get(exam.courseId) ?? 'Course unavailable',
        })),
      });
    } catch (error: unknown) {
      console.error('Failed to load dashboard exams.', error);
      setExamSnapshot({ status: 'error' });
    }
  }, [courseRepository, examRepository]);

  useFocusEffect(
    useCallback(() => {
      void loadExams();
    }, [loadExams])
  );

  const loadAttendance = useCallback(async () => {
    const requestId = ++attendanceRequestId.current;
    setAttendanceSnapshot({ status: 'loading' });
    try {
      const summary = await attendanceRepository.getOverallSummary();
      if (attendanceRequestId.current === requestId) {
        setAttendanceSnapshot({ status: 'ready', summary });
      }
    } catch (error: unknown) {
      console.error('Failed to load dashboard attendance.', error);
      if (attendanceRequestId.current === requestId) {
        setAttendanceSnapshot({ status: 'error' });
      }
    }
  }, [attendanceRepository]);

  useFocusEffect(
    useCallback(() => {
      void loadAttendance();
      return () => {
        attendanceRequestId.current += 1;
      };
    }, [loadAttendance])
  );

  const loadGrades = useCallback(async () => {
    setGradeSnapshot({ status: 'loading' });
    try {
      const overview = await gradeRepository.getOverview();
      setGradeSnapshot({ status: 'ready', summary: overview.summary });
    } catch (error: unknown) {
      console.error('Failed to load dashboard grades.', error);
      setGradeSnapshot({ status: 'error' });
    }
  }, [gradeRepository]);

  useFocusEffect(
    useCallback(() => {
      void loadGrades();
    }, [loadGrades])
  );

  const assignmentSummary = summarizeAssignments(
    assignmentSnapshot.status === 'ready' ? assignmentSnapshot.assignments : []
  );
  const upcomingAssignments =
    assignmentSnapshot.status === 'ready'
      ? filterAssignments(assignmentSnapshot.assignments, 'pending').slice(0, 3)
      : [];
  const upcomingClasses =
    scheduleSnapshot.status === 'ready' ? scheduleSnapshot.classes.slice(0, 3) : [];
  const nextClass = upcomingClasses[0];

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Animated.View entering={FadeInDown.duration(380)}>
          <View style={styles.brandRow}>
            <View style={[styles.brandMark, { backgroundColor: colors.primarySoft }]}>
              <GraduationCap color={colors.primary} size={19} strokeWidth={2.2} />
            </View>
            <Text style={[styles.brandName, { color: colors.text }]}>UniTrack</Text>
            <View style={styles.brandSpacer} />
            <Sparkles color={colors.accent} size={19} strokeWidth={2} />
          </View>
          <ScreenHeader
            eyebrow={formatToday().toUpperCase()}
            title={`${getGreeting()}!`}
            subtitle="Your learning, at a glance."
          />
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(80).duration(400)}>
          <View style={[styles.hero, { backgroundColor: colors.hero }]}>
            <View style={[styles.heroOrb, styles.heroOrbTop]} />
            <View style={[styles.heroOrb, styles.heroOrbBottom]} />
            <View style={styles.heroContent}>
              <View style={styles.heroBadge}>
                <Sparkles color={colors.accent} size={13} />
                <Text style={[styles.heroBadgeText, { color: colors.heroMuted }]}>
                  YOUR ACADEMIC SPACE
                </Text>
              </View>
              <Text style={styles.heroTitle}>A little more{'\n'}organized, every day.</Text>
              <Text style={[styles.heroCaption, { color: colors.heroMuted }]}>
                Keep your courses, tasks, and time in sync.
              </Text>
            </View>
            <View style={styles.heroIllustration}>
              <GraduationCap color="#FFFFFF" size={40} strokeWidth={1.6} />
            </View>
          </View>
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(140).duration(420)}>
          <View style={styles.sectionHeading}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Academic overview</Text>
            <Text style={[styles.sectionNote, { color: colors.textMuted }]}>YOUR SNAPSHOT</Text>
          </View>
          <View style={styles.statsGrid}>
            {overview.map(({ label, icon: Icon, color }) => {
              const isCourses = label === 'COURSES';
              const isAssignments = label === 'ASSIGNMENTS';
              const value = isCourses
                ? courseCount === null
                  ? '—'
                  : String(courseCount)
                : isAssignments
                  ? assignmentSnapshot.status === 'ready'
                    ? String(assignmentSummary.pending)
                    : '—'
                  : nextClass
                    ? formatClassTime(nextClass.session.startsAt)
                    : '—';
              const detail = isCourses
                ? courseCountError
                  ? 'Could not load courses'
                  : courseCount === null
                    ? 'Loading courses'
                    : courseCount === 0
                      ? 'No courses added'
                      : `${courseCount} active ${courseCount === 1 ? 'course' : 'courses'}`
                : isAssignments
                  ? getAssignmentDetail(assignmentSnapshot, assignmentSummary)
                  : scheduleSnapshot.status === 'error'
                    ? 'Could not load schedule'
                    : scheduleSnapshot.status === 'loading'
                      ? 'Loading schedule'
                      : nextClass
                        ? nextClass.courseName
                        : 'No upcoming classes';
              return (
              <Card key={label} style={styles.statCard}>
                <View style={[styles.statIcon, { backgroundColor: `${color}1A` }]}>
                  <Icon color={color} size={17} strokeWidth={2.1} />
                </View>
                <Text style={[styles.statLabel, { color: colors.textMuted }]}>{label}</Text>
                <Text style={[styles.statValue, { color: colors.text }]}>{value}</Text>
                <Text numberOfLines={1} style={[styles.statDetail, { color: colors.textMuted }]}>
                  {detail}
                </Text>
              </Card>
              );
            })}
          </View>
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(200).duration(440)}>
          <View style={styles.sectionHeading}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Coming up</Text>
            <Link href="/assignments" style={[styles.viewAll, { color: colors.primary }]}>
              View all
            </Link>
          </View>
          {assignmentSnapshot.status === 'loading' ? (
            <Card style={styles.emptyCard}>
              <View style={styles.assignmentLoading}>
                <Text style={[styles.assignmentLoadingText, { color: colors.textMuted }]}>
                  Loading assignments…
                </Text>
              </View>
            </Card>
          ) : assignmentSnapshot.status === 'error' ? (
            <Card style={styles.emptyCard}>
              <Text style={[styles.assignmentError, { color: colors.textMuted }]}>
                Assignments could not be loaded.
              </Text>
              <Button label="Try again" onPress={() => void loadAssignments()} />
            </Card>
          ) : upcomingAssignments.length === 0 ? (
            <Card style={styles.emptyCard}>
              <EmptyState
                icon={ClipboardCheck}
                title={
                  assignmentSnapshot.assignments.length > 0
                    ? 'All caught up'
                    : 'No assignments yet'
                }
                description="Your upcoming course deadlines will appear here."
                compact
              />
            </Card>
          ) : (
            <View style={styles.upcomingList}>
              {upcomingAssignments.map((assignment) => {
                const overdue = isAssignmentOverdue(assignment);
                return (
                  <Card key={assignment.id} style={styles.upcomingCard}>
                    <Text style={[styles.upcomingTitle, { color: colors.text }]}>
                      {assignment.title}
                    </Text>
                    <Text
                      style={[
                        styles.upcomingDue,
                        { color: overdue ? colors.danger : colors.textMuted },
                      ]}
                    >
                      {overdue ? 'Overdue · ' : 'Due '}
                      {formatAssignmentDeadline(assignment.dueAt)}
                    </Text>
                  </Card>
                );
              })}
            </View>
          )}
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(250).duration(460)}>
          <View style={styles.sectionHeading}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Today’s schedule</Text>
            <Link href="/schedule" style={[styles.viewAll, { color: colors.primary }]}>
              Open schedule
            </Link>
          </View>
          {scheduleSnapshot.status === 'loading' ? (
            <Card style={styles.scheduleMessageCard}>
              <View accessibilityRole="progressbar" style={styles.scheduleLoading}>
                <Text style={[styles.assignmentLoadingText, { color: colors.textMuted }]}>
                  Loading today’s classes…
                </Text>
              </View>
            </Card>
          ) : scheduleSnapshot.status === 'error' ? (
            <Card style={styles.scheduleMessageCard}>
              <Text style={[styles.assignmentError, { color: colors.textMuted }]}>
                Today’s schedule could not be loaded.
              </Text>
              <Button label="Try again" onPress={() => void loadSchedule()} />
            </Card>
          ) : upcomingClasses.length === 0 ? (
            <Card style={styles.emptyCard}>
              <EmptyState
                icon={CalendarDays}
                title="No upcoming classes"
                description="Your next classes for today will appear here."
                compact
              />
            </Card>
          ) : (
            <View style={styles.scheduleList}>
              {upcomingClasses.map(({ session, courseName }) => (
                <Card key={session.id} style={styles.scheduleCard}>
                  <Text style={[styles.scheduleCourse, { color: colors.text }]}>{courseName}</Text>
                  <Text style={[styles.scheduleTime, { color: colors.primary }]}>
                    {formatClassTime(session.startsAt)} – {formatClassTime(session.endsAt)}
                  </Text>
                  {session.location ? (
                    <View style={styles.scheduleLocation}>
                      <MapPin color={colors.textMuted} size={13} />
                      <Text style={[styles.scheduleLocationText, { color: colors.textMuted }]}>
                        {session.location}
                      </Text>
                    </View>
                  ) : null}
                </Card>
              ))}
            </View>
          )}
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(280).duration(470)}>
          <View style={styles.sectionHeading}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Upcoming exams</Text>
            <Link href="/exams" style={[styles.viewAll, { color: colors.primary }]}>
              View all
            </Link>
          </View>
          {examSnapshot.status === 'loading' ? (
            <Card style={styles.examMessageCard}>
              <View accessibilityRole="progressbar" style={styles.examLoading}>
                <Text style={[styles.assignmentLoadingText, { color: colors.textMuted }]}>
                  Loading upcoming exams…
                </Text>
              </View>
            </Card>
          ) : examSnapshot.status === 'error' ? (
            <Card style={styles.examMessageCard}>
              <Text style={[styles.assignmentError, { color: colors.textMuted }]}>
                Upcoming exams could not be loaded.
              </Text>
              <Button label="Try again" onPress={() => void loadExams()} />
            </Card>
          ) : examSnapshot.exams.length === 0 ? (
            <Card style={styles.emptyCard}>
              <EmptyState
                icon={CalendarClock}
                title="No upcoming exams"
                description="Your next course exams will appear here."
                compact
              />
            </Card>
          ) : (
            <View style={styles.examList}>
              {examSnapshot.exams.map(({ exam, courseName }) => {
                const daysUntil = calculateDaysUntil(exam.startsAt);
                return (
                  <Card key={exam.id} style={styles.examCard}>
                    <View style={styles.examTitleRow}>
                      <Text style={[styles.examTitle, { color: colors.text }]}>{exam.title}</Text>
                      <Text style={[styles.examCountdown, { color: colors.primary }]}>
                        {daysUntil === 0 ? 'Today' : `${daysUntil} days`}
                      </Text>
                    </View>
                    <Text style={[styles.examCourse, { color: colors.textMuted }]}>
                      {courseName}
                    </Text>
                    <Text style={[styles.examDate, { color: colors.textMuted }]}>
                      {formatExamDate(exam.startsAt)} · {formatExamTime(exam.startsAt)}
                    </Text>
                  </Card>
                );
              })}
            </View>
          )}
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(290).duration(475)}>
          <View style={styles.sectionHeading}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Academic performance</Text>
            <Link href="/grades" style={[styles.viewAll, { color: colors.primary }]}>
              View grades
            </Link>
          </View>
          {gradeSnapshot.status === 'loading' ? (
            <Card style={styles.gradeMessageCard}>
              <View accessibilityRole="progressbar" style={styles.gradeLoading}>
                <Text style={[styles.assignmentLoadingText, { color: colors.textMuted }]}>
                  Loading academic summary…
                </Text>
              </View>
            </Card>
          ) : gradeSnapshot.status === 'error' ? (
            <Card style={styles.gradeMessageCard}>
              <Text style={[styles.assignmentError, { color: colors.textMuted }]}>
                Grades could not be loaded.
              </Text>
              <Button label="Try again" onPress={() => void loadGrades()} />
            </Card>
          ) : gradeSnapshot.summary.gradeEntryCount === 0 ? (
            <Card style={styles.gradeMessageCard}>
              <EmptyState
                icon={GraduationCap}
                title="No grades recorded"
                description="Add assessment results to see your GPA estimate."
                compact
              />
            </Card>
          ) : (
            <Card style={styles.gradeSummaryCard}>
              <View style={styles.gradeSummaryRow}>
                <View style={[styles.gradeSummaryIcon, { backgroundColor: colors.primarySoft }]}>
                  <GraduationCap color={colors.primary} size={19} />
                </View>
                <View style={styles.gradeSummaryText}>
                  <Text style={[styles.gradeSummaryLabel, { color: colors.textMuted }]}>
                    ESTIMATED GPA
                  </Text>
                  <Text style={[styles.gradeSummaryValue, { color: colors.text }]}>
                    {gradeSnapshot.summary.overallGpa === null
                      ? 'Unavailable'
                      : `${gradeSnapshot.summary.overallGpa.toFixed(2)} / 4.00`}
                  </Text>
                </View>
              </View>
              <Text style={[styles.gradeSummaryDetail, { color: colors.textMuted }]}>
                {gradeSnapshot.summary.courseCount}{' '}
                {gradeSnapshot.summary.courseCount === 1 ? 'course' : 'courses'} ·{' '}
                {gradeSnapshot.summary.assessmentCount}{' '}
                {gradeSnapshot.summary.assessmentCount === 1 ? 'assessment' : 'assessments'}
                {gradeSnapshot.summary.overallPercentage === null
                  ? ''
                  : ` · ${gradeSnapshot.summary.overallPercentage.toFixed(1)}% overall`}
              </Text>
            </Card>
          )}
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(305).duration(480)}>
          <View style={styles.sectionHeading}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Attendance</Text>
            <Link href="/attendance" style={[styles.viewAll, { color: colors.primary }]}>
              View attendance
            </Link>
          </View>
          {attendanceSnapshot.status === 'loading' ? (
            <Card style={styles.attendanceMessageCard}>
              <View accessibilityRole="progressbar" style={styles.attendanceLoading}>
                <Text style={[styles.assignmentLoadingText, { color: colors.textMuted }]}>
                  Loading attendance…
                </Text>
              </View>
            </Card>
          ) : attendanceSnapshot.status === 'error' ? (
            <Card style={styles.attendanceMessageCard}>
              <Text style={[styles.assignmentError, { color: colors.textMuted }]}>
                Attendance could not be loaded.
              </Text>
              <Button label="Try again" onPress={() => void loadAttendance()} />
            </Card>
          ) : attendanceSnapshot.summary.totalRecordedSessions === 0 ? (
            <Card style={styles.attendanceMessageCard}>
              <EmptyState
                icon={ClipboardCheck}
                title="No attendance recorded"
                description="Record a class session to see your attendance summary here."
                compact
              />
            </Card>
          ) : (
            <Card style={styles.attendanceSummaryCard}>
              <View style={styles.attendanceSummaryRow}>
                <View style={[styles.attendanceIcon, { backgroundColor: colors.primarySoft }]}>
                  <ClipboardCheck color={colors.primary} size={19} />
                </View>
                <View style={styles.attendanceSummaryText}>
                  <Text style={[styles.gradeSummaryLabel, { color: colors.textMuted }]}>
                    OVERALL ATTENDANCE
                  </Text>
                  <Text style={[styles.gradeSummaryValue, { color: colors.text }]}>
                    {attendanceSnapshot.summary.attendancePercentage === null
                      ? 'Unavailable'
                      : `${attendanceSnapshot.summary.attendancePercentage.toFixed(1)}%`}
                  </Text>
                </View>
              </View>
              {attendanceSnapshot.summary.attendancePercentage !== null ? (
                <View
                  style={[styles.attendanceProgressTrack, { backgroundColor: colors.surfaceSubtle }]}
                >
                  <View
                    style={[
                      styles.attendanceProgressFill,
                      {
                        width: `${Math.min(
                          attendanceSnapshot.summary.attendancePercentage,
                          100
                        )}%`,
                        backgroundColor: colors.primary,
                      },
                    ]}
                  />
                </View>
              ) : null}
              <Text style={[styles.gradeSummaryDetail, { color: colors.textMuted }]}>
                {attendanceSnapshot.summary.attendedSessions} attended ·{' '}
                {attendanceSnapshot.summary.absentSessions} absent ·{' '}
                {attendanceSnapshot.summary.lateSessions} late ·{' '}
                {attendanceSnapshot.summary.excusedSessions} excused
              </Text>
              <Text style={[styles.attendancePolicyNote, { color: colors.textMuted }]}>
                The {ATTENDANCE_THRESHOLDS.warning}% reminder is an app default, not an official
                university policy.
              </Text>
            </Card>
          )}
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(320).duration(490)}>
          <Text style={[styles.sectionTitle, styles.quickActionsTitle, { color: colors.text }]}>
            Quick actions
          </Text>
          <View style={styles.quickActions}>
            <Button
              label="Courses"
              icon={BookOpen}
              onPress={() => router.push('/courses')}
              accessibilityHint="Opens the Courses tab"
            />
            <Button
              label="Assignments"
              icon={ClipboardCheck}
              variant="secondary"
              onPress={() => router.push('/assignments')}
              accessibilityHint="Opens the Assignments tab"
            />
            <Button
              label="Schedule"
              icon={CalendarDays}
              variant="ghost"
              onPress={() => router.push('/schedule')}
              accessibilityHint="Opens the Schedule tab"
            />
          </View>
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  content: { paddingHorizontal: spacing.xl, paddingTop: spacing.sm, paddingBottom: spacing.xxxl },
  brandRow: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xl },
  brandMark: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
    marginRight: spacing.sm,
  },
  brandName: { fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  brandSpacer: { flex: 1 },
  hero: { minHeight: 190, borderRadius: radii.lg, marginBottom: spacing.xxxl, overflow: 'hidden' },
  heroContent: { padding: spacing.xl, paddingRight: 85, zIndex: 1 },
  heroBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: spacing.md },
  heroBadgeText: { fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  heroTitle: { color: '#FFFFFF', fontSize: 22, lineHeight: 28, fontWeight: '800', letterSpacing: -0.4 },
  heroCaption: { marginTop: spacing.sm, fontSize: 12, lineHeight: 18 },
  heroIllustration: {
    position: 'absolute',
    right: 18,
    bottom: 20,
    width: 62,
    height: 62,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.12)',
    transform: [{ rotate: '-9deg' }],
  },
  heroOrb: { position: 'absolute', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.045)' },
  heroOrbTop: { width: 150, height: 150, top: -92, right: -24 },
  heroOrbBottom: { width: 125, height: 125, bottom: -96, left: 54 },
  sectionHeading: {
    minHeight: 30,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  sectionTitle: { fontSize: 17, fontWeight: '800', letterSpacing: -0.2 },
  sectionNote: { fontSize: 9, fontWeight: '800', letterSpacing: 1 },
  statsGrid: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.xxxl },
  statCard: { flex: 1, minHeight: 136, padding: spacing.md, borderRadius: radii.sm },
  statIcon: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
    marginBottom: spacing.md,
  },
  statLabel: { fontSize: 8, fontWeight: '800', letterSpacing: 0.65 },
  statValue: { marginTop: 3, fontSize: 23, lineHeight: 29, fontWeight: '800' },
  statDetail: { marginTop: 2, fontSize: 10, lineHeight: 14 },
  viewAll: { fontSize: 12, fontWeight: '700' },
  emptyCard: { marginBottom: spacing.xxl },
  upcomingList: { gap: spacing.sm, marginBottom: spacing.xxl },
  upcomingCard: { padding: spacing.lg },
  upcomingTitle: { fontSize: 14, fontWeight: '700' },
  upcomingDue: { marginTop: spacing.xs, fontSize: 12, fontWeight: '600' },
  scheduleList: { gap: spacing.sm, marginBottom: spacing.xxl },
  scheduleCard: { padding: spacing.lg },
  scheduleCourse: { fontSize: 14, fontWeight: '700' },
  scheduleTime: { marginTop: spacing.xs, fontSize: 12, fontWeight: '700' },
  scheduleLocation: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.xs },
  scheduleLocationText: { marginLeft: spacing.xs, fontSize: 11 },
  scheduleMessageCard: { padding: spacing.lg, marginBottom: spacing.xxl },
  scheduleLoading: { minHeight: 70, alignItems: 'center', justifyContent: 'center' },
  examMessageCard: { padding: spacing.md },
  examLoading: { minHeight: 55, alignItems: 'center', justifyContent: 'center' },
  examList: { gap: spacing.sm, marginBottom: spacing.xxl },
  examCard: { padding: spacing.lg },
  examTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  examTitle: { flex: 1, fontSize: 15, fontWeight: '800' },
  examCountdown: { fontSize: 12, fontWeight: '800' },
  examCourse: { marginTop: spacing.xs, fontSize: 12 },
  examDate: { marginTop: spacing.sm, fontSize: 12, fontWeight: '600' },
  gradeMessageCard: { padding: spacing.md },
  gradeLoading: { minHeight: 55, alignItems: 'center', justifyContent: 'center' },
  gradeSummaryCard: { padding: spacing.lg, marginBottom: spacing.xxl },
  gradeSummaryRow: { flexDirection: 'row', alignItems: 'center' },
  gradeSummaryIcon: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm,
    marginRight: spacing.md,
  },
  gradeSummaryText: { flex: 1 },
  gradeSummaryLabel: { fontSize: 9, fontWeight: '800', letterSpacing: 0.8 },
  gradeSummaryValue: { marginTop: 2, fontSize: 20, fontWeight: '800' },
  gradeSummaryDetail: { marginTop: spacing.md, fontSize: 12, lineHeight: 17 },
  attendanceMessageCard: { padding: spacing.md, marginBottom: spacing.xxl },
  attendanceLoading: { minHeight: 55, alignItems: 'center', justifyContent: 'center' },
  attendanceSummaryCard: { padding: spacing.lg, marginBottom: spacing.xxl },
  attendanceSummaryRow: { flexDirection: 'row', alignItems: 'center' },
  attendanceIcon: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm,
    marginRight: spacing.md,
  },
  attendanceSummaryText: { flex: 1 },
  attendanceProgressTrack: { height: 7, borderRadius: radii.pill, marginTop: spacing.md, overflow: 'hidden' },
  attendanceProgressFill: { height: '100%', borderRadius: radii.pill },
  attendancePolicyNote: { marginTop: spacing.sm, fontSize: 10, lineHeight: 15 },
  assignmentLoading: { minHeight: 92, alignItems: 'center', justifyContent: 'center' },
  assignmentLoadingText: { fontSize: 13 },
  assignmentError: { marginBottom: spacing.md, fontSize: 13, lineHeight: 19 },
  quickActionsTitle: { marginBottom: spacing.md },
  quickActions: { gap: spacing.sm },
});

function formatAssignmentDeadline(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatClassTime(value: string) {
  const [hours, minutes] = value.split(':').map(Number);
  const date = new Date();
  date.setHours(hours ?? 0, minutes ?? 0, 0, 0);
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
}

function getAssignmentDetail(
  snapshot: AssignmentSnapshot,
  summary: ReturnType<typeof summarizeAssignments>
) {
  if (snapshot.status === 'error') return 'Could not load assignments';
  if (snapshot.status === 'loading') return 'Loading assignments';
  if (summary.overdue > 0) return `${summary.overdue} overdue`;
  if (summary.pending > 0) return 'Pending deadlines';
  if (summary.completed > 0) return `${summary.completed} completed`;
  return 'No assignments yet';
}
