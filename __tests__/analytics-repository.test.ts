import { calculateAcademicAnalytics } from '@/domain/analytics';
import { AssignmentRepository } from '@/repositories/assignment-repository';
import { AttendanceRepository } from '@/repositories/attendance-repository';
import { CourseRepository } from '@/repositories/course-repository';
import { ExamRepository } from '@/repositories/exam-repository';
import { GradeRepository } from '@/repositories/grade-repository';
import { SemesterRepository } from '@/repositories/semester-repository';
import {
  asRepositoryDatabase,
  asTransactionalRepositoryDatabase,
  createTemporaryDatabaseFile,
  SQLiteTestDatabase,
} from '../test-support/sqlite-test-database';

describe('academic analytics from SQLite repositories', () => {
  let temporaryDatabase: ReturnType<typeof createTemporaryDatabaseFile>;
  let database: SQLiteTestDatabase;

  beforeEach(async () => {
    temporaryDatabase = createTemporaryDatabaseFile();
    database = new SQLiteTestDatabase(temporaryDatabase.path);
    await database.initializeSchema();
  });

  afterEach(() => {
    database.close();
    temporaryDatabase.cleanup();
  });

  it('calculates period and course analytics from persisted academic records', async () => {
    const repositoryDatabase = asTransactionalRepositoryDatabase(database);
    const coursesRepository = new CourseRepository(asRepositoryDatabase(database));
    const semester = await new SemesterRepository(repositoryDatabase).create({
      name: 'Spring 2026',
      startDate: '2026-01-01',
      endDate: '2026-05-31',
      isCurrent: true,
    });
    const course = await coursesRepository.create({
      name: 'Biology',
      semesterId: semester.id,
      credits: 4,
    });
    const gradeRepository = new GradeRepository(repositoryDatabase);
    await gradeRepository.create({
      courseId: course.id,
      title: 'Cell structure quiz',
      score: 18,
      maxScore: 20,
      assessmentDate: '2026-02-10',
    });
    await new AssignmentRepository(asRepositoryDatabase(database)).create({
      courseId: course.id,
      title: 'Lab worksheet',
      dueAt: '2026-02-15T12:00:00Z',
      status: 'completed',
    });
    const attendanceRepository = new AttendanceRepository(repositoryDatabase);
    await attendanceRepository.create({
      courseId: course.id,
      sessionDate: '2026-02-11',
      status: 'PRESENT',
    });
    await attendanceRepository.create({
      courseId: course.id,
      sessionDate: '2026-02-18',
      status: 'ABSENT',
    });
    const examRepository = new ExamRepository(repositoryDatabase);
    await examRepository.create({
      courseId: course.id,
      title: 'Unit exam',
      startsAt: '2026-02-20T09:00:00Z',
      endsAt: '2026-02-20T10:00:00Z',
    });
    const now = new Date('2026-02-16T12:00:00Z');
    const [grades, assignments, pastExams, upcomingExams, attendance, semesters] =
      await Promise.all([
        gradeRepository.getAll(),
        new AssignmentRepository(asRepositoryDatabase(database)).getAll(),
        examRepository.getPast(now.toISOString()),
        examRepository.getUpcoming(now.toISOString()),
        attendanceRepository.getAll(),
        new SemesterRepository(repositoryDatabase).getAll(),
      ]);

    const analytics = calculateAcademicAnalytics({
      courses: await coursesRepository.getAllActive(),
      grades,
      assignments,
      exams: [...pastExams, ...upcomingExams],
      attendance,
      semesters,
      now,
      periodId: semester.id,
    });

    expect(analytics).toMatchObject({
      periodLabel: 'Spring 2026',
      periodGpa: 4,
      overallPercentage: 90,
      assignmentCount: 1,
      completedAssignments: 1,
      upcomingExams: 1,
      pastScheduledExams: 0,
      attendance: {
        totalRecordedSessions: 2,
        attendancePercentage: 50,
      },
    });
    expect(analytics.courses[0]).toMatchObject({
      course: { id: course.id, name: 'Biology' },
      gradeCount: 1,
      averagePercentage: 90,
      upcomingExams: 1,
    });
  });
});
