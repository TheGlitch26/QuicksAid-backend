// GET /ws?token=<session token> — the frontend's real-time feed (API.md → Real-time). The server only sends;
// messages from the client are ignored. On a dropped connection the frontend reconnects every 3 s.
//
// Who gets what:
//   calls          manager: all · dispatcher: own calls, and their desk's waiting calls (also the message that
//                  takes one out of the queue: accepted / transferred) · citizen: own calls without `notes` ·
//                  crew tablet: only its own vehicle's calls · admin: none
//   notifications, family   only the users in `userIds`
//   staff          managers, and the dispatcher the change is about
//   reasons        dispatchers and managers
//   units          everyone who works the calls (not citizens)
//   phone          phone-desk dispatchers and managers
import type { FastifyPluginAsync } from 'fastify';
import websocket from '@fastify/websocket';
import type { WebSocket } from 'ws';
import type { Role } from '../auth/roles.js';
import { seesUnitWork } from '../auth/roles.js';
import { CREW_VISIBLE } from '../domain/callStatus.js';
import { forCitizen, type CallData } from '../modules/calls/model.js';
import type { BusMessage } from './bus.js';

interface Listener {
  id: string;
  role: Role;
  desk: 'app' | 'phone' | null;
  unitId: string | null;
}

/** Close codes: the frontend just reconnects, these only help when reading logs. */
const UNAUTHORIZED = 4401;
const PING_MS = 30_000;

/** The message this listener should get, or null. `userIds` never leaves the server. */
export function deliver(listener: Listener, message: BusMessage): Record<string, unknown> | null {
  const { userIds, ...payload } = message;
  if (userIds) return userIds.includes(listener.id) ? payload : null;

  switch (message.channel) {
    case 'calls': {
      const call = message.call as CallData;
      if (listener.role === 'manager') return payload;
      if (listener.role === 'dispatcher') {
        const own = call.dispatcherId === listener.id;
        const sameDesk = call.source === listener.desk;
        const last = call.events.at(-1)?.type;
        const leftQueue = last === 'accepted' || last === 'transfer';
        return own || (sameDesk && (call.status === 'pending' || leftQueue)) ? payload : null;
      }
      if (listener.role === 'user') return call.userId === listener.id ? { ...payload, call: forCitizen(call) } : null;
      if (listener.role === 'crew') return listener.unitId && call.ambulanceId === listener.unitId && CREW_VISIBLE.includes(call.status) ? payload : null;
      return null;
    }
    case 'staff': {
      const member = message.member as { id?: string } | undefined;
      return listener.role === 'manager' || member?.id === listener.id ? payload : null;
    }
    case 'reasons':
      return listener.role === 'dispatcher' || listener.role === 'manager' ? payload : null;
    case 'units':
      return seesUnitWork(listener.role) ? payload : null;
    case 'phone':
      return listener.role === 'manager' || (listener.role === 'dispatcher' && listener.desk === 'phone') ? payload : null;
    default:
      return null;
  }
}

export const wsRoutes: FastifyPluginAsync = async (app) => {
  const { db, events, tokens, sessions } = app.ctx;
  await app.register(websocket);

  app.get('/ws', { websocket: true }, (socket: WebSocket, request) => {
    const token = new URL(request.url, 'http://localhost').searchParams.get('token') ?? '';
    let listener: Listener | null = null;
    let unsubscribe: (() => void) | null = null;
    let closed = false;

    const ping = setInterval(() => {
      if (socket.readyState === socket.OPEN) socket.ping();
    }, PING_MS);
    ping.unref();

    const cleanup = () => {
      closed = true;
      clearInterval(ping);
      unsubscribe?.();
      unsubscribe = null;
    };
    socket.on('close', cleanup);
    socket.on('error', cleanup);
    socket.on('message', () => {}); // the client sends nothing the server needs

    const loadListener = async (userId: string): Promise<Listener | null> => {
      const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, role: true, desk: true, unitId: true } });
      return user ? { id: user.id, role: user.role, desk: user.desk, unitId: user.unitId } : null;
    };

    void (async () => {
      const claims = token ? await tokens.verify(token) : null;
      const auth = claims ? await sessions.resolve(claims) : null;
      // An invited dispatcher may only change the password first (same gate as guard()).
      listener = auth && !auth.mustChangePassword ? await loadListener(auth.userId) : null;
      if (closed) return;
      if (!listener) {
        socket.close(UNAUTHORIZED, 'unauthorized');
        return;
      }
      const me = listener;
      unsubscribe = events.subscribe((message) => {
        if (socket.readyState !== socket.OPEN) return;
        // A desk change takes effect on this connection at once (the dispatcher's tab switches).
        if (message.channel === 'staff' && (message.member as { id?: string } | undefined)?.id === me.id) {
          const desk = (message.member as { desk?: 'app' | 'phone' | null }).desk;
          if (desk !== undefined) me.desk = desk;
        }
        const out = deliver(me, message);
        if (out) socket.send(JSON.stringify(out));
      });
    })().catch((error: unknown) => {
      request.log.error({ err: error }, 'websocket setup failed');
      if (!closed) socket.close(1011, 'server error');
    });
  });
};
