import { calculateAcademicAnalytics } from '@/domain/analytics';
import type { Assignment } from '@/repositories/assignment-repository';
import type { AttendanceRecord } from '@/repositories/attendance-repository';
import type { Course } from '@/repositories/course-repository';
import type { Exam } from '@/repositories/exam-repository';
import type { GradeEntry } from '@/repositories/grade-repository';
import type { Semester } from '@/repositories/semester-repository';

const now = new Date('2026-12-19T12:00:00.000Z');
const semesterOne: Semester = {
  id: 'semester-one',
  name: 'Spring 2026',
  startDate: '2026-01-01',
  endDate: '2026-05-31',
  isCurrent: false,
  createdAt: '',
  updatedAt: '',
};
const semesterTwo: Semester = {
  id: 'semester-two',
  name: 'Fall 2026',
  startDate: '2026-06-01',
  endDate: '2026-12-31',
  isCurrent: true,
  createdAt: '',
  updatedAt: '',
};
const courses: Course[] = [
  {
    id: 'course-a',
    semesterId: semesterTwo.id,
    name: 'Database Systems',
    code: null,
    credits: 3,
    archivedAt: null,
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'course-b',
    semesterId: semesterOne.id,
    name: 'Statistics',
    code: null,
    credits: 2,
    archivedAt: null,
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'course-c',
    semesterId: null,
    name: 'Archived Elective',
    code: null,
    credits: 1,
    archivedAt: '2026-01-01T00:00:00.000Z',
    createdAt: '',
    updatedAt: '',
  },
];

function grade(
  id: string,
  courseId: string,
  semesterId: string,
  assessmentDate: string,
  score: number,
  gradeLabel: string
): GradeEntry {
  const course = courses.find((item) => item.id === courseId);
  return {
    id,
    courseId,
    semesterId,
    title: id,
    courseNameSnapshot: course?.name ?? 'Unknown course',
    courseCreditsSnapshot: course?.credits ?? 0,
    score,
    maxScore: 10,
    assessmentDate,
    grade: gradeLabel,
    gradePoints: gradeLabel === 'A' ? 4 : gradeLabel === 'B' ? 3 : gradeLabel === 'D' ? 1 : 0,
    notes: null,
    recordedAt: `${assessmentDate}T12:00:00.000Z`,
    createdAt: '',
    updatedAt: '',
  };
}

const grades = [
  grade('grade-a1', 'course-a', semesterOne.id, '2026-02-02', 8, 'B'),
  grade('grade-a2', 'course-a', semesterOne.id, '2026-03-02', 9, 'B'),
  grade('grade-b1', 'course-b', semesterOne.id, '2026-03-02', 6, 'D'),
  grade('grade-a3', 'course-a', semesterTwo.id, '2026-10-02', 10, 'A'),
];

const assignments: Assignment[] = [
  {
    id: 'assignment-complete',
    courseId: 'course-a',
    title: 'Completed report',
    description: null,
    dueAt: '2026-12-05T12:00:00.000Z',
    status: 'completed',
    priority: 'medium',
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'assignment-overdue',
    courseId: 'course-a',
    title: 'Overdue lab',
    description: null,
    dueAt: '2026-12-15T12:00:00.000Z',
    status: 'todo',
    priority: 'high',
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'assignment-pending',
    courseId: 'course-b',
    title: 'Upcoming essay',
    description: null,
    dueAt: '2026-12-25T12:00:00.000Z',
    status: 'in_progress',
    priority: 'low',
    createdAt: '',
    updatedAt: '',
  },
];

const exams: Exam[] = [
  {
    id: 'exam-past',
    courseId: 'course-b',
    title: 'Midterm',
    startsAt: '2026-12-01T09:00:00.000Z',
    endsAt: '2026-12-01T10:00:00.000Z',
    location: null,
    notes: null,
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'exam-upcoming',
    courseId: 'course-a',
    title: 'Final',
    startsAt: '2026-12-20T09:00:00.000Z',
    endsAt: '2026-12-20T10:00:00.000Z',
    location: null,
    notes: null,
    createdAt: '',
    updatedAt: '',
  },
];

const attendance: AttendanceRecord[] = [
  attendanceRecord('attendance-present', 'course-a', '2026-10-10', 'PRESENT'),
  attendanceRecord('attendance-late', 'course-a', '2026-11-10', 'LATE'),
  attendanceRecord('attendance-excused', 'course-a', '2026-11-17', 'EXCUSED'),
  attendanceRecord('attendance-absent', 'course-b', '2026-11-20', 'ABSENT'),
];

function attendanceRecord(
  id: string,
  courseId: string,
  sessionDate: string,
  status: AttendanceRecord['status']
): AttendanceRecord {
  const course = courses.find((item) => item.id === courseId);
  return {
    id,
    courseId,
    courseName: course?.name ?? 'Unknown course',
    sessionDate,
    sessionStartTime: '09:00',
    sessionEndTime: '10:00',
    status,
    notes: null,
    createdAt: '',
    updatedAt: '',
  };
}

function createAnalytics(periodId: string | null = null) {
  return calculateAcademicAnalytics({
    courses,
    grades,
    assignments,
    exams,
    attendance,
    semesters: [semesterOne, semesterTwo],
    now,
    periodId,
  });
}

describe('academic analytics domain', () => {
  it('calculates credit-weighted GPA, score-weighted average, counts, and comparisons', () => {
    const analytics = createAnalytics();

    expect(analytics.cumulativeGpa).toBeCloseTo(2.875);
    expect(analytics.currentSemesterGpa).toBe(4);
    expect(analytics.currentSemesterName).toBe('Fall 2026');
    expect(analytics.periodGpa).toBe(analytics.cumulativeGpa);
    expect(analytics.overallPercentage).toBe(82.5);
    expect(analytics.totalCourseCount).toBe(3);
    expect(analytics.activeCourseCount).toBe(2);
    expect(analytics.archivedCourseCount).toBe(1);
    expect(analytics.gradeEntryCount).toBe(4);
    expect(analytics.courses.find((item) => item.course.id === 'course-a')?.averagePercentage)
      .toBeCloseTo(90);
    expect(analytics.courses.find((item) => item.course.id === 'course-b')?.averagePercentage)
      .toBe(60);
    expect(analytics.gradeDistribution).toEqual([
      { label: 'A', count: 1 },
      { label: 'B', count: 2 },
      { label: 'D', count: 1 },
    ]);
  });

  it('derives assignment, exam-schedule, and attendance statistics from their records', () => {
    const analytics = createAnalytics();

    expect(analytics).toMatchObject({
      assignmentCount: 3,
      completedAssignments: 1,
      pendingAssignments: 2,
      overdueAssignments: 1,
      upcomingExams: 1,
      pastScheduledExams: 1,
      attendance: {
        totalRecordedSessions: 4,
        attendedSessions: 2,
        absentSessions: 1,
        excusedSessions: 1,
      },
    });
    expect(analytics.assignmentCompletionPercentage).toBeCloseTo(100 / 3);
    expect(analytics.attendance.attendancePercentage).toBeCloseTo(200 / 3);
    expect(analytics.insights).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'strongest-course' }),
        expect.objectContaining({ id: 'weakest-course' }),
        expect.objectContaining({ id: 'attendance-needs-attention' }),
        expect.objectContaining({ id: 'overdue-assignments' }),
      ])
    );
    expect(analytics.courses.find((item) => item.course.id === 'course-a')).toMatchObject({
      upcomingExams: 1,
      completedAssignments: 1,
      overdueAssignments: 1,
      attendance: { attendancePercentage: 100 },
    });
  });

  it('creates chronological GPA, score, and monthly attendance trends from recorded dates', () => {
    const analytics = createAnalytics();

    expect(analytics.gpaTrend.map((point) => point.label)).toEqual([
      'Spring 2026',
      'Fall 2026',
    ]);
    expect(analytics.gpaTrend.map((point) => point.value)).toEqual([2.2, 4]);
    expect(analytics.performanceTrend.map((point) => point.value)).toEqual([
      80,
      76.66666666666667,
      82.5,
    ]);
    expect(analytics.attendanceTrend.map((point) => point.value)).toEqual([100, 50]);
    expect(analytics.insights).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 'grade-trend' })])
    );
  });

  it('filters grades by recorded semester and other records by semester dates', () => {
    const analytics = createAnalytics(semesterTwo.id);

    expect(analytics.periodLabel).toBe('Fall 2026');
    expect(analytics.periodGpa).toBe(4);
    expect(analytics.overallPercentage).toBe(100);
    expect(analytics.gradeEntryCount).toBe(1);
    expect(analytics.assignmentCount).toBe(3);
    expect(analytics.upcomingExams).toBe(1);
    expect(analytics.pastScheduledExams).toBe(1);
    expect(analytics.attendance.totalRecordedSessions).toBe(4);
    expect(analytics.gpaTrend).toHaveLength(1);
  });

  it('returns explicit unavailable values for empty and legacy grade data', () => {
    const empty = calculateAcademicAnalytics({
      courses: [],
      grades: [],
      assignments: [],
      exams: [],
      attendance: [],
      semesters: [],
      now,
    });
    expect(empty.periodGpa).toBeNull();
    expect(empty.overallPercentage).toBeNull();
    expect(empty.assignmentCompletionPercentage).toBeNull();
    expect(empty.attendance.attendancePercentage).toBeNull();
    expect(empty.insights).toEqual([]);
    expect(empty.gradeDistribution).toEqual([]);

    const legacy = {
      ...grades[0]!,
      score: null,
      maxScore: null,
      assessmentDate: null,
      grade: 'B',
    };
    const legacySummary = calculateAcademicAnalytics({
      courses: [courses[0]!],
      grades: [legacy],
      assignments: [],
      exams: [],
      attendance: [],
      semesters: [semesterOne],
      now,
    });
    expect(legacySummary.overallPercentage).toBeNull();
    expect(legacySummary.performanceTrend).toEqual([]);
    expect(legacySummary.gradeDistribution).toEqual([{ label: 'B', count: 1 }]);
  });

  it('rejects unknown academic periods and invalid assessment values', () => {
    expect(() => createAnalytics('unknown-semester')).toThrow(
      'The selected academic period is unavailable.'
    );
    expect(() =>
      calculateAcademicAnalytics({
        courses,
        grades: [{ ...grades[0]!, score: 11 }],
        assignments,
        exams,
        attendance,
        semesters: [semesterOne, semesterTwo],
        now,
      })
    ).toThrow('Score obtained must not exceed the maximum score.');
  });
});
