import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import NotificationsScreen from '@/app/notifications';
import MoreScreen from '@/app/(tabs)/more';
import type {
  NotificationHistoryItem,
  NotificationPreferences,
} from '@/domain/notifications';

const mockNotificationRepository = {
  getPreferences: jest.fn(),
  getHistory: jest.fn(),
  updatePreferences: jest.fn(),
  markRead: jest.fn(),
  markAllRead: jest.fn(),
  deleteHistory: jest.fn(),
};
const mockSynchronize = jest.fn();
const defaultPreferences: NotificationPreferences = {
  enabled: true,
  examsEnabled: true,
  classesEnabled: true,
  deadlinesEnabled: true,
  examIntervals: [1440, 60],
  classIntervals: [15],
  deadlineIntervals: [1440, 60],
};
const historyItem: NotificationHistoryItem = {
  id: 'history-1',
  notificationId: 'native-1',
  category: 'exam',
  eventId: 'exam-1',
  title: 'Exam reminder',
  body: 'Chemistry · Apr 2, 10:00 AM',
  destination: '/exam-form?id=exam-1',
  scheduledFor: '2027-04-02T09:00:00.000Z',
  receivedAt: '2027-04-02T08:00:00.000Z',
  readAt: null,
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

jest.mock('@/repositories/notification-repository', () => ({
  NotificationRepository: jest.fn(() => mockNotificationRepository),
}));

jest.mock('@/services/notification-service', () => ({
  AcademicNotificationService: jest.fn(() => ({ synchronize: mockSynchronize })),
  getNotificationPermissionStatus: jest.fn(),
  requestNotificationPermission: jest.fn(),
}));

jest.mock('lucide-react-native', () => {
  const MockIcon = () => null;
  return {
    Bell: MockIcon,
    BellOff: MockIcon,
    CalendarClock: MockIcon,
    Check: MockIcon,
    ClipboardList: MockIcon,
    Clock3: MockIcon,
    Pencil: MockIcon,
    Plus: MockIcon,
    Trash2: MockIcon,
    MoreHorizontal: MockIcon,
    GraduationCap: MockIcon,
    ClipboardCheck: MockIcon,
    CalendarDays: MockIcon,
    TrendingUp: MockIcon,
    Settings2: MockIcon,
  };
});

const mockRouter = jest.requireMock('expo-router').router as {
  push: jest.Mock;
  back: jest.Mock;
};
const mockPermissionApi = jest.requireMock('@/services/notification-service') as {
  getNotificationPermissionStatus: jest.Mock;
  requestNotificationPermission: jest.Mock;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockNotificationRepository.getPreferences.mockResolvedValue(defaultPreferences);
  mockNotificationRepository.getHistory.mockResolvedValue([]);
  mockNotificationRepository.updatePreferences.mockImplementation(async (patch) => ({
    ...defaultPreferences,
    ...patch,
  }));
  mockNotificationRepository.markRead.mockResolvedValue(true);
  mockNotificationRepository.markAllRead.mockResolvedValue(1);
  mockNotificationRepository.deleteHistory.mockResolvedValue(true);
  mockPermissionApi.getNotificationPermissionStatus.mockResolvedValue('granted');
  mockPermissionApi.requestNotificationPermission.mockResolvedValue(true);
  mockSynchronize.mockResolvedValue(undefined);
});

it('shows a useful empty state and updates notification preferences', async () => {
  await render(<NotificationsScreen />);

  expect(await screen.findByText('No notifications yet')).toBeTruthy();
  await fireEvent(
    screen.getByRole('switch', { name: 'Exam reminders' }),
    'valueChange',
    false
  );
  await waitFor(() => {
    expect(mockNotificationRepository.updatePreferences).toHaveBeenCalledWith({
      examsEnabled: false,
    });
  });
  expect(mockSynchronize).toHaveBeenCalled();
});

it('does not enable reminders when the user denies device permission', async () => {
  mockNotificationRepository.getPreferences.mockResolvedValue({
    ...defaultPreferences,
    enabled: false,
  });
  mockPermissionApi.getNotificationPermissionStatus.mockResolvedValue('unknown');
  mockPermissionApi.requestNotificationPermission.mockResolvedValue(false);
  await render(<NotificationsScreen />);

  await screen.findByText('Your device will ask for notification permission when you enable reminders.');
  await fireEvent(
    screen.getByRole('switch', { name: 'All academic reminders' }),
    'valueChange',
    true
  );

  expect(
    await screen.findByText(
      'Notification permission was not granted. You can enable it in device settings.'
    )
  ).toBeTruthy();
  expect(mockNotificationRepository.updatePreferences).not.toHaveBeenCalled();
});

it('updates reminder intervals and opens received history in its related screen', async () => {
  mockNotificationRepository.getHistory.mockResolvedValue([historyItem]);
  mockNotificationRepository.updatePreferences.mockImplementation(async (patch) => ({
    ...defaultPreferences,
    ...patch,
    examIntervals: patch.examIntervals ?? defaultPreferences.examIntervals,
  }));
  await render(<NotificationsScreen />);

  expect(await screen.findByText('Exam reminder')).toBeTruthy();
  await fireEvent.press(screen.getAllByRole('checkbox', { name: '1 hour before' })[0]!);
  await waitFor(() => {
    expect(mockNotificationRepository.updatePreferences).toHaveBeenCalledWith({
      examIntervals: [1440],
    });
  });
  await fireEvent.press(screen.getByRole('button', { name: 'Open notification: Exam reminder' }));

  await waitFor(() => expect(mockNotificationRepository.markRead).toHaveBeenCalledWith('history-1'));
  expect(mockRouter.push).toHaveBeenCalledWith('/exam-form?id=exam-1');
});

it('exposes the Notifications entry from More', async () => {
  await render(<MoreScreen />);

  await fireEvent.press(screen.getByRole('button', { name: 'Notifications' }));
  expect(mockRouter.push).toHaveBeenCalledWith('/notifications');
});

it('exposes the Settings entry from More', async () => {
  await render(<MoreScreen />);

  await fireEvent.press(screen.getByRole('button', { name: 'Settings' }));
  expect(mockRouter.push).toHaveBeenCalledWith('/settings');
});
