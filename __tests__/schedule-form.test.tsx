import type { ReactNode } from 'react';
import { Platform } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import ScheduleFormScreen from '@/app/schedule-form';
import { ConflictError } from '@/domain/errors';

const mockScheduleRepository = {
  create: jest.fn(),
  update: jest.fn(),
  getById: jest.fn(),
};
const mockIosPickerHours = [9, 10];
let mockIosPickerIndex = 0;
let mockRouteParams: { id?: string } = {};
const originalPlatformOs = Object.getOwnPropertyDescriptor(Platform, 'OS');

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

jest.mock('@/repositories/class-schedule-repository', () => ({
  ClassScheduleRepository: jest.fn(() => mockScheduleRepository),
}));

jest.mock('@/repositories/course-repository', () => ({
  CourseRepository: class {
    async getAllActive() {
      return [{ id: 'course-1', name: 'Astronomy' }];
    }
  },
}));

jest.mock('@react-native-community/datetimepicker', () => {
  const React = require('react');
  const { Pressable, Text } = require('react-native');
  return {
    __esModule: true,
    default: ({ mode, onChange }: { mode: string; onChange: (event: unknown, date: Date) => void }) =>
      React.createElement(
        Pressable,
        {
          accessibilityRole: 'button',
          accessibilityLabel: `Set ${mode} picker value`,
          onPress: () => {
            const hour = mockIosPickerHours[mockIosPickerIndex] ?? 9;
            mockIosPickerIndex += 1;
            onChange(null, new Date(2026, 11, 17, hour, 0));
          },
        },
        React.createElement(Text, null, 'Picker')
      ),
    DateTimePickerAndroid: { open: jest.fn() },
  };
});

jest.mock('lucide-react-native', () => {
  const MockIcon = () => null;
  return {
    ArrowLeft: MockIcon,
    Check: MockIcon,
    Clock3: MockIcon,
    MapPin: MockIcon,
    Plus: MockIcon,
  };
});

const mockRouter = jest.requireMock('expo-router').router as {
  push: jest.Mock;
  back: jest.Mock;
};
const mockOpenTimePicker = jest.requireMock(
  '@react-native-community/datetimepicker'
).DateTimePickerAndroid.open as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mockRouteParams = {};
  mockIosPickerIndex = 0;
  mockScheduleRepository.create.mockResolvedValue({ id: 'new-session' });
  mockScheduleRepository.update.mockResolvedValue({ id: 'existing-session' });
  mockScheduleRepository.getById.mockResolvedValue({
    id: 'existing-session',
    courseId: 'course-1',
    title: 'Lecture',
    dayOfWeek: 1,
    startsAt: '09:00',
    endsAt: '10:00',
    location: 'Room 10',
  });
});

async function completeRequiredFields() {
  await fireEvent.press(screen.getByRole('button', { name: 'Astronomy' }));
  await changeText('Class title', 'Weekly lecture');
  await fireEvent.press(screen.getByRole('button', { name: 'Monday' }));
  await chooseTime('Start time', 9);
  await chooseTime('End time', 10);
  await waitFor(() => expect(screen.getByText(/9:00|9:00 AM/)).toBeTruthy());
}

async function changeText(label: string, value: string) {
  await fireEvent.changeText(screen.getByLabelText(label), value);
}

async function chooseTime(label: string, hour: number) {
  await fireEvent.press(screen.getByRole('button', { name: label }));
  const options = mockOpenTimePicker.mock.calls.at(-1)?.[0];
  if (options) {
    const date = new Date();
    date.setHours(hour, 0, 0, 0);
    await act(async () => options.onValueChange({ type: 'set' }, date));
  } else {
    await fireEvent.press(screen.getByRole('button', { name: 'Set time picker value' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Set time' }));
  }
}

it('creates a recurring class with a selected course, weekday, times, and location', async () => {
  await render(<ScheduleFormScreen />);
  await screen.findByRole('button', { name: 'Astronomy' });
  await completeRequiredFields();
  await changeText('Class location', 'Science Hall 204');
  expect(screen.getByLabelText('Class location').props.value).toBe('Science Hall 204');
  await fireEvent.press(screen.getByRole('button', { name: 'Add class' }));

  await waitFor(() =>
    expect(mockScheduleRepository.create).toHaveBeenCalledWith({
      courseId: 'course-1',
      title: 'Weekly lecture',
      dayOfWeek: 1,
      startsAt: '09:00',
      endsAt: '10:00',
      location: 'Science Hall 204',
    })
  );
});

it('updates an existing class session', async () => {
  mockRouteParams = { id: 'existing-session' };
  await render(<ScheduleFormScreen />);
  await waitFor(() =>
    expect(screen.getByLabelText('Class title').props.value).toBe('Lecture')
  );
  await changeText('Class title', 'Updated lecture');
  await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));

  await waitFor(() =>
    expect(mockScheduleRepository.update).toHaveBeenCalledWith('existing-session', {
      courseId: 'course-1',
      title: 'Updated lecture',
      dayOfWeek: 1,
      startsAt: '09:00',
      endsAt: '10:00',
      location: 'Room 10',
    })
  );
});

it('shows a clear conflict message when a new class overlaps', async () => {
  mockScheduleRepository.create.mockRejectedValue(
    new ConflictError('This class session overlaps an existing session.')
  );
  await render(<ScheduleFormScreen />);
  await screen.findByRole('button', { name: 'Astronomy' });
  await completeRequiredFields();
  await fireEvent.press(screen.getByRole('button', { name: 'Add class' }));

  expect(
    await screen.findByText('This class overlaps another class on the selected day. Choose a different time.')
  ).toBeTruthy();
});
