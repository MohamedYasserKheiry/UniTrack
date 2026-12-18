import { ValidationError } from '@/domain/errors';
import {
  calculateAssessmentPercentage,
  calculateGradeSummary,
  type GradeCalculationEntry,
} from '@/domain/grade-calculations';
import { DEFAULT_GRADING_SCALE, normalizeGradingScale, resolveGrade } from '@/domain/grading-scale';

function entry(
  courseId: string,
  options: Partial<GradeCalculationEntry> = {}
): GradeCalculationEntry {
  return {
    courseId,
    semesterId: 'semester-1',
    courseNameSnapshot: courseId,
    courseCreditsSnapshot: 3,
    title: 'Assessment',
    grade: 'A',
    gradePoints: 4,
    score: 90,
    maxScore: 100,
    assessmentDate: '2027-04-01',
    recordedAt: '2027-04-01T12:00:00.000Z',
    ...options,
  };
}

describe('grade calculations', () => {
  it('calculates assessment percentages and rejects invalid score ranges', () => {
    expect(calculateAssessmentPercentage(17.5, 20)).toBeCloseTo(87.5);
    expect(() => calculateAssessmentPercentage(-1, 20)).toThrow(ValidationError);
    expect(() => calculateAssessmentPercentage(21, 20)).toThrow(ValidationError);
    expect(() => calculateAssessmentPercentage(1, 0)).toThrow(ValidationError);
  });

  it('converts every default percentage boundary including decimals and 100 percent', () => {
    const scale = normalizeGradingScale(DEFAULT_GRADING_SCALE);
    const cases = [
      [0, 'F', 0],
      [59.99, 'F', 0],
      [60, 'D', 1],
      [69.99, 'D', 1],
      [70, 'C', 2],
      [79.99, 'C', 2],
      [80, 'B', 3],
      [89.99, 'B', 3],
      [90, 'A', 4],
      [100, 'A', 4],
    ] as const;

    for (const [percentage, label, points] of cases) {
      expect(resolveGrade(percentage, scale)).toMatchObject({ label, points });
    }
    expect(() => resolveGrade(100.01, scale)).toThrow(ValidationError);
  });

  it('accepts a caller-configured percentage scale', () => {
    const customScale = normalizeGradingScale([
      { label: 'HD', minimumPercentage: 85, points: 4 },
      { label: 'P', minimumPercentage: 50, points: 2 },
      { label: 'N', minimumPercentage: 0, points: 0 },
    ]);

    expect(resolveGrade(88.5, customScale)).toMatchObject({ label: 'HD', points: 4 });
    expect(resolveGrade(70, customScale)).toMatchObject({ label: 'P', points: 2 });
  });

  it('weights course results by assessment maximums and GPA by course credits', () => {
    const summary = calculateGradeSummary(
      [
        entry('course-low', {
          title: 'Quiz',
          score: 9,
          maxScore: 10,
          courseCreditsSnapshot: 3,
        }),
        entry('course-low', {
          title: 'Final',
          score: 10,
          maxScore: 20,
          courseCreditsSnapshot: 3,
          assessmentDate: '2027-05-01',
          recordedAt: '2027-05-01T12:00:00.000Z',
        }),
        entry('course-high', {
          courseNameSnapshot: 'Course high',
          score: 45,
          maxScore: 50,
          courseCreditsSnapshot: 4,
        }),
      ],
      DEFAULT_GRADING_SCALE
    );

    expect(summary.overallPercentage).toBeCloseTo(64 / 80 * 100);
    expect(summary.overallGpa).toBeCloseTo(19 / 7);
    expect(summary.assessmentCount).toBe(3);
    expect(summary.courseCount).toBe(2);
    expect(summary.bestCourse).toMatchObject({
      courseId: 'course-high',
      percentage: 90,
      letterGrade: 'A',
    });
    expect(summary.lowestCourse).toMatchObject({
      courseId: 'course-low',
      percentage: 19 / 30 * 100,
      letterGrade: 'D',
      gradePoints: 1,
    });
  });

  it('excludes missing grades and zero-credit courses without producing invalid GPAs', () => {
    const summary = calculateGradeSummary(
      [
        entry('course-no-grade', {
          score: null,
          maxScore: null,
          grade: '',
          gradePoints: null,
        }),
        entry('course-zero-credit', { courseCreditsSnapshot: 0 }),
      ],
      DEFAULT_GRADING_SCALE
    );

    expect(summary.overallGpa).toBeNull();
    expect(summary.courseCount).toBe(1);
    expect(Number.isNaN(summary.overallGpa)).toBe(false);
    expect(Number.isFinite(summary.overallPercentage ?? 0)).toBe(true);
  });

  it('preserves valid legacy grade points without inventing a percentage', () => {
    const summary = calculateGradeSummary(
      [
        entry('legacy-course', {
          courseNameSnapshot: 'Legacy course',
          score: null,
          maxScore: null,
          assessmentDate: null,
          grade: 'B',
          gradePoints: 3,
        }),
      ],
      DEFAULT_GRADING_SCALE
    );

    expect(summary.overallGpa).toBe(3);
    expect(summary.overallPercentage).toBeNull();
    expect(summary.courses).toEqual([
      expect.objectContaining({
        courseName: 'Legacy course',
        percentage: null,
        letterGrade: 'B',
        gradePoints: 3,
      }),
    ]);
  });

  it('does not include a legacy point value outside the displayed 4.0 scale', () => {
    const summary = calculateGradeSummary(
      [
        entry('legacy-course', {
          score: null,
          maxScore: null,
          assessmentDate: null,
          grade: 'HD',
          gradePoints: 5,
        }),
      ],
      DEFAULT_GRADING_SCALE
    );

    expect(summary.overallGpa).toBeNull();
    expect(summary.courses[0]).toMatchObject({ letterGrade: 'HD', gradePoints: null });
  });
});
