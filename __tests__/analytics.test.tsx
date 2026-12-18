import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import AnalyticsScreen from '@/app/analytics';
import MoreScreen from '@/app/(tabs)/more';
import type { Assignment } from '@/repositories/assignment-repository';
import type { AttendanceRecord } from '@/repositories/attendance-repository';
import type { Course } from '@/repositories/course-repository';
import type { Exam } from '@/repositories/exam-repository';
import type { GradeEntry } from '@/repositories/grade-repository';
import type { Semester } from '@/repositories/semester-repository';

const mockCourseRepository = {
  getAllActive: jest.fn(),
  getAllArchived: jest.fn(),
};
const mockGradeRepository = { getOverview: jest.fn() };
const mockAssignmentRepository = { getAll: jest.fn() };
const mockExamRepository = { getUpcoming: jest.fn(), getPast: jest.fn() };
const mockAttendanceRepository = { getOverview: jest.fn() };
const mockSemesterRepository = { getAll: jest.fn() };

jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const { View } = require('react-native');
  const MockAnimatedView = ({ children }: { children?: ReactNode }) =>
    React.createElement(View, null, children);
  const transition = { delay: () => transition, duration: () => transition };
  return {
    __esModule: true,
    default: { View: MockAnimatedView },
    FadeInDown: transition,
  };
});

jest.mock('expo-router', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return {
    __esModule: true,
    Link: ({ children }: { children?: ReactNode }) => React.createElement(Text, null, children),
    router: { push: jest.fn(), back: jest.fn() },
    useFocusEffect: (callback: () => void | (() => void)) => React.useEffect(callback, [callback]),
  };
});

jest.mock('@/database/DatabaseProvider', () => {
  const database = {};
  return { useDatabase: () => database };
});

jest.mock('@/repositories/course-repository', () => ({
  CourseRepository: jest.fn(() => mockCourseRepository),
}));
jest.mock('@/repositories/grade-repository', () => ({
  GradeRepository: jest.fn(() => mockGradeRepository),
}));
jest.mock('@/repositories/assignment-repository', () => ({
  AssignmentRepository: jest.fn(() => mockAssignmentRepository),
}));
jest.mock('@/repositories/exam-repository', () => ({
  ExamRepository: jest.fn(() => mockExamRepository),
}));
jest.mock('@/repositories/attendance-repository', () => ({
  AttendanceRepository: jest.fn(() => mockAttendanceRepository),
}));
jest.mock('@/repositories/semester-repository', () => ({
  SemesterRepository: jest.fn(() => mockSemesterRepository),
}));

jest.mock('react-native-svg', () => {
  const React = require('react');
  const { View } = require('react-native');
  const MockSvg = ({ children }: { children?: ReactNode }) =>
    React.createElement(View, null, children);
  return {
    __esModule: true,
    default: MockSvg,
    Svg: MockSvg,
    Circle: () => null,
    Line: () => null,
    Polyline: () => null,
  };
});

jest.mock('lucide-react-native', () => {
  const MockIcon = () => null;
  return {
    BarChart3: MockIcon,
    Bell: MockIcon,
    BookOpen: MockIcon,
    CalendarClock: MockIcon,
    CheckCircle2: MockIcon,
    ClipboardCheck: MockIcon,
    GraduationCap: MockIcon,
    Lightbulb: MockIcon,
    MoreHorizontal: MockIcon,
    TrendingUp: MockIcon,
  };
});

const mockRouter = jest.requireMock('expo-router').router as {
  push: jest.Mock;
  back: jest.Mock;
};

const semester: Semester = {
  id: 'semester-current',
  name: 'Fall 2026',
  startDate: '2026-08-01',
  endDate: '2026-12-31',
  isCurrent: true,
  createdAt: '',
  updatedAt: '',
};
const course: Course = {
  id: 'course-current',
  semesterId: semester.id,
  name: 'Environmental Science',
  code: 'ENV101',
  credits: 4,
  archivedAt: null,
  createdAt: '',
  updatedAt: '',
};
const grade: GradeEntry = {
  id: 'grade-current',
  courseId: course.id,
  semesterId: semester.id,
  title: 'Field assessment',
  courseNameSnapshot: course.name,
  courseCreditsSnapshot: course.credits,
  score: 9,
  maxScore: 10,
  assessmentDate: '2026-10-12',
  grade: 'A',
  gradePoints: 4,
  notes: null,
  recordedAt: '2026-10-12T12:00:00.000Z',
  createdAt: '',
  updatedAt: '',
};
const assignment: Assignment = {
  id: 'assignment-current',
  courseId: course.id,
  title: 'Research paper',
  description: null,
  dueAt: '2026-12-20T12:00:00.000Z',
  status: 'completed',
  priority: 'medium',
  createdAt: '',
  updatedAt: '',
};
const exam: Exam = {
  id: 'exam-current',
  courseId: course.id,
  title: 'Final',
  startsAt: '2026-12-20T09:00:00.000Z',
  endsAt: '2026-12-20T10:00:00.000Z',
  location: null,
  notes: null,
  createdAt: '',
  updatedAt: '',
};
const attendance: AttendanceRecord = {
  id: 'attendance-current',
  courseId: course.id,
  courseName: course.name,
  sessionDate: '2026-10-13',
  sessionStartTime: '09:00',
  sessionEndTime: '10:00',
  status: 'PRESENT',
  notes: null,
  createdAt: '',
  updatedAt: '',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockCourseRepository.getAllActive.mockResolvedValue([course]);
  mockCourseRepository.getAllArchived.mockResolvedValue([]);
  mockGradeRepository.getOverview.mockResolvedValue({
    entries: [grade],
    summary: { overallGpa: 4, overallPercentage: 90, gradeEntryCount: 1 },
  });
  mockAssignmentRepository.getAll.mockResolvedValue([assignment]);
  mockExamRepository.getUpcoming.mockResolvedValue([exam]);
  mockExamRepository.getPast.mockResolvedValue([]);
  mockAttendanceRepository.getOverview.mockResolvedValue({
    records: [attendance],
    courses: [],
    summary: {},
  });
  mockSemesterRepository.getAll.mockResolvedValue([semester]);
});

it('loads real analytics, applies a semester filter, and opens course details', async () => {
  await render(<AnalyticsScreen />);

  expect(await screen.findByText('CUMULATIVE GPA')).toBeTruthy();
  expect(screen.getByText('4.00 / 4.00')).toBeTruthy();
  expect(screen.getAllByText('90.0%').length).toBeGreaterThan(0);
  expect(screen.getByText('1 active · 0 archived')).toBeTruthy();

  await fireEvent.press(screen.getByRole('tab', { name: 'Fall 2026 · Current' }));
  expect(await screen.findByText('SEMESTER GPA')).toBeTruthy();
  expect(screen.getByText('Current semester GPA (Fall 2026): 4.00 / 4.00')).toBeTruthy();

  await fireEvent.press(
    screen.getByRole('button', { name: 'View Environmental Science analytics' })
  );
  expect(await screen.findByText('Recorded grades')).toBeTruthy();
  expect(screen.getByText(/Assignment outcomes are not linked to grade entries/)).toBeTruthy();
  expect(screen.getByText(/Past dates do not confirm an exam was completed/)).toBeTruthy();
});

it('shows meaningful empty states when no academic records exist', async () => {
  mockCourseRepository.getAllActive.mockResolvedValue([]);
  mockGradeRepository.getOverview.mockResolvedValue({ entries: [], summary: {} });
  mockAssignmentRepository.getAll.mockResolvedValue([]);
  mockExamRepository.getUpcoming.mockResolvedValue([]);
  mockExamRepository.getPast.mockResolvedValue([]);
  mockAttendanceRepository.getOverview.mockResolvedValue({
    records: [],
    courses: [],
    summary: {},
  });
  mockSemesterRepository.getAll.mockResolvedValue([]);

  await render(<AnalyticsScreen />);

  expect(await screen.findByText('Insights need more data')).toBeTruthy();
  expect(screen.getByText('No courses yet')).toBeTruthy();
  expect(screen.getByText('No grade entries are recorded for this period.')).toBeTruthy();
  expect(screen.getByText('No assignments are recorded for this period.')).toBeTruthy();
  expect(screen.getByText('No dated attendance records are available for this period.')).toBeTruthy();
});

it('shows loading and repository error states without displaying fabricated metrics', async () => {
  const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockCourseRepository.getAllActive.mockRejectedValue(new Error('SQLite unavailable'));

  await render(<AnalyticsScreen />);

  expect(await screen.findByText('Analytics unavailable')).toBeTruthy();
  expect(screen.getByText('SQLite unavailable')).toBeTruthy();
  expect(screen.queryByText('CUMULATIVE GPA')).toBeNull();
  errorSpy.mockRestore();
});

it('opens Academic Analytics from More', async () => {
  await render(<MoreScreen />);

  await fireEvent.press(screen.getByRole('button', { name: 'Academic Analytics' }));
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/analytics'));
});
