import type { ReactNode } from 'react';
import { Platform } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import AttendanceFormScreen from '@/app/attendance-form';
import type { AttendanceRecord } from '@/repositories/attendance-repository';

const mockAttendanceRepository = {
  create: jest.fn(),
  update: jest.fn(),
  getById: jest.fn(),
};
const mockOpenDateTimePicker = jest.fn();
let mockRouteParams: {
  id?: string;
  courseId?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
} = {};
const originalPlatformOs = Object.getOwnPropertyDescriptor(Platform, 'OS');
const existingRecord: AttendanceRecord = {
  id: 'attendance-1',
  courseId: 'course-1',
  courseName: 'Astronomy',
  sessionDate: '2026-12-10',
  sessionStartTime: '09:00',
  sessionEndTime: '10:00',
  status: 'PRESENT',
  notes: 'On time',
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

jest.mock('@/repositories/attendance-repository', () => ({
  AttendanceRepository: jest.fn(() => mockAttendanceRepository),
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
  DateTimePickerAndroid: { open: (...args: unknown[]) => mockOpenDateTimePicker(...args) },
}));

jest.mock('lucide-react-native', () => {
  const MockIcon = () => null;
  return {
    ArrowLeft: MockIcon,
    CalendarDays: MockIcon,
    Check: MockIcon,
    Clock3: MockIcon,
    ClipboardCheck: MockIcon,
    Plus: MockIcon,
    X: MockIcon,
  };
});

const mockRouter = jest.requireMock('expo-router').router as { back: jest.Mock };

beforeEach(() => {
  jest.clearAllMocks();
  mockRouteParams = {};
  mockAttendanceRepository.create.mockResolvedValue({ id: 'new-attendance' });
  mockAttendanceRepository.update.mockResolvedValue(existingRecord);
  mockAttendanceRepository.getById.mockResolvedValue(existingRecord);
});

async function chooseDate(date = new Date()) {
  await fireEvent.press(screen.getByRole('button', { name: /Session date/ }));
  const options = mockOpenDateTimePicker.mock.calls.at(-1)?.[0] as
    | { mode: string; onValueChange: (event: unknown, date?: Date) => void }
    | undefined;
  if (!options) throw new Error('The Android date picker was not opened.');
  expect(options.mode).toBe('date');
  await act(async () => options.onValueChange({ type: 'set' }, date));
}

it('creates an attendance record with an explicitly chosen course, date, and status', async () => {
  await render(<AttendanceFormScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Astronomy' }));
  await chooseDate();
  await fireEvent.press(screen.getByRole('button', { name: 'Present' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Add attendance' }));

  await waitFor(() =>
    expect(mockAttendanceRepository.create).toHaveBeenCalledWith({
      courseId: 'course-1',
      sessionDate: expect.any(String),
      sessionStartTime: null,
      sessionEndTime: null,
      status: 'PRESENT',
      notes: '',
    })
  );
});

it('requires a course and status and does not create records with invalid input', async () => {
  await render(<AttendanceFormScreen />);
  await screen.findByRole('button', { name: 'Astronomy' });
  await fireEvent.press(screen.getByRole('button', { name: 'Add attendance' }));
  expect(await screen.findByText('Choose a course for this attendance record.')).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: 'Astronomy' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Add attendance' }));
  expect(await screen.findByText('Choose an attendance status.')).toBeTruthy();
  expect(mockAttendanceRepository.create).not.toHaveBeenCalled();
});

it('prefills course, date, and times from a scheduled class route', async () => {
  mockRouteParams = {
    courseId: 'course-1',
    date: '2026-12-16',
    startTime: '08:30',
    endTime: '09:45',
  };
  await render(<AttendanceFormScreen />);
  await screen.findByRole('button', { name: 'Astronomy' });

  expect(screen.getByRole('button', { name: /Wed, Dec 16, 2026/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: /8:30/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: /9:45/ })).toBeTruthy();
});

it('loads and updates an existing attendance record', async () => {
  mockRouteParams = { id: 'attendance-1' };
  await render(<AttendanceFormScreen />);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Present' }).props.accessibilityState.selected).toBe(
      true
    )
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Late' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));

  await waitFor(() =>
    expect(mockAttendanceRepository.update).toHaveBeenCalledWith('attendance-1', {
      courseId: 'course-1',
      sessionDate: '2026-12-10',
      sessionStartTime: '09:00',
      sessionEndTime: '10:00',
      status: 'LATE',
      notes: 'On time',
    })
  );
});

it('displays duplicate-session errors from the repository', async () => {
  mockAttendanceRepository.create.mockRejectedValue(
    new Error('Attendance has already been recorded for this course session.')
  );
  await render(<AttendanceFormScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Astronomy' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Present' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Add attendance' }));

  expect(
    await screen.findByText('Attendance has already been recorded for this course session.')
  ).toBeTruthy();
});
