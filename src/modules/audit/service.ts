// Audit log (AuditEntry): who did what to whom. Rows are only ever inserted.
import type { Prisma } from '../../generated/prisma/client.js';
import type { Db } from '../../db/prisma.js';
import { newId } from '../../lib/ids.js';

type Tx = Pick<Db, 'auditEntry'>;

export interface AuditInput {
  actor: { id: string; name: string } | null; // null → "Sistem"
  action: string;
  target: string;
  params?: Record<string, unknown>;
}

export async function recordAudit(db: Tx, { actor, action, target, params }: AuditInput) {
  await db.auditEntry.create({
    data: {
      id: newId('au'),
      actorId: actor?.id ?? null,
      actorName: actor?.name ?? 'Sistem',
      action,
      target,
      ...(params ? { params: params as Prisma.InputJsonValue } : {}),
    },
  });
}

/** CONTRACT.md → AuditEntry[], newest first. */
export async function listAudit(db: Db, limit = 500) {
  const rows = await db.auditEntry.findMany({ orderBy: { at: 'desc' }, take: limit });
  return rows.map((row) => ({
    id: row.id,
    at: row.at.toISOString(),
    actor: row.actorName,
    action: row.action,
    target: row.target,
    params: (row.params as Record<string, unknown> | null) ?? null,
  }));
}
