// What goes into the request log. Secrets must never be written there: the WebSocket connects with
// /ws?token=<session token>, and a logged token would let anyone who reads the log sign in as that person.
import type { FastifyRequest } from 'fastify';

const SECRET_PARAMS = /([?&](?:token|code|password)=)[^&#]*/gi;

/** "/ws?token=eyJ…&x=1" → "/ws?token=[redacted]&x=1" */
export const safeUrl = (url: string) => url.replace(SECRET_PARAMS, '$1[redacted]');

/** Replaces Fastify's default request serializer (same fields, URL without secrets). */
export function serializeRequest(request: FastifyRequest) {
  return {
    method: request.method,
    url: safeUrl(request.url),
    host: request.host,
    remoteAddress: request.ip,
    remotePort: request.socket?.remotePort,
  };
}
