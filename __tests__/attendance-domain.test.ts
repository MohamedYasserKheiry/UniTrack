import {
  calculateAttendanceCounts,
  calculateCourseAttendanceSummary,
  calculateOverallAttendanceSummary,
  getAttendanceLevel,
} from '@/domain/attendance';

describe('attendance calculations', () => {
  it('calculates full and zero attendance without rounding the underlying percentage', () => {
    expect(calculateAttendanceCounts([{ status: 'PRESENT' }, { status: 'PRESENT' }]))
      .toMatchObject({
        totalRecordedSessions: 2,
        attendedSessions: 2,
        attendancePercentage: 100,
      });
    expect(calculateAttendanceCounts([{ status: 'ABSENT' }, { status: 'ABSENT' }]))
      .toMatchObject({
        totalRecordedSessions: 2,
        absentSessions: 2,
        attendancePercentage: 0,
      });
  });

  it('counts late attendance, excludes excused sessions, and reports decimal percentages', () => {
    const summary = calculateAttendanceCounts([
      { status: 'PRESENT' },
      { status: 'LATE' },
      { status: 'ABSENT' },
      { status: 'EXCUSED' },
    ]);

    expect(summary).toMatchObject({
      totalRecordedSessions: 4,
      eligibleSessions: 3,
      attendedSessions: 2,
      presentSessions: 1,
      lateSessions: 1,
      absentSessions: 1,
      excusedSessions: 1,
      attendancePercentage: (2 / 3) * 100,
    });
    expect(Number.isFinite(summary.attendancePercentage)).toBe(true);
  });

  it('weights the overall percentage by eligible session counts, not course averages', () => {
    const shortCourse = calculateCourseAttendanceSummary('short', 'Short course', [
      { status: 'PRESENT' },
      { status: 'ABSENT' },
    ]);
    const longCourse = calculateCourseAttendanceSummary(
      'long',
      'Long course',
      [
        ...Array.from({ length: 19 }, () => ({ status: 'PRESENT' as const })),
        { status: 'ABSENT' },
      ]
    );

    const overall = calculateOverallAttendanceSummary([shortCourse, longCourse]);
    expect(overall.attendancePercentage).toBeCloseTo((20 / 22) * 100);
    expect(overall.attendancePercentage).not.toBeCloseTo(
      ((shortCourse.attendancePercentage ?? 0) + (longCourse.attendancePercentage ?? 0)) / 2
    );
    expect(overall.coursesWithRecords).toBe(2);
  });

  it('keeps empty and excused-only records unavailable instead of dividing by zero', () => {
    const emptyCourse = calculateCourseAttendanceSummary('empty', 'Empty', []);
    const excusedCourse = calculateCourseAttendanceSummary('excused', 'Excused', [
      { status: 'EXCUSED' },
      { status: 'EXCUSED' },
    ]);
    const emptyOverall = calculateOverallAttendanceSummary([]);
    const excusedOverall = calculateOverallAttendanceSummary([excusedCourse]);

    expect(emptyCourse.attendancePercentage).toBeNull();
    expect(excusedCourse.attendancePercentage).toBeNull();
    expect(emptyOverall.attendancePercentage).toBeNull();
    expect(excusedOverall.attendancePercentage).toBeNull();
    expect(getAttendanceLevel(null)).toBe('unavailable');
  });

  it('classifies the configured warning and critical threshold boundaries', () => {
    expect(getAttendanceLevel(75)).toBe('normal');
    expect(getAttendanceLevel(74.99)).toBe('warning');
    expect(getAttendanceLevel(60)).toBe('warning');
    expect(getAttendanceLevel(59.99)).toBe('critical');
  });
});
