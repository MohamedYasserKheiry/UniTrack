export const ATTENDANCE_STATUSES = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'] as const;

export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];
export type AttendanceLevel = 'normal' | 'warning' | 'critical' | 'unavailable';

export const ATTENDANCE_THRESHOLDS = {
  warning: 75,
  critical: 60,
} as const;

export type AttendanceCounts = {
  totalRecordedSessions: number;
  presentSessions: number;
  absentSessions: number;
  lateSessions: number;
  excusedSessions: number;
  eligibleSessions: number;
  attendedSessions: number;
  attendancePercentage: number | null;
};

export type CourseAttendanceSummary = AttendanceCounts & {
  courseId: string;
  courseName: string;
  level: AttendanceLevel;
};

export type OverallAttendanceSummary = AttendanceCounts & {
  coursesWithRecords: number;
  level: AttendanceLevel;
};

export function isAttendanceStatus(value: unknown): value is AttendanceStatus {
  return (
    typeof value === 'string' &&
    ATTENDANCE_STATUSES.some((status) => status === value)
  );
}

export function calculateAttendanceCounts(
  records: readonly { status: AttendanceStatus }[]
): AttendanceCounts {
  const counts = {
    PRESENT: 0,
    ABSENT: 0,
    LATE: 0,
    EXCUSED: 0,
  };

  for (const record of records) counts[record.status] += 1;
  return calculateAttendanceCountsFromStatusCounts(counts);
}

export function calculateAttendanceCountsFromStatusCounts(
  counts: Record<AttendanceStatus, number>
): AttendanceCounts {
  const totalRecordedSessions =
    counts.PRESENT + counts.ABSENT + counts.LATE + counts.EXCUSED;
  const eligibleSessions = totalRecordedSessions - counts.EXCUSED;
  const attendedSessions = counts.PRESENT + counts.LATE;

  return {
    totalRecordedSessions,
    presentSessions: counts.PRESENT,
    absentSessions: counts.ABSENT,
    lateSessions: counts.LATE,
    excusedSessions: counts.EXCUSED,
    eligibleSessions,
    attendedSessions,
    attendancePercentage:
      eligibleSessions === 0 ? null : (attendedSessions / eligibleSessions) * 100,
  };
}

export function calculateCourseAttendanceSummary(
  courseId: string,
  courseName: string,
  records: readonly { status: AttendanceStatus }[]
): CourseAttendanceSummary {
  const counts = calculateAttendanceCounts(records);
  return {
    courseId,
    courseName,
    ...counts,
    level: getAttendanceLevel(counts.attendancePercentage),
  };
}

export function calculateOverallAttendanceSummary(
  courses: readonly CourseAttendanceSummary[]
): OverallAttendanceSummary {
  const counts = courses.reduce<AttendanceCounts>(
    (total, course) => ({
      totalRecordedSessions: total.totalRecordedSessions + course.totalRecordedSessions,
      presentSessions: total.presentSessions + course.presentSessions,
      absentSessions: total.absentSessions + course.absentSessions,
      lateSessions: total.lateSessions + course.lateSessions,
      excusedSessions: total.excusedSessions + course.excusedSessions,
      eligibleSessions: total.eligibleSessions + course.eligibleSessions,
      attendedSessions: total.attendedSessions + course.attendedSessions,
      attendancePercentage: null,
    }),
    {
      totalRecordedSessions: 0,
      presentSessions: 0,
      absentSessions: 0,
      lateSessions: 0,
      excusedSessions: 0,
      eligibleSessions: 0,
      attendedSessions: 0,
      attendancePercentage: null,
    }
  );
  counts.attendancePercentage =
    counts.eligibleSessions === 0
      ? null
      : (counts.attendedSessions / counts.eligibleSessions) * 100;

  return {
    ...counts,
    coursesWithRecords: courses.length,
    level: getAttendanceLevel(counts.attendancePercentage),
  };
}

export function getAttendanceLevel(percentage: number | null): AttendanceLevel {
  if (percentage === null) return 'unavailable';
  if (percentage < ATTENDANCE_THRESHOLDS.critical) return 'critical';
  if (percentage < ATTENDANCE_THRESHOLDS.warning) return 'warning';
  return 'normal';
}
