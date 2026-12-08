// Does a dispatcher have unfinished work (an open call they own, or an active / held / dialing phone call)?
// Decides when a manager's desk change (pendingDesk) takes effect (API.md → PUT /team/:id/desk).
// Calls arrive in phase 4 and phone calls in phase 6; until then nobody has open work.
import type { Db } from '../db/prisma.js';

export async function hasOpenWork(_db: Db, _userId: string): Promise<boolean> {
  return false;
}
