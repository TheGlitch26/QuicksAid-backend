// Which crew is busy with which call (Ambulance.activeCall). API.md: computed from every dispatcher's calls;
// a crew counts as busy while its call is in a "crew busy" status (on the way … transporting).
import type { Db } from '../db/prisma.js';
import { CREW_BUSY } from './callStatus.js';

export interface ActiveCall {
  id: string;
  protocol: string;
  status: string;
}

export async function activeCallsByUnit(db: Pick<Db, 'call'>): Promise<Map<string, ActiveCall>> {
  const rows = await db.call.findMany({
    where: { status: { in: [...CREW_BUSY] }, ambulanceId: { not: null } },
    select: { id: true, protocol: true, status: true, ambulanceId: true },
    orderBy: { createdAt: 'asc' }, // the newest call wins if a crew was put on two
  });
  return new Map(rows.map((row) => [row.ambulanceId!, { id: row.id, protocol: row.protocol, status: row.status }]));
}
