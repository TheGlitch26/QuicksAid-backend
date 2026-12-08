// SMS sending. Until a real provider is chosen (PLAN.md → Later), codes are written to the server log.
import type { FastifyBaseLogger } from 'fastify';

export interface SmsSender {
  send(phone: string, text: string): Promise<void>;
}

export function consoleSms(log: FastifyBaseLogger): SmsSender {
  return {
    async send(phone, text) {
      log.warn({ sms: { to: phone, text } }, `SMS → ${phone}: ${text}`);
    },
  };
}
