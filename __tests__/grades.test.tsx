import type { ReactNode } from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import GradesScreen from '@/app/grades';
import MoreScreen from '@/app/(tabs)/more';
import type { GradeEntry, GradeOverview } from '@/repositories/grade-repository';

const mockGradeRepository = {
  getOverview: jest.fn(),
  delete: jest.fn(),
};

const mockEntry: GradeEntry = {
  id: 'grade-1',
  courseId: 'course-1',
  semesterId: 'semester-1',
  title: 'Midterm Exam',
  courseNameSnapshot: 'Chemistry',
  courseCreditsSnapshot: 4,
  score: 45,
  maxScore: 50,
  assessmentDate: '2027-03-10',
  grade: 'A',
  gradePoints: 4,
  notes: 'Bring calculator',
  recordedAt: '2027-03-10T12:00:00.000Z',
  createdAt: '2027-03-10T12:00:00.000Z',
  updatedAt: '2027-03-10T12:00:00.000Z',
};

const mockOverview: GradeOverview = {
  entries: [mockEntry],
  summary: {
    overallGpa: 4,
    overallPercentage: 90,
    courseCount: 1,
    assessmentCount: 1,
    gradeEntryCount: 1,
    bestCourse: {
      courseId: 'course-1',
      semesterId: 'semester-1',
      courseName: 'Chemistry',
      credits: 4,
      assessmentCount: 1,
      percentage: 90,
      letterGrade: 'A',
      gradePoints: 4,
    },
    lowestCourse: {
      courseId: 'course-1',
      semesterId: 'semester-1',
      courseName: 'Chemistry',
      credits: 4,
      assessmentCount: 1,
      percentage: 90,
      letterGrade: 'A',
      gradePoints: 4,
    },
    courses: [
      {
        courseId: 'course-1',
        semesterId: 'semester-1',
        courseName: 'Chemistry',
        credits: 4,
        assessmentCount: 1,
        percentage: 90,
        letterGrade: 'A',
        gradePoints: 4,
      },
    ],
  },
};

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

const mockRouter = jest.requireMock('expo-router').router as {
  push: jest.Mock;
  back: jest.Mock;
};

jest.mock('@/database/DatabaseProvider', () => {
  const database = {};
  return { useDatabase: () => database };
});

jest.mock('@/repositories/grade-repository', () => ({
  GradeRepository: jest.fn(() => mockGradeRepository),
}));

jest.mock('lucide-react-native', () => {
  const MockIcon = () => null;
  return {
    CalendarClock: MockIcon,
    CalendarDays: MockIcon,
    GraduationCap: MockIcon,
    MoreHorizontal: MockIcon,
    Pencil: MockIcon,
    Plus: MockIcon,
    Trash2: MockIcon,
    TrendingUp: MockIcon,
  };
});

beforeEach(() => {
  jest.clearAllMocks();
  mockGradeRepository.getOverview.mockResolvedValue(mockOverview);
  mockGradeRepository.delete.mockResolvedValue(true);
});

it('shows persisted grade summaries grouped by course and opens the add/edit forms', async () => {
  await render(<GradesScreen />);

  expect(await screen.findByText('4.00 / 4.00')).toBeTruthy();
  expect(screen.getByText('Course performance')).toBeTruthy();
  expect(screen.getByText('Midterm Exam')).toBeTruthy();
  expect(screen.getByText('45 / 50')).toBeTruthy();
  expect(screen.getAllByText('90.0%').length).toBeGreaterThan(0);
  expect(screen.getByText('Bring calculator')).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: 'Add grade' }));
  expect(mockRouter.push).toHaveBeenCalledWith('/grade-form');
  await fireEvent.press(screen.getByRole('button', { name: 'Edit' }));
  expect(mockRouter.push).toHaveBeenCalledWith({
    pathname: '/grade-form',
    params: { id: 'grade-1' },
  });
});

it('confirms grade deletion and then shows the empty state', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mockGradeRepository.getOverview
    .mockResolvedValueOnce(mockOverview)
    .mockResolvedValueOnce({
      entries: [],
      summary: {
        overallGpa: null,
        overallPercentage: null,
        courseCount: 0,
        assessmentCount: 0,
        gradeEntryCount: 0,
        bestCourse: null,
        lowestCourse: null,
        courses: [],
      },
    });

  await render(<GradesScreen />);
  await screen.findByText('Midterm Exam');
  await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
  expect(alert).toHaveBeenCalledWith(
    'Delete grade?',
    'Midterm Exam will be permanently removed.',
    expect.any(Array)
  );
  const deleteOption = alert.mock.calls[0]?.[2]?.find((option) => option.text === 'Delete');
  await act(async () => {
    deleteOption?.onPress?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await waitFor(() => expect(mockGradeRepository.delete).toHaveBeenCalledWith('grade-1'));
  expect(await screen.findByText('No grades recorded')).toBeTruthy();
  alert.mockRestore();
});

it('adds a Grades entry to the existing More navigation', async () => {
  await render(<MoreScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Grades' }));
  expect(mockRouter.push).toHaveBeenCalledWith('/grades');
});
