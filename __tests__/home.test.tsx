import type { ReactNode } from 'react';
import type { StyleProp, TextStyle } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import HomeScreen from '@/app/(tabs)/index';

const mockFocusCallbacks: Array<() => void | (() => void)> = [];
const mockGradeRepository = { getOverview: jest.fn() };
const mockAttendanceRepository = { getOverallSummary: jest.fn() };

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
    Link: ({ children, style }: { children?: ReactNode; style?: StyleProp<TextStyle> }) =>
      React.createElement(Text, { style }, children),
    router: { push: jest.fn() },
    useFocusEffect: (callback: () => void | (() => void)) => {
      mockFocusCallbacks.push(callback);
      React.useEffect(callback, [callback]);
    },
  };
});

jest.mock('@/database/DatabaseProvider', () => {
  const database = {};
  return { useDatabase: () => database };
});

jest.mock('@/repositories/course-repository', () => ({
  CourseRepository: class {
    async getAllActive() {
      return [{ id: 'course-1', name: 'Computer Science' }];
    }
    async getAllArchived() {
      return [];
    }
  },
}));

jest.mock('@/repositories/exam-repository', () => ({
  ExamRepository: class {
    async getUpcoming() {
      return [
        {
          id: 'exam-1',
          courseId: 'course-1',
          title: 'Systems final',
          startsAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          endsAt: null,
          location: null,
          notes: null,
          createdAt: '',
          updatedAt: '',
        },
      ];
    }
  },
}));

jest.mock('@/repositories/grade-repository', () => ({
  GradeRepository: jest.fn(() => mockGradeRepository),
}));

jest.mock('@/repositories/attendance-repository', () => ({
  AttendanceRepository: jest.fn(() => mockAttendanceRepository),
}));

jest.mock('@/repositories/class-schedule-repository', () => ({
  ClassScheduleRepository: class {
    async getWeeklySchedule() {
      return [
        {
          id: 'class-1',
          courseId: 'course-1',
          title: 'Lecture',
          dayOfWeek: new Date().getDay(),
          startsAt: '23:59',
          endsAt: '23:59',
          location: 'Room 12',
          startDate: null,
          endDate: null,
          createdAt: '',
          updatedAt: '',
        },
      ];
    }
  },
}));

jest.mock('@/repositories/assignment-repository', () => ({
  AssignmentRepository: class {
    async getAll() {
      return [
        {
          id: 'assignment-1',
          courseId: 'course-1',
          title: 'Read chapter six',
          description: null,
          dueAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
          status: 'todo',
          priority: 'high',
          createdAt: '',
          updatedAt: '',
        },
      ];
    }
  },
}));

jest.mock('lucide-react-native', () => {
  const MockIcon = () => null;
  return {
    BookOpen: MockIcon,
    CalendarClock: MockIcon,
    CalendarDays: MockIcon,
    ClipboardCheck: MockIcon,
    Clock3: MockIcon,
    GraduationCap: MockIcon,
    MapPin: MockIcon,
    Sparkles: MockIcon,
  };
});

beforeEach(() => {
  mockAttendanceRepository.getOverallSummary.mockResolvedValue({
    totalRecordedSessions: 0,
    presentSessions: 0,
    absentSessions: 0,
    lateSessions: 0,
    excusedSessions: 0,
    eligibleSessions: 0,
    attendedSessions: 0,
    attendancePercentage: null,
    coursesWithRecords: 0,
    level: 'unavailable',
  });
});

it('renders the dashboard with a personalized greeting and academic sections', async () => {
  mockGradeRepository.getOverview.mockResolvedValue({
    entries: [],
    summary: {
      overallGpa: 3.25,
      overallPercentage: 86.5,
      courseCount: 2,
      assessmentCount: 4,
      gradeEntryCount: 4,
      bestCourse: null,
      lowestCourse: null,
      courses: [],
    },
  });
  await render(<HomeScreen />);
  expect(screen.getByText('UniTrack')).toBeTruthy();
  expect(screen.getByText(/Good (morning|afternoon|evening)!/)).toBeTruthy();
  expect(screen.getByText('Academic overview')).toBeTruthy();
  expect(await screen.findByText('1 active course')).toBeTruthy();
  expect(await screen.findByText('1 overdue')).toBeTruthy();
  expect(screen.getByText('Read chapter six')).toBeTruthy();
  expect(screen.getByText('Upcoming exams')).toBeTruthy();
  expect(await screen.findByText('Systems final')).toBeTruthy();
  expect(await screen.findAllByText('Computer Science')).toHaveLength(3);
  expect(screen.getByText('Room 12')).toBeTruthy();
  expect(await screen.findByText('3.25 / 4.00')).toBeTruthy();
});

it('refreshes the academic summary when the Dashboard regains focus', async () => {
  mockFocusCallbacks.length = 0;
  mockGradeRepository.getOverview
    .mockResolvedValueOnce({
      entries: [],
      summary: {
        overallGpa: 3.25,
        overallPercentage: 86.5,
        courseCount: 2,
        assessmentCount: 4,
        gradeEntryCount: 4,
        bestCourse: null,
        lowestCourse: null,
        courses: [],
      },
    })
    .mockResolvedValueOnce({
      entries: [],
      summary: {
        overallGpa: 3.75,
        overallPercentage: 91,
        courseCount: 3,
        assessmentCount: 6,
        gradeEntryCount: 6,
        bestCourse: null,
        lowestCourse: null,
        courses: [],
      },
    });

  await render(<HomeScreen />);
  expect(await screen.findByText('3.25 / 4.00')).toBeTruthy();
  const gradeFocusCallback = mockFocusCallbacks[mockFocusCallbacks.length - 1];
  await act(async () => {
    gradeFocusCallback?.();
  });
  expect(await screen.findByText('3.75 / 4.00')).toBeTruthy();
  expect(screen.getByText(/3 courses · 6 assessments/)).toBeTruthy();
});

it('shows and refreshes the overall attendance summary when Dashboard regains focus', async () => {
  mockFocusCallbacks.length = 0;
  mockAttendanceRepository.getOverallSummary
    .mockResolvedValueOnce({
      totalRecordedSessions: 2,
      presentSessions: 1,
      absentSessions: 1,
      lateSessions: 0,
      excusedSessions: 0,
      eligibleSessions: 2,
      attendedSessions: 1,
      attendancePercentage: 50,
      coursesWithRecords: 1,
      level: 'warning',
    })
    .mockResolvedValueOnce({
      totalRecordedSessions: 4,
      presentSessions: 2,
      absentSessions: 1,
      lateSessions: 1,
      excusedSessions: 0,
      eligibleSessions: 4,
      attendedSessions: 3,
      attendancePercentage: 75,
      coursesWithRecords: 2,
      level: 'normal',
    });
  mockGradeRepository.getOverview.mockResolvedValue({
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

  await render(<HomeScreen />);
  expect(await screen.findByText('50.0%')).toBeTruthy();
  const callbacks = [...new Set(mockFocusCallbacks)];
  await act(async () => {
    for (const callback of callbacks) callback?.();
  });
  expect(await screen.findByText('75.0%')).toBeTruthy();
});
