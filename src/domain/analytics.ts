import {
  calculateAssessmentPercentage,
  calculateGradeSummary,
} from '@/domain/grade-calculations';
import {
  ATTENDANCE_THRESHOLDS,
  calculateAttendanceCounts,
  getAttendanceLevel,
  type AttendanceCounts,
} from '@/domain/attendance';
import { DEFAULT_GRADING_SCALE } from '@/domain/grading-scale';
import { isAssignmentOverdue } from '@/domain/assignments';
import { ValidationError } from '@/domain/errors';
import type { Assignment } from '@/repositories/assignment-repository';
import type { AttendanceRecord } from '@/repositories/attendance-repository';
import type { Course } from '@/repositories/course-repository';
import type { Exam } from '@/repositories/exam-repository';
import type { GradeEntry } from '@/repositories/grade-repository';
import type { Semester } from '@/repositories/semester-repository';

export type AnalyticsInput = {
  courses: readonly Course[];
  grades: readonly GradeEntry[];
  assignments: readonly Assignment[];
  exams: readonly Exam[];
  attendance: readonly AttendanceRecord[];
  semesters: readonly Semester[];
  now: Date;
  periodId?: string | null;
};

export type AnalyticsTrendPoint = {
  label: string;
  value: number;
};

export type AnalyticsInsight = {
  id: string;
  kind: 'observation' | 'recommendation';
  text: string;
};

export type CourseAnalytics = {
  course: Course;
  gradeCount: number;
  averagePercentage: number | null;
  attendance: AttendanceCounts;
  attendanceLevel: ReturnType<typeof getAttendanceLevel>;
  assignmentCount: number;
  completedAssignments: number;
  overdueAssignments: number;
  upcomingExams: number;
  pastExams: number;
};

export type AnalyticsSummary = {
  periodId: string | null;
  periodLabel: string;
  cumulativeGpa: number | null;
  currentSemesterGpa: number | null;
  currentSemesterName: string | null;
  periodGpa: number | null;
  overallPercentage: number | null;
  activeCourseCount: number;
  archivedCourseCount: number;
  totalCourseCount: number;
  gradeEntryCount: number;
  gradeDistribution: { label: string; count: number }[];
  gpaTrend: AnalyticsTrendPoint[];
  performanceTrend: AnalyticsTrendPoint[];
  attendanceTrend: AnalyticsTrendPoint[];
  attendance: AttendanceCounts;
  assignmentCount: number;
  completedAssignments: number;
  pendingAssignments: number;
  overdueAssignments: number;
  assignmentCompletionPercentage: number | null;
  upcomingExams: number;
  pastScheduledExams: number;
  courses: CourseAnalytics[];
  insights: AnalyticsInsight[];
};

export function calculateAcademicAnalytics(input: AnalyticsInput): AnalyticsSummary {
  if (!Number.isFinite(input.now.getTime())) {
    throw new ValidationError('Analytics reference date must be valid.');
  }

  const selectedSemester =
    input.periodId == null
      ? null
      : input.semesters.find((semester) => semester.id === input.periodId) ?? null;
  if (input.periodId != null && !selectedSemester) {
    throw new ValidationError('The selected academic period is unavailable.');
  }

  const periodId = selectedSemester?.id ?? null;
  const periodLabel = selectedSemester?.name ?? 'All time';
  const gradeEntries = periodId
    ? input.grades.filter((entry) => entry.semesterId === periodId)
    : [...input.grades];
  const assignments = input.assignments.filter((assignment) =>
    isInPeriod(assignment.dueAt, selectedSemester)
  );
  const exams = input.exams.filter((exam) => isInPeriod(exam.startsAt, selectedSemester));
  const attendanceRecords = input.attendance.filter((record) =>
    isInPeriod(record.sessionDate, selectedSemester)
  );
  const gradeSummary = calculateGradeSummary(gradeEntries, DEFAULT_GRADING_SCALE);
  const cumulativeGpa = calculateGradeSummary(input.grades, DEFAULT_GRADING_SCALE).overallGpa;
  const currentSemester = input.semesters.find((semester) => semester.isCurrent);
  const currentSemesterGpa = currentSemester
    ? calculateGradeSummary(
        input.grades.filter((entry) => entry.semesterId === currentSemester.id),
        DEFAULT_GRADING_SCALE
      ).overallGpa
    : null;

  const activeCourseCount = input.courses.filter((course) => course.archivedAt === null).length;
  const archivedCourseCount = input.courses.length - activeCourseCount;
  const gradeDistribution = calculateGradeDistribution(gradeEntries);
  const gpaTrend = calculateGpaTrend(gradeEntries, input.semesters, selectedSemester);
  const performanceTrend = calculatePerformanceTrend(gradeEntries);
  const attendance = calculateAttendanceCounts(attendanceRecords);
  const attendanceTrend = calculateAttendanceTrend(attendanceRecords);
  const completedAssignments = assignments.filter(
    (assignment) => assignment.status === 'completed'
  ).length;
  const pendingAssignments = assignments.length - completedAssignments;
  const overdueAssignments = assignments.filter((assignment) =>
    isAssignmentOverdue(assignment, input.now)
  ).length;
  const upcomingExams = exams.filter(
    (exam) => Date.parse(exam.startsAt) >= input.now.getTime()
  ).length;
  const pastScheduledExams = exams.length - upcomingExams;
  const courses = input.courses.map((course) =>
    calculateCourseAnalytics(
      course,
      gradeEntries,
      attendanceRecords,
      assignments,
      exams,
      input.now
    )
  );
  const insights = createInsights(
    courses,
    attendance,
    overdueAssignments,
    performanceTrend,
    completedAssignments,
    assignments.length
  );

  return {
    periodId,
    periodLabel,
    cumulativeGpa,
    currentSemesterGpa,
    currentSemesterName: currentSemester?.name ?? null,
    periodGpa: gradeSummary.overallGpa,
    overallPercentage: gradeSummary.overallPercentage,
    activeCourseCount,
    archivedCourseCount,
    totalCourseCount: input.courses.length,
    gradeEntryCount: gradeEntries.length,
    gradeDistribution,
    gpaTrend,
    performanceTrend,
    attendanceTrend,
    attendance,
    assignmentCount: assignments.length,
    completedAssignments,
    pendingAssignments,
    overdueAssignments,
    assignmentCompletionPercentage:
      assignments.length === 0 ? null : (completedAssignments / assignments.length) * 100,
    upcomingExams,
    pastScheduledExams,
    courses,
    insights,
  };
}

function calculateGpaTrend(
  entries: readonly GradeEntry[],
  semesters: readonly Semester[],
  selectedSemester: Semester | null
): AnalyticsTrendPoint[] {
  if (!selectedSemester) {
    return [...semesters]
      .sort((first, second) => first.startDate.localeCompare(second.startDate))
      .flatMap((semester) => {
        const semesterEntries = entries.filter((entry) => entry.semesterId === semester.id);
        const gpa = calculateGradeSummary(semesterEntries, DEFAULT_GRADING_SCALE).overallGpa;
        return gpa === null ? [] : [{ label: semester.name, value: gpa }];
      });
  }

  const datedEntries = entries.filter(
    (entry): entry is GradeEntry & {
      assessmentDate: string;
      score: number;
      maxScore: number;
    } =>
      entry.assessmentDate !== null && entry.score !== null && entry.maxScore !== null
  );
  const byMonth = groupByMonth(datedEntries, (entry) => entry.assessmentDate);
  const cumulativeEntries: (GradeEntry & {
    assessmentDate: string;
    score: number;
    maxScore: number;
  })[] = [];
  return [...byMonth.entries()].sort(([first], [second]) => first.localeCompare(second)).flatMap(([month, monthEntries]) => {
    cumulativeEntries.push(...monthEntries);
    const gpa = calculateGradeSummary(
      cumulativeEntries,
      DEFAULT_GRADING_SCALE
    ).overallGpa;
    return gpa === null ? [] : [{ label: formatMonth(month), value: gpa }];
  });
}

function calculateCourseAnalytics(
  course: Course,
  grades: readonly GradeEntry[],
  attendance: readonly AttendanceRecord[],
  assignments: readonly Assignment[],
  exams: readonly Exam[],
  now: Date
): CourseAnalytics {
  const courseGrades = grades.filter((entry) => entry.courseId === course.id);
  const scoredEntries = courseGrades.filter(
    (entry): entry is GradeEntry & { score: number; maxScore: number } =>
      entry.score !== null && entry.maxScore !== null
  );
  const totalScore = scoredEntries.reduce((total, entry) => total + entry.score, 0);
  const totalMaximum = scoredEntries.reduce((total, entry) => total + entry.maxScore, 0);
  const courseAttendance = attendance.filter((record) => record.courseId === course.id);
  const attendanceCounts = calculateAttendanceCounts(courseAttendance);
  const courseAssignments = assignments.filter((assignment) => assignment.courseId === course.id);
  const courseExams = exams.filter((exam) => exam.courseId === course.id);

  return {
    course,
    gradeCount: courseGrades.length,
    averagePercentage:
      totalMaximum === 0 ? null : calculateAssessmentPercentage(totalScore, totalMaximum),
    attendance: attendanceCounts,
    attendanceLevel: getAttendanceLevel(attendanceCounts.attendancePercentage),
    assignmentCount: courseAssignments.length,
    completedAssignments: courseAssignments.filter(
      (assignment) => assignment.status === 'completed'
    ).length,
    overdueAssignments: courseAssignments.filter((assignment) =>
      isAssignmentOverdue(assignment, now)
    ).length,
    upcomingExams: courseExams.filter(
      (exam) => Date.parse(exam.startsAt) >= now.getTime()
    ).length,
    pastExams: courseExams.filter((exam) => Date.parse(exam.startsAt) < now.getTime()).length,
  };
}

function calculateGradeDistribution(
  entries: readonly GradeEntry[]
): { label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    const label = entry.grade.trim().toUpperCase();
    if (label.length === 0) continue;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((first, second) => first.label.localeCompare(second.label));
}

function calculatePerformanceTrend(
  entries: readonly GradeEntry[]
): AnalyticsTrendPoint[] {
  const scored = entries.filter(
    (entry): entry is GradeEntry & { score: number; maxScore: number; assessmentDate: string } =>
      entry.score !== null &&
      entry.maxScore !== null &&
      entry.assessmentDate !== null
  );
  const byMonth = groupByMonth(scored, (entry) => entry.assessmentDate);
  let totalScore = 0;
  let totalMaximum = 0;
  return [...byMonth.entries()]
    .sort(([first], [second]) => first.localeCompare(second))
    .map(([month, monthEntries]) => {
      totalScore += monthEntries.reduce((total, entry) => total + entry.score, 0);
      totalMaximum += monthEntries.reduce((total, entry) => total + entry.maxScore, 0);
      return {
        label: formatMonth(month),
        value: calculateAssessmentPercentage(totalScore, totalMaximum),
      };
    });
}

function calculateAttendanceTrend(
  records: readonly AttendanceRecord[]
): AnalyticsTrendPoint[] {
  const monthGroups = new Map<string, AttendanceRecord[]>();
  for (const record of records) {
    const month = record.sessionDate.slice(0, 7);
    const group = monthGroups.get(month);
    if (group) group.push(record);
    else monthGroups.set(month, [record]);
  }
  return [...monthGroups.entries()]
    .sort(([first], [second]) => first.localeCompare(second))
    .flatMap(([month, monthRecords]) => {
      const percentage = calculateAttendanceCounts(monthRecords).attendancePercentage;
      return percentage === null
        ? []
        : [{ label: formatMonth(month), value: percentage }];
    });
}

function createInsights(
  courses: readonly CourseAnalytics[],
  attendance: AttendanceCounts,
  overdueAssignments: number,
  performanceTrend: readonly AnalyticsTrendPoint[],
  completedAssignments: number,
  assignmentCount: number
): AnalyticsInsight[] {
  const insights: AnalyticsInsight[] = [];
  const comparableCourses = courses
    .filter((course) => course.averagePercentage !== null)
    .sort((first, second) => (second.averagePercentage ?? 0) - (first.averagePercentage ?? 0));

  if (comparableCourses.length >= 2) {
    const strongest = comparableCourses[0];
    const weakest = comparableCourses[comparableCourses.length - 1];
    if (strongest && weakest) {
      insights.push({
        id: 'strongest-course',
        kind: 'observation',
        text: `Your highest recorded assessment average is in ${strongest.course.name} (${formatPercentage(strongest.averagePercentage)}).`,
      });
      insights.push({
        id: 'weakest-course',
        kind: 'observation',
        text: `Your lowest recorded assessment average is in ${weakest.course.name} (${formatPercentage(weakest.averagePercentage)}).`,
      });
    }
  }

  if (
    attendance.attendancePercentage !== null &&
    attendance.attendancePercentage < ATTENDANCE_THRESHOLDS.warning
  ) {
    insights.push({
      id: 'attendance-needs-attention',
      kind: 'recommendation',
      text: `Recorded attendance is ${formatPercentage(attendance.attendancePercentage)}. Consider prioritizing upcoming classes.`,
    });
  }

  if (overdueAssignments > 0) {
    insights.push({
      id: 'overdue-assignments',
      kind: 'recommendation',
      text: `You have ${overdueAssignments} overdue ${overdueAssignments === 1 ? 'assignment' : 'assignments'}. Review their deadlines and plan the next steps.`,
    });
  }

  if (performanceTrend.length >= 2) {
    const first = performanceTrend[0];
    const last = performanceTrend[performanceTrend.length - 1];
    if (first && last && Math.abs(last.value - first.value) >= 1) {
      const direction = last.value > first.value ? 'increased' : 'decreased';
      insights.push({
        id: 'grade-trend',
        kind: 'observation',
        text: `Your recorded overall grade average has ${direction} by ${Math.abs(last.value - first.value).toFixed(1)} percentage points across the selected period.`,
      });
    }
  }

  if (assignmentCount > 0) {
    insights.push({
      id: 'assignment-progress',
      kind: 'observation',
      text: `You have completed ${completedAssignments} of ${assignmentCount} recorded assignments.`,
    });
  }
  return insights;
}

function isInPeriod(value: string, semester: Semester | null): boolean {
  if (!semester) return true;
  const date = value.slice(0, 10);
  return date >= semester.startDate && date <= semester.endDate;
}

function groupByMonth<T>(
  entries: readonly T[],
  getDate: (entry: T) => string
): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const entry of entries) {
    const month = getDate(entry).slice(0, 7);
    const group = groups.get(month);
    if (group) group.push(entry);
    else groups.set(month, [entry]);
  }
  return groups;
}

function formatMonth(value: string): string {
  return new Intl.DateTimeFormat(undefined, { month: 'short', year: '2-digit' }).format(
    new Date(`${value}-15T12:00:00`)
  );
}

function formatPercentage(value: number | null): string {
  return value === null ? 'unavailable' : `${value.toFixed(1)}%`;
}
