import type { SQLiteBindValue } from 'expo-sqlite';

import { ValidationError } from '@/domain/errors';
import {
  parseReminderIntervals,
  validateReminderIntervals,
  type NotificationCategory,
  type NotificationHistoryItem,
  type NotificationPreferences,
} from '@/domain/notifications';
import {
  normalizeIdentifier,
  normalizeIsoDateTime,
  normalizeRequiredText,
} from '@/domain/validation';
import {
  generateRecordId,
  type TransactionalRepositoryDatabase,
  withRepositoryError,
} from '@/repositories/repository-utils';

type PreferenceRow = {
  enabled: number;
  examsEnabled: number;
  classesEnabled: number;
  deadlinesEnabled: number;
  examIntervals: string;
  classIntervals: string;
  deadlineIntervals: string;
};

type ScheduledNotification = {
  id: string;
  scheduleKey: string;
  category: NotificationCategory;
  eventId: string;
  notificationId: string;
  scheduledFor: string;
};

type HistoryRow = NotificationHistoryItem;

const HISTORY_COLUMNS = `
  id,
  notification_id AS notificationId,
  category,
  event_id AS eventId,
  title,
  body,
  destination,
  scheduled_for AS scheduledFor,
  received_at AS receivedAt,
  read_at AS readAt
`;

export class NotificationRepository {
  constructor(private readonly database: TransactionalRepositoryDatabase) {}

  async getPreferences(): Promise<NotificationPreferences> {
    return withRepositoryError('retrieve notification preferences', async () => {
      const row = await this.database.getFirstAsync<PreferenceRow>(
        `SELECT enabled,
                exams_enabled AS examsEnabled,
                classes_enabled AS classesEnabled,
                deadlines_enabled AS deadlinesEnabled,
                exam_intervals AS examIntervals,
                class_intervals AS classIntervals,
                deadline_intervals AS deadlineIntervals
         FROM notification_preferences
         WHERE id = 1`
      );
      if (!row) throw new Error('Notification preferences have not been initialized.');
      return {
        enabled: row.enabled === 1,
        examsEnabled: row.examsEnabled === 1,
        classesEnabled: row.classesEnabled === 1,
        deadlinesEnabled: row.deadlinesEnabled === 1,
        examIntervals: parseReminderIntervals(row.examIntervals, 'exam'),
        classIntervals: parseReminderIntervals(row.classIntervals, 'class'),
        deadlineIntervals: parseReminderIntervals(row.deadlineIntervals, 'deadline'),
      };
    });
  }

  async updatePreferences(
    patch: Partial<NotificationPreferences>
  ): Promise<NotificationPreferences> {
    const updates: [string, SQLiteBindValue][] = [];
    if (patch.enabled !== undefined) updates.push(['enabled', Number(patch.enabled)]);
    if (patch.examsEnabled !== undefined) updates.push(['exams_enabled', Number(patch.examsEnabled)]);
    if (patch.classesEnabled !== undefined) updates.push(['classes_enabled', Number(patch.classesEnabled)]);
    if (patch.deadlinesEnabled !== undefined) {
      updates.push(['deadlines_enabled', Number(patch.deadlinesEnabled)]);
    }
    if (patch.examIntervals !== undefined) {
      updates.push([
        'exam_intervals',
        JSON.stringify(validateReminderIntervals(patch.examIntervals, 'exam')),
      ]);
    }
    if (patch.classIntervals !== undefined) {
      updates.push([
        'class_intervals',
        JSON.stringify(validateReminderIntervals(patch.classIntervals, 'class')),
      ]);
    }
    if (patch.deadlineIntervals !== undefined) {
      updates.push([
        'deadline_intervals',
        JSON.stringify(validateReminderIntervals(patch.deadlineIntervals, 'deadline')),
      ]);
    }
    if (updates.length === 0) throw new ValidationError('At least one notification preference is required.');

    return withRepositoryError('update notification preferences', async () => {
      const assignments = updates.map(([column]) => `${column} = ?`);
      const values = updates.map(([, value]) => value);
      assignments.push('updated_at = ?');
      values.push(new Date().toISOString());
      await this.database.runAsync(
        `UPDATE notification_preferences SET ${assignments.join(', ')} WHERE id = 1`,
        ...values
      );
      return this.getPreferences();
    });
  }

  async getScheduled(): Promise<ScheduledNotification[]> {
    return withRepositoryError('retrieve scheduled notification mappings', async () =>
      this.database.getAllAsync<ScheduledNotification>(
        `SELECT id, schedule_key AS scheduleKey, category, event_id AS eventId,
                notification_id AS notificationId, scheduled_for AS scheduledFor
         FROM scheduled_notifications`
      )
    );
  }

  async replaceScheduled(
    notifications: readonly Omit<ScheduledNotification, 'id'>[]
  ): Promise<void> {
    await withRepositoryError('save scheduled notifications', async () => {
      await this.database.withTransactionAsync(async () => {
        await this.database.runAsync('DELETE FROM scheduled_notifications');
        for (const notification of notifications) {
          await this.database.runAsync(
            `INSERT INTO scheduled_notifications
              (id, schedule_key, category, event_id, notification_id, scheduled_for, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            await generateRecordId(this.database),
            normalizeRequiredText(notification.scheduleKey, 'Reminder key'),
            notification.category,
            normalizeIdentifier(notification.eventId, 'Academic record ID'),
            normalizeRequiredText(notification.notificationId, 'Notification ID'),
            normalizeIsoDateTime(notification.scheduledFor, 'Scheduled notification time'),
            new Date().toISOString()
          );
        }
      });
    });
  }

  async recordReceived(input: {
    notificationId: string;
    category: NotificationCategory;
    eventId: string;
    title: string;
    body: string;
    destination: string;
    scheduledFor: string;
  }): Promise<NotificationHistoryItem> {
    const notificationId = normalizeRequiredText(input.notificationId, 'Notification ID');
    const values = {
      notificationId,
      category: validateCategory(input.category),
      eventId: normalizeIdentifier(input.eventId, 'Academic record ID'),
      title: normalizeRequiredText(input.title, 'Notification title'),
      body: normalizeRequiredText(input.body, 'Notification description'),
      destination: normalizeRequiredText(input.destination, 'Notification destination'),
      scheduledFor: normalizeIsoDateTime(input.scheduledFor, 'Scheduled notification time'),
    };

    return withRepositoryError('record received notification', async () => {
      const id = await generateRecordId(this.database);
      const receivedAt = new Date().toISOString();
      await this.database.runAsync(
        `INSERT INTO notification_history
          (id, notification_id, category, event_id, title, body, destination,
           scheduled_for, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(notification_id) DO NOTHING`,
        id,
        values.notificationId,
        values.category,
        values.eventId,
        values.title,
        values.body,
        values.destination,
        values.scheduledFor,
        receivedAt
      );
      const recorded = await this.database.getFirstAsync<HistoryRow>(
        `SELECT ${HISTORY_COLUMNS}
         FROM notification_history
         WHERE notification_id = ?`,
        notificationId
      );
      if (!recorded) throw new Error('SQLite did not record the received notification.');
      return recorded;
    });
  }

  async getHistory(): Promise<NotificationHistoryItem[]> {
    return withRepositoryError('retrieve notification history', async () =>
      this.database.getAllAsync<HistoryRow>(
        `SELECT ${HISTORY_COLUMNS}
         FROM notification_history
         ORDER BY received_at DESC, id DESC`
      )
    );
  }

  async markRead(id: string): Promise<boolean> {
    const historyId = normalizeIdentifier(id, 'Notification history ID');
    return withRepositoryError('mark notification as read', async () => {
      const result = await this.database.runAsync(
        `UPDATE notification_history
         SET read_at = ?
         WHERE id = ? AND read_at IS NULL`,
        new Date().toISOString(),
        historyId
      );
      return result.changes > 0;
    });
  }

  async markAllRead(): Promise<number> {
    return withRepositoryError('mark all notifications as read', async () => {
      const result = await this.database.runAsync(
        `UPDATE notification_history SET read_at = ? WHERE read_at IS NULL`,
        new Date().toISOString()
      );
      return result.changes;
    });
  }

  async deleteHistory(id: string): Promise<boolean> {
    const historyId = normalizeIdentifier(id, 'Notification history ID');
    return withRepositoryError('delete notification history item', async () => {
      const result = await this.database.runAsync(
        'DELETE FROM notification_history WHERE id = ?',
        historyId
      );
      return result.changes > 0;
    });
  }
}

function validateCategory(value: unknown): NotificationCategory {
  if (value === 'exam' || value === 'class' || value === 'deadline') return value;
  throw new ValidationError('Notification category is invalid.');
}
