// Does a dispatcher have unfinished work (an open call they own, or an active / held / dialing phone call)?
// Decides when a manager's desk change (pendingDesk) takes effect (API.md → PUT /team/:id/desk).
// Phone calls arrive in phase 6; until then only open calls count.
import type { Db } from '../db/prisma.js';
import type { EventBus } from '../realtime/bus.js';
import { toStaff } from './users.js';

export async function hasOpenWork(db: Pick<Db, 'call'>, userId: string): Promise<boolean> {
  const open = await db.call.findFirst({ where: { dispatcherId: userId, status: { not: 'closed' } }, select: { id: true } });
  return open !== null;
}

/** When the dispatcher's work is done, the desk the manager chose takes effect (mockApi.js → applyPendingDesk). */
export async function applyPendingDesk(db: Db, events: EventBus, userId: string | null): Promise<void> {
  if (!userId) return;
  const user = await db.user.findUnique({ where: { id: userId }, select: { pendingDesk: true } });
  if (!user?.pendingDesk || (await hasOpenWork(db, userId))) return;
  const updated = await db.user.update({
    where: { id: userId },
    data: { desk: user.pendingDesk, pendingDesk: null },
    include: { manager: { select: { name: true } } },
  });
  events.publish({ channel: 'staff', type: 'staff.updated', member: toStaff(updated) });
}
