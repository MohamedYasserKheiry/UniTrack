import type { ReactNode } from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import ExamsScreen from '@/app/exams';
import MoreScreen from '@/app/(tabs)/more';
import type { Exam } from '@/repositories/exam-repository';

const mockExamRepository = {
  getUpcoming: jest.fn(),
  getPast: jest.fn(),
  delete: jest.fn(),
};
const mockExam: Exam = {
  id: 'exam-1',
  courseId: 'course-1',
  title: 'Systems final',
  startsAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
  endsAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000 + 60 * 60 * 1000).toISOString(),
  location: 'Lecture Hall 2',
  notes: 'Bring student ID',
  createdAt: '',
  updatedAt: '',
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

jest.mock('@/repositories/exam-repository', () => ({
  ExamRepository: jest.fn(() => mockExamRepository),
}));

jest.mock('@/repositories/course-repository', () => ({
  CourseRepository: class {
    async getAllActive() {
      return [{ id: 'course-1', name: 'Computer Science', archivedAt: null }];
    }
    async getAllArchived() {
      return [{ id: 'course-2', name: 'Old Course', archivedAt: '2025-01-01' }];
    }
  },
}));

jest.mock('lucide-react-native', () => {
  const MockIcon = () => null;
  return {
    CalendarClock: MockIcon,
    CalendarDays: MockIcon,
    Clock3: MockIcon,
    MapPin: MockIcon,
    MoreHorizontal: MockIcon,
    Pencil: MockIcon,
    Plus: MockIcon,
    Trash2: MockIcon,
    TrendingUp: MockIcon,
  };
});

beforeEach(() => {
  jest.clearAllMocks();
  mockExamRepository.getUpcoming.mockResolvedValue([mockExam]);
  mockExamRepository.getPast.mockResolvedValue([]);
  mockExamRepository.delete.mockResolvedValue(true);
});

it('shows upcoming exam details and switches to the past exam filter', async () => {
  mockExamRepository.getPast.mockResolvedValueOnce([
    { ...mockExam, id: 'past-exam', title: 'Previous final' },
  ]);
  await render(<ExamsScreen />);

  expect(await screen.findByText('Systems final')).toBeTruthy();
  expect(screen.getByText('Computer Science')).toBeTruthy();
  expect(screen.getByText('Lecture Hall 2')).toBeTruthy();
  expect(screen.getByText('Bring student ID')).toBeTruthy();

  await fireEvent.press(screen.getByRole('tab', { name: 'Past' }));
  expect(await screen.findByText('Previous final')).toBeTruthy();
});

it('opens add/edit routes and confirms exam deletion before removing it', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mockExamRepository.getUpcoming
    .mockResolvedValueOnce([mockExam])
    .mockResolvedValueOnce([]);
  await render(<ExamsScreen />);
  await screen.findByText('Systems final');

  await fireEvent.press(screen.getByRole('button', { name: 'Add exam' }));
  expect(mockRouter.push).toHaveBeenCalledWith('/exam-form');
  await fireEvent.press(screen.getByRole('button', { name: 'Edit' }));
  expect(mockRouter.push).toHaveBeenCalledWith({
    pathname: '/exam-form',
    params: { id: 'exam-1' },
  });

  await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
  expect(alert).toHaveBeenCalledWith(
    'Delete exam?',
    'Systems final will be permanently removed.',
    expect.any(Array)
  );
  const deleteOption = alert.mock.calls[0]?.[2]?.find((option) => option.text === 'Delete');
  deleteOption?.onPress?.();
  await waitFor(() => expect(mockExamRepository.delete).toHaveBeenCalledWith('exam-1'));
  expect(await screen.findByText('No upcoming exams')).toBeTruthy();
  alert.mockRestore();
});

it('provides an Exams navigation entry on More', async () => {
  await render(<MoreScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Exams' }));
  expect(mockRouter.push).toHaveBeenCalledWith('/exams');
});
