import type { ReactNode } from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import AttendanceScreen from '@/app/attendance';
import type { AttendanceRecord } from '@/repositories/attendance-repository';

const mockAttendanceRepository = {
  getOverview: jest.fn(),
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

jest.mock('expo-router', () => ({
  __esModule: true,
  router: { push: jest.fn(), back: jest.fn() },
  useFocusEffect: (callback: () => void | (() => void)) => {
    const React = require('react');
    React.useEffect(callback, [callback]);
  },
}));

jest.mock('@/database/DatabaseProvider', () => {
  const database = {};
  return { useDatabase: () => database };
});

jest.mock('@/repositories/attendance-repository', () => ({
  AttendanceRepository: jest.fn(() => mockAttendanceRepository),
}));

jest.mock('lucide-react-native', () => {
  const MockIcon = () => null;
  return {
    AlertCircle: MockIcon,
    CalendarDays: MockIcon,
    CheckCircle2: MockIcon,
    Clock3: MockIcon,
    ClipboardCheck: MockIcon,
    Pencil: MockIcon,
    Plus: MockIcon,
    Search: MockIcon,
    Trash2: MockIcon,
  };
});

const mockRouter = jest.requireMock('expo-router').router as { push: jest.Mock };
const record = (overrides: Partial<AttendanceRecord> = {}): AttendanceRecord => ({
  id: 'attendance-1',
  courseId: 'course-1',
  courseName: 'Astronomy',
  sessionDate: '2026-12-10',
  sessionStartTime: '09:00',
  sessionEndTime: '10:00',
  status: 'PRESENT',
  notes: 'Present note',
  createdAt: '2026-12-10T12:00:00.000Z',
  updatedAt: '2026-12-10T12:00:00.000Z',
  ...overrides,
});
function overview(records: AttendanceRecord[] = [record()]) {
  const grouped = new Map<string, AttendanceRecord[]>();
  for (const item of records) {
    const group = grouped.get(item.courseId);
    if (group) group.push(item);
    else grouped.set(item.courseId, [item]);
  }
  const courses = [...grouped.entries()].map(([courseId, items]) => {
    const presentSessions = items.filter((item) => item.status === 'PRESENT').length;
    const absentSessions = items.filter((item) => item.status === 'ABSENT').length;
    const lateSessions = items.filter((item) => item.status === 'LATE').length;
    const excusedSessions = items.filter((item) => item.status === 'EXCUSED').length;
    const eligibleSessions = items.length - excusedSessions;
    const attendedSessions = presentSessions + lateSessions;
    const percentage = eligibleSessions ? (attendedSessions / eligibleSessions) * 100 : null;
    return {
      courseId,
      courseName: items[0]?.courseName ?? 'Course unavailable',
      totalRecordedSessions: items.length,
      presentSessions,
      absentSessions,
      lateSessions,
      excusedSessions,
      eligibleSessions,
      attendedSessions,
      attendancePercentage: percentage,
      level:
        percentage === null
          ? 'unavailable' as const
          : percentage < 60
            ? 'critical' as const
            : percentage < 75
              ? 'warning' as const
              : 'normal' as const,
    };
  });
  const presentSessions = records.filter((item) => item.status === 'PRESENT').length;
  const absentSessions = records.filter((item) => item.status === 'ABSENT').length;
  const lateSessions = records.filter((item) => item.status === 'LATE').length;
  const excusedSessions = records.filter((item) => item.status === 'EXCUSED').length;
  const eligibleSessions = records.length - excusedSessions;
  const attendedSessions = presentSessions + lateSessions;
  const statusSummary = {
    totalRecordedSessions: records.length,
    presentSessions,
    absentSessions,
    lateSessions,
    excusedSessions,
    eligibleSessions,
    attendedSessions,
    attendancePercentage: eligibleSessions ? (attendedSessions / eligibleSessions) * 100 : null,
    coursesWithRecords: courses.length,
    level:
      eligibleSessions === 0
        ? 'unavailable' as const
        : (attendedSessions / eligibleSessions) * 100 < 60
          ? 'critical' as const
          : (attendedSessions / eligibleSessions) * 100 < 75
            ? 'warning' as const
            : 'normal' as const,
  };
  return {
    records,
    courses,
    summary: statusSummary,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAttendanceRepository.getOverview.mockResolvedValue(overview());
  mockAttendanceRepository.delete.mockResolvedValue(true);
});

it('shows the empty state and opens the Add Attendance form', async () => {
  mockAttendanceRepository.getOverview.mockResolvedValue(overview([]));
  await render(<AttendanceScreen />);

  expect(await screen.findByText('No attendance recorded')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Add attendance' }));
  expect(mockRouter.push).toHaveBeenCalledWith('/attendance-form');
});

it('shows weighted summaries, filters attendance status, and opens an edit route', async () => {
  mockAttendanceRepository.getOverview.mockResolvedValue(
    overview([
      record(),
      record({ id: 'attendance-2', status: 'ABSENT', notes: 'Absent note' }),
      record({ id: 'attendance-3', status: 'LATE', notes: 'Late note' }),
    ])
  );
  await render(<AttendanceScreen />);

  expect(await screen.findByText('Course attendance')).toBeTruthy();
  expect(screen.getByText('Attendance history')).toBeTruthy();
  await fireEvent.press(screen.getByRole('tab', { name: 'Absent' }));
  expect(screen.getByText('Absent note')).toBeTruthy();
  expect(screen.queryByText('Present note')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Edit' }));
  expect(mockRouter.push).toHaveBeenCalledWith({
    pathname: '/attendance-form',
    params: { id: 'attendance-2' },
  });
});

it.each([
  ['Present', 'present-only'],
  ['Absent', 'absent-only'],
  ['Late', 'late-only'],
  ['Excused', 'excused-only'],
])('filters history to %s records', async (filterLabel, matchingNote) => {
  const statuses = [
    record({ id: 'present', notes: 'present-only' }),
    record({ id: 'absent', status: 'ABSENT', notes: 'absent-only' }),
    record({ id: 'late', status: 'LATE', notes: 'late-only' }),
    record({ id: 'excused', status: 'EXCUSED', notes: 'excused-only' }),
  ];
  mockAttendanceRepository.getOverview.mockResolvedValue(overview(statuses));
  await render(<AttendanceScreen />);
  await screen.findByText('Attendance history');

  await fireEvent.press(screen.getByRole('tab', { name: filterLabel }));
  expect(screen.getByText(matchingNote)).toBeTruthy();
  for (const otherNote of statuses.map((item) => item.notes)) {
    if (otherNote !== matchingNote) expect(screen.queryByText(otherNote ?? '')).toBeNull();
  }
});

it('confirms deletion before removing a record and refreshes the list', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mockAttendanceRepository.getOverview
    .mockResolvedValueOnce(overview())
    .mockResolvedValueOnce(overview([]));
  await render(<AttendanceScreen />);

  await screen.findByText('Present note');
  await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
  expect(alert).toHaveBeenCalledWith(
    'Delete attendance record?',
    expect.stringContaining('Astronomy'),
    expect.any(Array)
  );
  const deleteOption = alert.mock.calls[0]?.[2]?.find((option) => option.text === 'Delete');
  await act(async () => {
    deleteOption?.onPress?.();
  });

  await waitFor(() => expect(mockAttendanceRepository.delete).toHaveBeenCalledWith('attendance-1'));
  expect(await screen.findByText('No attendance recorded')).toBeTruthy();
  alert.mockRestore();
});

it('searches attendance history and course summaries by course name', async () => {
  mockAttendanceRepository.getOverview.mockResolvedValue(
    overview([
      record(),
      record({
        id: 'attendance-2',
        courseId: 'course-2',
        courseName: 'History',
        notes: 'History note',
      }),
    ])
  );
  await render(<AttendanceScreen />);
  await screen.findByText('History note');

  await fireEvent.changeText(screen.getByLabelText('Search attendance courses'), 'astro');
  expect(screen.getByText('Present note')).toBeTruthy();
  expect(screen.queryByText('History note')).toBeNull();
});
