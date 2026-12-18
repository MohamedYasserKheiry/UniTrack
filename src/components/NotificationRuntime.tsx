import { router, type Href } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';

import { useDatabase } from '@/database/DatabaseProvider';
import { AcademicNotificationService, recordDeliveredNotification } from '@/services/notification-service';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export function NotificationRuntime() {
  const database = useDatabase();

  useEffect(() => {
    let active = true;
    const service = new AcademicNotificationService(database);

    const synchronize = () => {
      void service.synchronize().catch((error: unknown) => {
        console.error('Failed to synchronize academic reminders.', error);
      });
    };

    const received = Notifications.addNotificationReceivedListener((notification) => {
      void saveReceived(database, notification).catch((error: unknown) => {
        console.error('Failed to save notification history.', error);
      });
    });

    const response = Notifications.addNotificationResponseReceivedListener((result) => {
      const notification = result.notification;
      void saveReceived(database, notification).catch((error: unknown) => {
        console.error('Failed to save notification history.', error);
      });
      openNotificationDestination(notification.request.content.data);
    });

    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') synchronize();
    });

    void Notifications.getLastNotificationResponseAsync()
      .then(async (lastResponse) => {
        if (!active || !lastResponse) return;
        const notification = lastResponse.notification;
        await saveReceived(database, notification);
        openNotificationDestination(notification.request.content.data);
        await Notifications.clearLastNotificationResponseAsync();
      })
      .catch((error: unknown) => {
        console.error('Failed to process the last notification response.', error);
      });

    synchronize();

    return () => {
      active = false;
      received.remove();
      response.remove();
      appState.remove();
    };
  }, [database]);

  return null;
}

async function saveReceived(
  database: SQLiteDatabase,
  notification: Notifications.Notification
): Promise<void> {
  await recordDeliveredNotification(
    database,
    notification.request.identifier,
    notification.request.content.data,
    notification.request.content.title,
    notification.request.content.body
  );
}

function openNotificationDestination(data: unknown): void {
  if (typeof data !== 'object' || data === null || !('destination' in data)) return;
  const destination = data.destination;
  if (
    typeof destination === 'string' &&
    /^\/(exam-form|schedule-form|assignment-form)\?id=[^&]+$/.test(destination)
  ) {
    router.push(destination as Href);
  }
}
