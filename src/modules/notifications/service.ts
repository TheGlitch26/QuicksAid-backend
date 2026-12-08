// Notifications (API.md → "Bildirişlər"). Every module creates them through notify(): one row for the user's
// list and one `notification.created` message on the bus for their open sessions.
import type { Db } from '../../db/prisma.js';
import type { Notification, NotificationType, Prisma } from '../../generated/prisma/client.js';
import { newId } from '../../lib/ids.js';
import type { EventBus } from '../../realtime/bus.js';

export interface NewNotification {
  userId: string;
  type: NotificationType;
  /** Azerbaijani templates (lib/texts.ts → NOTE); the frontend translates them and fills {params}. */
  title: string;
  body: string;
  params?: Record<string, string | number>;
}

export function toNotification(row: Notification) {
  return {
    id: row.id,
    userId: row.userId,
    type: row.type,
    title: row.title,
    body: row.body,
    params: row.params,
    at: row.at.toISOString(),
    read: row.read,
  };
}

/** Call after the change it reports has been committed (the message goes out at once). */
export async function notify(db: Pick<Db, 'notification'>, events: EventBus, input: NewNotification) {
  const row = await db.notification.create({
    data: { id: newId('n'), userId: input.userId, type: input.type, title: input.title, body: input.body, params: (input.params ?? {}) as Prisma.InputJsonValue },
  });
  const notification = toNotification(row);
  events.publish({ channel: 'notifications', type: 'notification.created', notification, userIds: [input.userId] });
  return notification;
}

/** Newest first. The list is capped: older ones are still kept. */
export async function listNotifications(db: Db, userId: string, limit = 200) {
  const rows = await db.notification.findMany({ where: { userId }, orderBy: { at: 'desc' }, take: limit });
  return rows.map(toNotification);
}

export async function markAllRead(db: Db, userId: string) {
  await db.notification.updateMany({ where: { userId, read: false }, data: { read: true } });
  return { ok: true as const };
}
