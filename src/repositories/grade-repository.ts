import type { SQLiteBindValue } from 'expo-sqlite';

import { ConflictError, ValidationError } from '@/domain/errors';
import {
  calculateGradeSummary,
  type CourseGradeResult,
  type GradeSummary,
} from '@/domain/grade-calculations';
import {
  DEFAULT_GRADING_SCALE,
  normalizeGradingScale,
  resolveGrade,
  type GradingScale,
  type NormalizedGradingScale,
} from '@/domain/grading-scale';
import {
  normalizeIdentifier,
  normalizeIsoDate,
  normalizeOptionalText,
  normalizeRequiredText,
  validateNonNegativeNumber,
} from '@/domain/validation';
import {
  generateRecordId,
  type TransactionalRepositoryDatabase,
  withRepositoryError,
} from '@/repositories/repository-utils';

export type GradeEntry = {
  id: string;
  courseId: string;
  semesterId: string | null;
  title: string;
  courseNameSnapshot: string;
  courseCreditsSnapshot: number;
  score: number | null;
  maxScore: number | null;
  assessmentDate: string | null;
  grade: string;
  gradePoints: number | null;
  notes: string | null;
  recordedAt: string;
  createdAt: string;
  updatedAt: string;
};

export type CreateGradeEntryInput = {
  courseId: string;
  semesterId?: string | null;
  title: string;
  score: number;
  maxScore: number;
  assessmentDate: string;
  notes?: string | null;
};

export type UpdateGradeEntryInput = {
  courseId?: string;
  title?: string;
  score?: number;
  maxScore?: number;
  assessmentDate?: string;
  notes?: string | null;
};

export type GradeOverview = {
  entries: GradeEntry[];
  summary: GradeSummary;
};

type GradeEntryRow = GradeEntry;
type CourseSnapshotRow = { name: string; credits: number; semesterId: string | null };

const GRADE_COLUMNS = `
  id,
  course_id AS courseId,
  semester_id AS semesterId,
  title,
  course_name_snapshot AS courseNameSnapshot,
  course_credits_snapshot AS courseCreditsSnapshot,
  score,
  max_score AS maxScore,
  assessment_date AS assessmentDate,
  grade,
  grade_points AS gradePoints,
  notes,
  recorded_at AS recordedAt,
  created_at AS createdAt,
  updated_at AS updatedAt
`;

export class GradeRepository {
  private readonly gradingScale: NormalizedGradingScale;

  constructor(
    private readonly database: TransactionalRepositoryDatabase,
    gradingScale: GradingScale = DEFAULT_GRADING_SCALE
  ) {
    this.gradingScale = normalizeGradingScale(gradingScale);
  }

  async create(input: CreateGradeEntryInput): Promise<GradeEntry> {
    const courseId = normalizeIdentifier(input.courseId, 'Course ID');
    const title = normalizeRequiredText(input.title, 'Assessment title');
    const score = validateNonNegativeNumber(input.score, 'Score obtained');
    const maxScore = validateMaximumScore(input.maxScore);
    validateScoreRange(score, maxScore);
    const assessmentDate = normalizeIsoDate(input.assessmentDate, 'Assessment date');
    const notes = normalizeOptionalText(input.notes, 'Grade notes');
    const percentage = (score / maxScore) * 100;
    const grade = resolveGrade(percentage, this.gradingScale);
    const requestedSemesterId =
      input.semesterId === undefined
        ? undefined
        : input.semesterId === null
          ? null
          : normalizeIdentifier(input.semesterId, 'Semester ID');

    return withRepositoryError('create grade assessment', async () => {
      let created: GradeEntry | null = null;
      await this.database.withTransactionAsync(async () => {
        const course = await this.getCourseSnapshot(courseId);
        const semesterId =
          requestedSemesterId === undefined ? course.semesterId : requestedSemesterId;
        await this.assertNoDuplicate(courseId, title, assessmentDate);

        const id = await generateRecordId(this.database);
        const now = new Date().toISOString();
        const result = await this.database.runAsync(
          `INSERT INTO grade_entries
            (id, course_id, semester_id, title, course_name_snapshot, course_credits_snapshot,
             score, max_score, assessment_date, grade, grade_points, notes, recorded_at,
             created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id,
          courseId,
          semesterId,
          title,
          course.name,
          course.credits,
          score,
          maxScore,
          assessmentDate,
          grade.label,
          grade.points,
          notes,
          now,
          now,
          now
        );
        if (result.changes !== 1) throw new Error('SQLite did not insert the grade assessment.');

        created = {
          id,
          courseId,
          semesterId,
          title,
          courseNameSnapshot: course.name,
          courseCreditsSnapshot: course.credits,
          score,
          maxScore,
          assessmentDate,
          grade: grade.label,
          gradePoints: grade.points,
          notes,
          recordedAt: now,
          createdAt: now,
          updatedAt: now,
        };
      });

      if (!created) throw new Error('The grade assessment transaction completed without a result.');
      return created;
    });
  }

  async getAll(): Promise<GradeEntry[]> {
    return withRepositoryError('retrieve grade assessments', async () => {
      const rows = await this.database.getAllAsync<GradeEntryRow>(
        `SELECT ${GRADE_COLUMNS}
         FROM grade_entries
         ORDER BY assessment_date DESC, recorded_at DESC, id ASC`
      );
      return rows.map(mapGradeEntry);
    });
  }

  async getByCourse(courseId: string): Promise<GradeEntry[]> {
    const id = normalizeIdentifier(courseId, 'Course ID');
    return withRepositoryError('retrieve grade assessments for course', async () => {
      const rows = await this.database.getAllAsync<GradeEntryRow>(
        `SELECT ${GRADE_COLUMNS}
         FROM grade_entries
         WHERE course_id = ?
         ORDER BY assessment_date DESC, recorded_at DESC, id ASC`,
        id
      );
      return rows.map(mapGradeEntry);
    });
  }

  async getById(id: string): Promise<GradeEntry | null> {
    const gradeId = normalizeIdentifier(id, 'Grade entry ID');
    return withRepositoryError('retrieve grade entry', async () => {
      const row = await this.database.getFirstAsync<GradeEntryRow>(
        `SELECT ${GRADE_COLUMNS} FROM grade_entries WHERE id = ?`,
        gradeId
      );
      return row ? mapGradeEntry(row) : null;
    });
  }

  async getBySemester(semesterId: string): Promise<GradeEntry[]> {
    const id = normalizeIdentifier(semesterId, 'Semester ID');
    return withRepositoryError('retrieve grades for semester', async () => {
      const rows = await this.database.getAllAsync<GradeEntryRow>(
        `SELECT ${GRADE_COLUMNS}
         FROM grade_entries
         WHERE semester_id = ?
         ORDER BY assessment_date ASC, recorded_at ASC, id ASC`,
        id
      );
      return rows.map(mapGradeEntry);
    });
  }

  async getOverview(): Promise<GradeOverview> {
    const entries = await this.getAll();
    return {
      entries,
      summary: calculateGradeSummary(entries, this.gradingScale),
    };
  }

  async getCourseResults(): Promise<CourseGradeResult[]> {
    return (await this.getOverview()).summary.courses;
  }

  async update(id: string, patch: UpdateGradeEntryInput): Promise<GradeEntry | null> {
    const gradeId = normalizeIdentifier(id, 'Grade entry ID');
    const courseId =
      patch.courseId === undefined ? undefined : normalizeIdentifier(patch.courseId, 'Course ID');
    const title =
      patch.title === undefined ? undefined : normalizeRequiredText(patch.title, 'Assessment title');
    const score =
      patch.score === undefined
        ? undefined
        : validateNonNegativeNumber(patch.score, 'Score obtained');
    const maxScore = patch.maxScore === undefined ? undefined : validateMaximumScore(patch.maxScore);
    const assessmentDate =
      patch.assessmentDate === undefined
        ? undefined
        : normalizeIsoDate(patch.assessmentDate, 'Assessment date');
    const notes =
      patch.notes === undefined ? undefined : normalizeOptionalText(patch.notes, 'Grade notes');

    if (
      courseId === undefined &&
      title === undefined &&
      score === undefined &&
      maxScore === undefined &&
      assessmentDate === undefined &&
      notes === undefined
    ) {
      throw new ValidationError('At least one grade assessment field must be provided.');
    }

    return withRepositoryError('update grade assessment', async () => {
      let updated: GradeEntry | null = null;
      await this.database.withTransactionAsync(async () => {
        const existing = await this.getById(gradeId);
        if (!existing) return;

        const nextCourseId = courseId ?? existing.courseId;
        const courseChanged = nextCourseId !== existing.courseId;
        const course = courseChanged ? await this.getCourseSnapshot(nextCourseId) : null;
        const nextTitle = title ?? existing.title;
        const nextScore = score === undefined ? existing.score : score;
        const nextMaxScore = maxScore === undefined ? existing.maxScore : maxScore;
        const nextAssessmentDate =
          assessmentDate === undefined ? existing.assessmentDate : assessmentDate;
        const nextNotes = notes === undefined ? existing.notes : notes;

        if ((nextScore === null) !== (nextMaxScore === null)) {
          throw new ValidationError('Enter both the score obtained and the maximum score.');
        }
        if (nextScore !== null && nextMaxScore !== null) {
          validateScoreRange(nextScore, nextMaxScore);
          if (nextAssessmentDate === null) {
            throw new ValidationError('Choose an assessment date.');
          }
        } else if (nextAssessmentDate !== null) {
          throw new ValidationError('Enter the score and maximum score for this assessment.');
        }

        const nextCourseSemester = courseChanged ? course?.semesterId ?? null : existing.semesterId;
        if (nextAssessmentDate !== null) {
          await this.assertNoDuplicate(
            nextCourseId,
            nextTitle,
            nextAssessmentDate,
            gradeId
          );
        }

        const assignments: string[] = [];
        const values: SQLiteBindValue[] = [];
        const add = (column: string, value: SQLiteBindValue) => {
          assignments.push(`${column} = ?`);
          values.push(value);
        };
        if (courseChanged && course) {
          add('course_id', nextCourseId);
          add('semester_id', nextCourseSemester);
          add('course_name_snapshot', course.name);
          add('course_credits_snapshot', course.credits);
        }
        if (title !== undefined) add('title', nextTitle);
        if (score !== undefined) add('score', nextScore);
        if (maxScore !== undefined) add('max_score', nextMaxScore);
        if (assessmentDate !== undefined) add('assessment_date', nextAssessmentDate);
        if (notes !== undefined) add('notes', nextNotes);

        let nextGrade = existing.grade;
        let nextGradePoints = existing.gradePoints;
        if (nextScore !== null && nextMaxScore !== null) {
          const resolved = resolveGrade((nextScore / nextMaxScore) * 100, this.gradingScale);
          nextGrade = resolved.label;
          nextGradePoints = resolved.points;
          add('grade', nextGrade);
          add('grade_points', nextGradePoints);
        }

        const updatedAt = new Date().toISOString();
        add('updated_at', updatedAt);
        const result = await this.database.runAsync(
          `UPDATE grade_entries SET ${assignments.join(', ')} WHERE id = ?`,
          ...values,
          gradeId
        );
        if (result.changes === 1) {
          updated = {
            ...existing,
            courseId: nextCourseId,
            semesterId: nextCourseSemester,
            title: nextTitle,
            courseNameSnapshot: course?.name ?? existing.courseNameSnapshot,
            courseCreditsSnapshot: course?.credits ?? existing.courseCreditsSnapshot,
            score: nextScore,
            maxScore: nextMaxScore,
            assessmentDate: nextAssessmentDate,
            grade: nextGrade,
            gradePoints: nextGradePoints,
            notes: nextNotes,
            updatedAt,
          };
        }
      });
      return updated ? mapGradeEntry(updated) : null;
    });
  }

  async delete(id: string): Promise<boolean> {
    const gradeId = normalizeIdentifier(id, 'Grade entry ID');
    return withRepositoryError('delete grade assessment', async () => {
      const result = await this.database.runAsync(
        'DELETE FROM grade_entries WHERE id = ?',
        gradeId
      );
      return result.changes > 0;
    });
  }

  async calculateSemesterGpa(semesterId: string): Promise<number | null> {
    const entries = await this.getBySemester(semesterId);
    return calculateGradeSummary(entries, this.gradingScale).overallGpa;
  }

  async calculateCumulativeGpa(): Promise<number | null> {
    return (await this.getOverview()).summary.overallGpa;
  }

  private async getCourseSnapshot(courseId: string): Promise<CourseSnapshotRow> {
    const course = await this.database.getFirstAsync<CourseSnapshotRow>(
      `SELECT name, credits, semester_id AS semesterId
       FROM courses
       WHERE id = ?`,
      courseId
    );
    if (!course) throw new ValidationError('The selected course does not exist.');
    return course;
  }

  private async assertNoDuplicate(
    courseId: string,
    title: string,
    assessmentDate: string,
    excludeId?: string
  ): Promise<void> {
    const excludeClause = excludeId === undefined ? '' : ' AND id <> ?';
    const values: SQLiteBindValue[] = [courseId, title, assessmentDate];
    if (excludeId !== undefined) values.push(excludeId);
    const duplicate = await this.database.getFirstAsync<{ id: string }>(
      `SELECT id
       FROM grade_entries
       WHERE course_id = ?
         AND lower(trim(title)) = lower(?)
         AND assessment_date = ?${excludeClause}
       LIMIT 1`,
      ...values
    );
    if (duplicate) {
      throw new ConflictError(
        'An assessment with this title and date already exists for the selected course.'
      );
    }
  }
}

function validateMaximumScore(value: number): number {
  const maxScore = validateNonNegativeNumber(value, 'Maximum score');
  if (maxScore === 0) throw new ValidationError('Maximum score must be greater than zero.');
  return maxScore;
}

function validateScoreRange(score: number, maxScore: number): void {
  if (score > maxScore) {
    throw new ValidationError('Score obtained must not exceed the maximum score.');
  }
}

function mapGradeEntry(row: GradeEntryRow): GradeEntry {
  return {
    id: row.id,
    courseId: row.courseId,
    semesterId: row.semesterId,
    title: row.title,
    courseNameSnapshot: row.courseNameSnapshot,
    courseCreditsSnapshot: row.courseCreditsSnapshot,
    score: row.score,
    maxScore: row.maxScore,
    assessmentDate: row.assessmentDate,
    grade: row.grade,
    gradePoints: row.gradePoints,
    notes: row.notes,
    recordedAt: row.recordedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
