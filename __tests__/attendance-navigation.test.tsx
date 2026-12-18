import type { ReactNode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import MoreScreen from '@/app/(tabs)/more';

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
  router: { push: jest.fn() },
}));

jest.mock('lucide-react-native', () => {
  const MockIcon = () => null;
  return {
    CalendarClock: MockIcon,
    ClipboardCheck: MockIcon,
    GraduationCap: MockIcon,
    MoreHorizontal: MockIcon,
    TrendingUp: MockIcon,
  };
});

it('opens Attendance from More', async () => {
  const router = jest.requireMock('expo-router').router as { push: jest.Mock };
  await render(<MoreScreen />);

  await fireEvent.press(screen.getByRole('button', { name: 'Attendance' }));
  expect(router.push).toHaveBeenCalledWith('/attendance');
});
