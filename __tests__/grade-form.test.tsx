import type { ReactNode } from 'react';
import { Platform } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import GradeFormScreen from '@/app/grade-form';
import { ConflictError } from '@/domain/errors';
import type { GradeEntry } from '@/repositories/grade-repository';

const mockGradeRepository = {
  create: jest.fn(),
  update: jest.fn(),
  getById: jest.fn(),
};
const mockOpenDatePicker = jest.fn();
let mockRouteParams: { id?: string } = {};
const originalPlatformOs = Object.getOwnPropertyDescriptor(Platform, 'OS');
const existingEntry: GradeEntry = {
  id: 'grade-1',
  courseId: 'course-1',
  semesterId: 'semester-1',
  title: 'Midterm',
  courseNameSnapshot: 'Astronomy',
  courseCreditsSnapshot: 3,
  score: 45,
  maxScore: 50,
  assessmentDate: '2027-05-15',
  grade: 'A',
  gradePoints: 4,
  notes: 'Bring notes',
  recordedAt: '',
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

jest.mock('@/database/DatabaseProvider', () => {
  const database = {};
  return { useDatabase: () => database };
});

jest.mock('@/repositories/grade-repository', () => ({
  GradeRepository: jest.fn(() => mockGradeRepository),
}));

jest.mock('@/repositories/course-repository', () => ({
  CourseRepository: class {
    async getAllActive() {
      return [{ id: 'course-1', name: 'Astronomy', archivedAt: null }];
    }
    async getById() {
      return { id: 'course-1', name: 'Astronomy', archivedAt: null };
    }
  },
}));

jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: () => null,
  DateTimePickerAndroid: { open: (...args: unknown[]) => mockOpenDatePicker(...args) },
}));

jest.mock('lucide-react-native', () => {
  const MockIcon = () => null;
  return {
    ArrowLeft: MockIcon,
    CalendarDays: MockIcon,
    Check: MockIcon,
    GraduationCap: MockIcon,
    Plus: MockIcon,
  };
});

beforeEach(() => {
  jest.clearAllMocks();
  mockRouteParams = {};
  mockGradeRepository.create.mockResolvedValue({ id: 'new-grade' });
  mockGradeRepository.update.mockResolvedValue(existingEntry);
  mockGradeRepository.getById.mockResolvedValue(existingEntry);
});

async function setAssessmentDate() {
  await fireEvent.press(screen.getByRole('button', { name: 'Choose assessment date' }));
  const options = mockOpenDatePicker.mock.calls.at(-1)?.[0] as
    | { onValueChange: (event: unknown, date?: Date) => void }
    | undefined;
  if (!options) throw new Error('Assessment date picker was not opened.');
  await act(async () => options.onValueChange({ type: 'set' }, new Date(2027, 4, 15, 12)));
}

async function fillRequiredFields() {
  await fireEvent.press(await screen.findByRole('button', { name: 'Astronomy' }));
  await fireEvent.changeText(screen.getByLabelText('Assessment title'), 'Midterm Exam');
  await fireEvent.changeText(screen.getByLabelText('Score obtained'), '45');
  await fireEvent.changeText(screen.getByLabelText('Maximum score'), '50');
  await setAssessmentDate();
}

it('creates an assessment and calculates its percentage and letter grade', async () => {
  await render(<GradeFormScreen />);
  await fillRequiredFields();
  expect(screen.getByText('90.0% · A · 4.0 GPA points')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Add grade' }));

  await waitFor(() =>
    expect(mockGradeRepository.create).toHaveBeenCalledWith({
      courseId: 'course-1',
      title: 'Midterm Exam',
      score: 45,
      maxScore: 50,
      assessmentDate: '2027-05-15',
      notes: '',
    })
  );
});

it('shows validation and duplicate-conflict messages', async () => {
  await render(<GradeFormScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Astronomy' }));
  await fireEvent.changeText(screen.getByLabelText('Assessment title'), 'Quiz');
  await fireEvent.changeText(screen.getByLabelText('Score obtained'), '12');
  await fireEvent.changeText(screen.getByLabelText('Maximum score'), '10');
  await fireEvent.press(screen.getByRole('button', { name: 'Add grade' }));
  expect(await screen.findByText('Score obtained must not exceed the maximum score.')).toBeTruthy();
  expect(mockGradeRepository.create).not.toHaveBeenCalled();

  mockGradeRepository.create.mockRejectedValue(
    new ConflictError('An assessment with this title and date already exists for the selected course.')
  );
  await fireEvent.changeText(screen.getByLabelText('Score obtained'), '8');
  await setAssessmentDate();
  await fireEvent.press(screen.getByRole('button', { name: 'Add grade' }));
  expect(
    await screen.findByText(
      'An assessment with this title and date already exists for the selected course.'
    )
  ).toBeTruthy();
});

it('loads and updates an existing assessment', async () => {
  mockRouteParams = { id: 'grade-1' };
  await render(<GradeFormScreen />);
  await waitFor(() => expect(screen.getByLabelText('Assessment title').props.value).toBe('Midterm'));
  await fireEvent.changeText(screen.getByLabelText('Assessment title'), 'Updated Midterm');
  await fireEvent.changeText(screen.getByLabelText('Score obtained'), '40');
  await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));

  await waitFor(() =>
    expect(mockGradeRepository.update).toHaveBeenCalledWith('grade-1', {
      courseId: 'course-1',
      title: 'Updated Midterm',
      score: 40,
      maxScore: 50,
      assessmentDate: '2027-05-15',
      notes: 'Bring notes',
    })
  );
});
