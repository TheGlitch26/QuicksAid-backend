// Which crew is busy with which call (Ambulance.activeCall). API.md: computed from every dispatcher's calls,
// a crew counts as busy while its call is in a "crew busy" status. Calls arrive in phase 4; until then all crews are free.
import type { Db } from '../db/prisma.js';

export interface ActiveCall {
  id: string;
  protocol: string;
  status: string;
}

export async function activeCallsByUnit(_db: Db): Promise<Map<string, ActiveCall>> {
  return new Map();
}
