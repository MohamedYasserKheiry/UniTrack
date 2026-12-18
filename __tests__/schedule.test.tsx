import type { ReactNode } from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import ScheduleScreen from '@/app/(tabs)/schedule';
import type { ClassSession } from '@/repositories/class-schedule-repository';
import { getLocalDateString } from '@/domain/schedule';

const mockScheduleRepository = {
  getWeeklySchedule: jest.fn(),
  delete: jest.fn(),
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

jest.mock('@/database/DatabaseProvider', () => {
  const database = {};
  return { useDatabase: () => database };
});

jest.mock('@/repositories/class-schedule-repository', () => ({
  ClassScheduleRepository: jest.fn(() => mockScheduleRepository),
}));

jest.mock('@/repositories/course-repository', () => ({
  CourseRepository: class {
    async getAllActive() {
      return [{ id: 'course-1', name: 'Astronomy' }, { id: 'course-2', name: 'History' }];
    }
  },
}));

jest.mock('lucide-react-native', () => {
  const MockIcon = () => null;
  return {
    CalendarDays: MockIcon,
    ClipboardCheck: MockIcon,
    ChevronLeft: MockIcon,
    ChevronRight: MockIcon,
    Clock3: MockIcon,
    MapPin: MockIcon,
    Plus: MockIcon,
    SquarePen: MockIcon,
    Trash2: MockIcon,
  };
});

const mockRouter = jest.requireMock('expo-router').router as {
  push: jest.Mock;
  back: jest.Mock;
};

const mondaySession = {
  id: 'monday-class',
  courseId: 'course-1',
  title: 'Lecture',
  dayOfWeek: 1,
  startsAt: '09:00',
  endsAt: '10:15',
  location: 'Science Hall 204',
  startDate: null,
  endDate: null,
  createdAt: '',
  updatedAt: '',
};
const tuesdaySession = {
  ...mondaySession,
  id: 'tuesday-class',
  courseId: 'course-2',
  title: 'Seminar',
  dayOfWeek: 2,
  startsAt: '11:00',
  endsAt: '12:00',
  location: null,
};

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockScheduleRepository.getWeeklySchedule.mockResolvedValue([
    mondaySession,
    tuesdaySession,
  ]);
  mockScheduleRepository.delete.mockResolvedValue(true);
});

it('shows all seven weekdays and filters the timetable by the selected day', async () => {
  await render(<ScheduleScreen />);

  for (const weekday of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']) {
    expect(screen.getByRole('button', { name: weekday })).toBeTruthy();
  }

  await fireEvent.press(screen.getByRole('button', { name: 'Monday' }));
  expect(await screen.findByText('Astronomy')).toBeTruthy();
  expect(screen.getByText('Lecture')).toBeTruthy();
  expect(screen.getByText('Science Hall 204')).toBeTruthy();
  expect(screen.queryByText('Seminar')).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Tuesday' }));
  expect(await screen.findByText('Seminar')).toBeTruthy();
  expect(screen.queryByText('Lecture')).toBeNull();
});

it('keeps the latest week when an earlier schedule request resolves afterward', async () => {
  const earlierWeek = createDeferred<ClassSession[]>();
  const latestWeek = createDeferred<ClassSession[]>();
  mockScheduleRepository.getWeeklySchedule
    .mockReturnValueOnce(earlierWeek.promise)
    .mockReturnValueOnce(latestWeek.promise);
  const weekday = new Date().getDay();
  const staleSession = { ...mondaySession, id: 'stale-week', title: 'Stale week', dayOfWeek: weekday };
  const currentSession = {
    ...mondaySession,
    id: 'current-week',
    title: 'Current week',
    dayOfWeek: weekday,
  };

  await render(<ScheduleScreen />);
  await waitFor(() => expect(mockScheduleRepository.getWeeklySchedule).toHaveBeenCalledTimes(1));
  await fireEvent.press(screen.getByRole('button', { name: 'Next week' }));
  await waitFor(() => expect(mockScheduleRepository.getWeeklySchedule).toHaveBeenCalledTimes(2));

  await act(async () => {
    latestWeek.resolve([currentSession]);
    await latestWeek.promise;
  });
  expect(await screen.findByText('Current week')).toBeTruthy();

  await act(async () => {
    earlierWeek.resolve([staleSession]);
    await earlierWeek.promise;
  });
  expect(screen.getByText('Current week')).toBeTruthy();
  expect(screen.queryByText('Stale week')).toBeNull();
});

it('opens the add/edit form and confirms before deleting a class', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mockScheduleRepository.getWeeklySchedule
    .mockResolvedValueOnce([mondaySession])
    .mockResolvedValueOnce([]);
  await render(<ScheduleScreen />);

  await fireEvent.press(screen.getByRole('button', { name: 'Monday' }));
  expect(await screen.findByText('Lecture')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Add class' }));
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/schedule-form', params: {} });

  await fireEvent.press(screen.getByRole('button', { name: 'Edit' }));
  expect(mockRouter.push).toHaveBeenCalledWith({
    pathname: '/schedule-form',
    params: { id: 'monday-class' },
  });

  await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
  expect(alert).toHaveBeenCalledWith(
    'Delete class?',
    'Lecture will be removed from your weekly schedule.',
    expect.any(Array)
  );
  const deleteOption = alert.mock.calls[0]?.[2]?.find((option) => option.text === 'Delete');
  deleteOption?.onPress?.();
  await waitFor(() => expect(mockScheduleRepository.delete).toHaveBeenCalledWith('monday-class'));
  await screen.findByText('No classes scheduled');
  alert.mockRestore();
});

it('opens attendance with the selected class course, date, and times', async () => {
  const now = new Date();
  const todaySession = {
    ...mondaySession,
    id: 'today-class',
    dayOfWeek: now.getDay(),
    startsAt: '00:00',
    endsAt: '00:30',
  };
  mockScheduleRepository.getWeeklySchedule.mockResolvedValue([todaySession]);
  await render(<ScheduleScreen />);

  const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(now);
  await fireEvent.press(screen.getByRole('button', { name: weekday }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Record attendance' }));

  expect(mockRouter.push).toHaveBeenCalledWith({
    pathname: '/attendance-form',
    params: {
      courseId: todaySession.courseId,
      date: getLocalDateString(now),
      startTime: todaySession.startsAt,
      endTime: todaySession.endsAt,
    },
  });
});
