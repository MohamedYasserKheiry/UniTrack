import type { ReactNode } from 'react';
import { Alert, type AlertButton } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import SettingsScreen from '@/app/settings';
import type { LocalBackupDocument } from '@/domain/backup';

const mockSettingsRepository = { getLastBackupAt: jest.fn() };
const mockBackupRepository = { restoreBackup: jest.fn(), resetAllData: jest.fn() };
const mockTransferService = { createAndShareBackup: jest.fn(), chooseBackup: jest.fn() };
const mockAppearance = {
  mode: 'system' as 'system' | 'light' | 'dark',
  error: null as string | null,
  updateMode: jest.fn(),
  reload: jest.fn(),
};
const mockSynchronize = jest.fn();
let alertButtons: AlertButton[] = [];
const backup: LocalBackupDocument = {
  format: 'unitrack-local-backup',
  formatVersion: 1,
  schemaVersion: 8,
  appVersion: '1.0.0',
  exportedAt: '2027-01-02T03:04:05.000Z',
  data: {
    appearance: 'dark',
    tables: {
      semesters: [],
      courses: [],
      assignments: [],
      classes: [],
      exams: [],
      grade_entries: [],
      attendance_records: [],
      notification_preferences: [],
      notification_history: [],
    },
  },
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
    router: { back: jest.fn(), push: jest.fn() },
    useFocusEffect: (callback: () => void | (() => void)) => React.useEffect(callback, [callback]),
  };
});

const mockRouter = jest.requireMock('expo-router').router as {
  back: jest.Mock;
  push: jest.Mock;
};

jest.mock('@/database/DatabaseProvider', () => ({
  useDatabase: () => ({}),
}));

jest.mock('@/repositories/app-settings-repository', () => ({
  AppSettingsRepository: jest.fn(() => mockSettingsRepository),
}));

jest.mock('@/repositories/backup-repository', () => ({
  BackupRepository: jest.fn(() => mockBackupRepository),
}));

jest.mock('@/services/local-backup-service', () => ({
  LocalBackupService: jest.fn(() => mockTransferService),
}));

jest.mock('@/services/notification-service', () => ({
  synchronizeRemindersAfterChange: (...args: unknown[]) => mockSynchronize(...args),
}));

jest.mock('@/theme/AppearanceProvider', () => ({
  useAppearance: () => mockAppearance,
}));

jest.mock('lucide-react-native', () => {
  const MockIcon = () => null;
  return {
    Bell: MockIcon,
    Download: MockIcon,
    Moon: MockIcon,
    Smartphone: MockIcon,
    Sun: MockIcon,
    Trash2: MockIcon,
    Upload: MockIcon,
    MoreHorizontal: MockIcon,
    Settings2: MockIcon,
  };
});

beforeEach(() => {
  jest.clearAllMocks();
  mockAppearance.mode = 'system';
  mockAppearance.error = null;
  mockSettingsRepository.getLastBackupAt.mockResolvedValue(null);
  mockAppearance.updateMode.mockResolvedValue(undefined);
  mockAppearance.reload.mockResolvedValue(undefined);
  mockTransferService.createAndShareBackup.mockResolvedValue({ metadataWarning: null });
  mockTransferService.chooseBackup.mockResolvedValue(backup);
  mockBackupRepository.restoreBackup.mockResolvedValue({
    restoredRecords: 3,
    appearance: 'dark',
  });
  mockBackupRepository.resetAllData.mockResolvedValue(undefined);
  mockSynchronize.mockResolvedValue(null);
  alertButtons = [];
  jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
    alertButtons = buttons ?? [];
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('shows appearance choices, notification settings, backup metadata, and About details', async () => {
  await render(<SettingsScreen />);

  expect(await screen.findByText('No backup created yet')).toBeTruthy();
  expect(screen.getByRole('radio', { name: 'System appearance' })).toBeTruthy();
  expect(screen.getByRole('radio', { name: 'Light appearance' })).toBeTruthy();
  expect(screen.getByRole('radio', { name: 'Dark appearance' })).toBeTruthy();
  expect(screen.getByText('Notification preferences')).toBeTruthy();
  expect(screen.getByText(/Version/)).toBeTruthy();

  await fireEvent.press(screen.getByRole('radio', { name: 'Dark appearance' }));
  expect(mockAppearance.updateMode).toHaveBeenCalledWith('dark');
  expect(await screen.findByText('Dark appearance saved.')).toBeTruthy();
});

it('creates and exports a backup with clear success feedback', async () => {
  await render(<SettingsScreen />);

  await fireEvent.press(
    screen.getByRole('button', { name: 'Create and export backup' })
  );

  await waitFor(() => {
    expect(mockTransferService.createAndShareBackup).toHaveBeenCalledTimes(1);
  });
  expect(await screen.findByText('Backup file created and ready to share.')).toBeTruthy();
});

it('shows a warning if backup creation succeeds but its timestamp cannot be saved', async () => {
  mockTransferService.createAndShareBackup.mockResolvedValue({
    metadataWarning: 'Local settings are unavailable.',
  });
  await render(<SettingsScreen />);

  await fireEvent.press(
    screen.getByRole('button', { name: 'Create and export backup' })
  );

  expect(
    await screen.findByText(
      'Backup file created and shared, but the last-backup date could not be saved: Local settings are unavailable.'
    )
  ).toBeTruthy();
});

it('requires confirmation before restoring a selected backup', async () => {
  await render(<SettingsScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Restore from backup' }));

  await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith(
    'Replace local data?',
    expect.stringContaining('replaces the current courses'),
    expect.any(Array)
  ));
  expect(mockBackupRepository.restoreBackup).not.toHaveBeenCalled();

  await actPressButton('Restore backup');

  await waitFor(() => {
    expect(mockBackupRepository.restoreBackup).toHaveBeenCalledWith(backup);
  });
  expect(mockAppearance.reload).toHaveBeenCalled();
  expect(mockSynchronize).toHaveBeenCalled();
  expect(await screen.findByText('Backup restored (3 records).')).toBeTruthy();
});

it('warns when restored data cannot reschedule reminders', async () => {
  mockSynchronize.mockResolvedValue('Device permission is unavailable.');
  await render(<SettingsScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Restore from backup' }));
  await waitFor(() => expect(alertButtons.length).toBeGreaterThan(0));
  await actPressButton('Restore backup');

  expect(
    await screen.findByText(
      'Backup restored (3 records), but reminders could not be refreshed: Device permission is unavailable.'
    )
  ).toBeTruthy();
});

it('only resets data after destructive confirmation', async () => {
  await render(<SettingsScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Reset all local data' }));

  expect(mockBackupRepository.resetAllData).not.toHaveBeenCalled();
  expect(Alert.alert).toHaveBeenCalledWith(
    'Reset all local data?',
    expect.stringContaining('permanently removes all academic records'),
    expect.any(Array)
  );

  await actPressButton('Reset data');

  await waitFor(() => expect(mockBackupRepository.resetAllData).toHaveBeenCalledTimes(1));
  expect(mockSynchronize).toHaveBeenCalled();
  expect(await screen.findByText('All local academic data has been reset.')).toBeTruthy();
});

it('reports malformed backup selection without opening a replacement confirmation', async () => {
  mockTransferService.chooseBackup.mockRejectedValue(new Error('The selected file is invalid.'));
  await render(<SettingsScreen />);

  await fireEvent.press(screen.getByRole('button', { name: 'Restore from backup' }));

  expect(await screen.findByText('The selected file is invalid.')).toBeTruthy();
  expect(Alert.alert).not.toHaveBeenCalled();
  expect(mockBackupRepository.restoreBackup).not.toHaveBeenCalled();
});

it('opens notification preferences from Settings', async () => {
  await render(<SettingsScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Notification preferences' }));

  expect(mockRouter.push).toHaveBeenCalledWith('/notifications');
});

async function actPressButton(label: string): Promise<void> {
  const button = alertButtons.find((candidate) => candidate.text === label);
  if (!button?.onPress) throw new Error(`Alert button ${label} was not available.`);
  await act(async () => {
    await button.onPress?.();
  });
}
