import type { ReactNode } from 'react';
import { Platform } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import ExamFormScreen from '@/app/exam-form';
import { ConflictError } from '@/domain/errors';
import type { Exam } from '@/repositories/exam-repository';

const mockExamRepository = {
  create: jest.fn(),
  update: jest.fn(),
  getById: jest.fn(),
};
const mockOpenDateTimePicker = jest.fn();
let mockRouteParams: { id?: string } = {};
const originalPlatformOs = Object.getOwnPropertyDescriptor(Platform, 'OS');
const existingExam: Exam = {
  id: 'exam-1',
  courseId: 'course-1',
  title: 'Systems final',
  startsAt: '2027-05-15T09:00:00.000Z',
  endsAt: '2027-05-15T10:00:00.000Z',
  location: 'Room 12',
  notes: 'Bring notes',
  createdAt: '',
  updatedAt: '',
};

beforeAll(() => {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
});

afterAll(() => {
  if (originalPlatformOs) Object.defineProperty(Platform, 'OS', originalPlatformOs);
});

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

jest.mock('expo-router', () => ({
  __esModule: true,
  router: { push: jest.fn(), back: jest.fn() },
  useFocusEffect: (callback: () => void | (() => void)) => {
    const React = require('react');
    React.useEffect(callback, [callback]);
  },
  useLocalSearchParams: () => mockRouteParams,
}));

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
    async getById() {
      return { id: 'course-1', name: 'Computer Science', archivedAt: null };
    }
  },
}));

jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: () => null,
  DateTimePickerAndroid: { open: (...args: unknown[]) => mockOpenDateTimePicker(...args) },
}));

jest.mock('lucide-react-native', () => {
  const MockIcon = () => null;
  return {
    ArrowLeft: MockIcon,
    CalendarDays: MockIcon,
    Check: MockIcon,
    Clock3: MockIcon,
    Plus: MockIcon,
  };
});

beforeEach(() => {
  jest.clearAllMocks();
  mockRouteParams = {};
  mockExamRepository.create.mockResolvedValue({ id: 'new-exam' });
  mockExamRepository.update.mockResolvedValue({ ...existingExam, title: 'Updated final' });
  mockExamRepository.getById.mockResolvedValue(existingExam);
});

async function selectCourse() {
  await fireEvent.press(await screen.findByRole('button', { name: 'Computer Science' }));
}

async function setNativeValue(label: string, value: Date) {
  await fireEvent.press(screen.getByRole('button', { name: label }));
  const options = mockOpenDateTimePicker.mock.calls.at(-1)?.[0] as
    | { onValueChange: (event: unknown, date?: Date) => void }
    | undefined;
  if (!options) throw new Error('Native picker was not opened.');
  await act(async () => options.onValueChange({ type: 'set' }, value));
}

async function enterRequiredExamFields() {
  await selectCourse();
  await fireEvent.changeText(screen.getByLabelText('Exam title'), 'Systems final');
  await setNativeValue('Choose exam date', new Date(2027, 4, 15, 12));
  await setNativeValue('Start time', new Date(2027, 4, 15, 9));
  await setNativeValue('End time', new Date(2027, 4, 15, 10));
}

it('creates an exam with its selected course, date, time, location, and notes', async () => {
  await render(<ExamFormScreen />);
  await enterRequiredExamFields();
  await fireEvent.changeText(screen.getByLabelText('Exam location'), 'Lecture Hall 2');
  await fireEvent.changeText(screen.getByLabelText('Exam notes'), 'Bring student ID');
  await fireEvent.press(screen.getByRole('button', { name: 'Add exam' }));

  await waitFor(() =>
    expect(mockExamRepository.create).toHaveBeenCalledWith({
      courseId: 'course-1',
      title: 'Systems final',
      startsAt: new Date(2027, 4, 15, 9).toISOString(),
      endsAt: new Date(2027, 4, 15, 10).toISOString(),
      location: 'Lecture Hall 2',
      notes: 'Bring student ID',
    })
  );
});

it('validates required fields and displays clear scheduling conflicts', async () => {
  await render(<ExamFormScreen />);
  await selectCourse();
  await fireEvent.press(screen.getByRole('button', { name: 'Add exam' }));
  expect(await screen.findByText('Enter an exam title.')).toBeTruthy();

  mockExamRepository.create.mockRejectedValue(
    new ConflictError('This exam overlaps another exam. Choose a different time.')
  );
  await enterRequiredExamFields();
  await fireEvent.press(screen.getByRole('button', { name: 'Add exam' }));
  expect(
    await screen.findByText('This exam overlaps another exam. Choose a different time.')
  ).toBeTruthy();
});

it('loads and updates an existing exam', async () => {
  mockRouteParams = { id: 'exam-1' };
  await render(<ExamFormScreen />);
  await waitFor(() =>
    expect(screen.getByLabelText('Exam title').props.value).toBe('Systems final')
  );
  await fireEvent.changeText(screen.getByLabelText('Exam title'), 'Updated final');
  await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));

  await waitFor(() =>
    expect(mockExamRepository.update).toHaveBeenCalledWith('exam-1', {
      courseId: 'course-1',
      title: 'Updated final',
      startsAt: existingExam.startsAt,
      endsAt: existingExam.endsAt,
      location: 'Room 12',
      notes: 'Bring notes',
    })
  );
});
