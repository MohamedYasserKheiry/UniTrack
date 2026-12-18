import { ValidationError } from '@/domain/errors';
import { calculateGpa } from '@/domain/gpa';
import {
  normalizeGradingScale,
  resolveGrade,
  type GradingScale,
} from '@/domain/grading-scale';
import { validateNonNegativeNumber } from '@/domain/validation';

export type GradeCalculationEntry = {
  courseId: string;
  semesterId: string | null;
  courseNameSnapshot: string;
  courseCreditsSnapshot: number;
  title: string;
  grade: string;
  gradePoints: number | null;
  score: number | null;
  maxScore: number | null;
  assessmentDate: string | null;
  recordedAt: string;
};

export type CourseGradeResult = {
  courseId: string;
  semesterId: string | null;
  courseName: string;
  credits: number;
  assessmentCount: number;
  percentage: number | null;
  letterGrade: string | null;
  gradePoints: number | null;
};

export type GradeSummary = {
  overallGpa: number | null;
  overallPercentage: number | null;
  courseCount: number;
  assessmentCount: number;
  gradeEntryCount: number;
  bestCourse: CourseGradeResult | null;
  lowestCourse: CourseGradeResult | null;
  courses: CourseGradeResult[];
};

export function calculateAssessmentPercentage(score: number, maxScore: number): number {
  const validScore = validateNonNegativeNumber(score, 'Score obtained');
  const validMaxScore = validateNonNegativeNumber(maxScore, 'Maximum score');
  if (validMaxScore === 0) {
    throw new ValidationError('Maximum score must be greater than zero.');
  }
  if (validScore > validMaxScore) {
    throw new ValidationError('Score obtained must not exceed the maximum score.');
  }
  return (validScore / validMaxScore) * 100;
}

export function calculateGradeSummary(
  entries: readonly GradeCalculationEntry[],
  gradingScale: GradingScale
): GradeSummary {
  const scale = normalizeGradingScale(gradingScale);
  const groups = new Map<string, GradeCalculationEntry[]>();
  let totalScore = 0;
  let totalMaxScore = 0;
  let assessmentCount = 0;

  for (const entry of entries) {
    const credits = validateNonNegativeNumber(
      entry.courseCreditsSnapshot,
      'Course credit snapshot'
    );
    if ((entry.score === null) !== (entry.maxScore === null)) {
      throw new ValidationError('An assessment must include both a score and a maximum score.');
    }
    if (entry.score !== null && entry.maxScore !== null) {
      calculateAssessmentPercentage(entry.score, entry.maxScore);
      totalScore += entry.score;
      totalMaxScore += entry.maxScore;
      assessmentCount += 1;
    }

    const key = JSON.stringify([entry.courseId, entry.semesterId]);
    const group = groups.get(key);
    if (group) group.push({ ...entry, courseCreditsSnapshot: credits });
    else groups.set(key, [{ ...entry, courseCreditsSnapshot: credits }]);
  }

  const courses: CourseGradeResult[] = [];
  for (const group of groups.values()) {
    const assessments = group.filter((entry) => entry.score !== null && entry.maxScore !== null);
    const latest = [...group].sort((first, second) => second.recordedAt.localeCompare(first.recordedAt))[0];
    if (!latest) continue;

    if (assessments.length > 0) {
      const score = assessments.reduce((sum, entry) => sum + (entry.score ?? 0), 0);
      const maxScore = assessments.reduce((sum, entry) => sum + (entry.maxScore ?? 0), 0);
      const percentage = calculateAssessmentPercentage(score, maxScore);
      const grade = resolveGrade(percentage, scale);
      courses.push({
        courseId: latest.courseId,
        semesterId: latest.semesterId,
        courseName: latest.courseNameSnapshot,
        credits: latest.courseCreditsSnapshot,
        assessmentCount: assessments.length,
        percentage,
        letterGrade: grade.label,
        gradePoints: grade.points,
      });
      continue;
    }

    const legacy = [...group].sort(
      (first, second) => second.recordedAt.localeCompare(first.recordedAt)
    ).find((entry) => entry.grade.trim().length > 0 || entry.gradePoints !== null);
    if (legacy) {
      const legacyPoints =
        legacy.gradePoints !== null &&
        legacy.gradePoints >= 0 &&
        legacy.gradePoints <= 4
          ? legacy.gradePoints
          : null;
      courses.push({
        courseId: legacy.courseId,
        semesterId: legacy.semesterId,
        courseName: legacy.courseNameSnapshot,
        credits: legacy.courseCreditsSnapshot,
        assessmentCount: 0,
        percentage: null,
        letterGrade: legacy.grade,
        gradePoints: legacyPoints,
      });
    }
  }

  const gradedCourses = courses.filter(
    (course): course is CourseGradeResult & { percentage: number } =>
      course.percentage !== null
  );
  const eligibleGpaEntries = courses
    .filter((course) => course.credits > 0 && course.gradePoints !== null)
    .map((course) => ({ credits: course.credits, gradePoints: course.gradePoints }));

  return {
    overallGpa: calculateGpa(eligibleGpaEntries),
    overallPercentage:
      totalMaxScore === 0 ? null : calculateAssessmentPercentage(totalScore, totalMaxScore),
    courseCount: new Set(courses.map((course) => course.courseId)).size,
    assessmentCount,
    gradeEntryCount: entries.length,
    bestCourse: gradedCourses.reduce<CourseGradeResult | null>(
      (best, course) =>
        best === null || best.percentage === null || course.percentage > best.percentage
          ? course
          : best,
      null
    ),
    lowestCourse: gradedCourses.reduce<CourseGradeResult | null>(
      (lowest, course) =>
        lowest === null || lowest.percentage === null || course.percentage < lowest.percentage
          ? course
          : lowest,
      null
    ),
    courses: courses.sort((first, second) => first.courseName.localeCompare(second.courseName)),
  };
}
