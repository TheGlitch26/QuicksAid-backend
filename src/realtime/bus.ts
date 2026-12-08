// In-process event bus. Services publish what changed; the WebSocket layer (phase 5) delivers it to the
// right clients. Message shapes are the contract's (API.md → Real-time): { channel, type, ...payload }.
import { EventEmitter } from 'node:events';

export type Channel = 'calls' | 'notifications' | 'family' | 'phone' | 'staff' | 'reasons' | 'units';

export interface BusMessage {
  channel: Channel;
  type: string;
  /**
   * Personal messages (notifications, family links): only these users receive it. The WebSocket layer
   * removes this field before sending. Without it, the channel's own rules decide (API.md → Real-time).
   */
  userIds?: string[];
  [key: string]: unknown;
}

export interface EventBus {
  publish(message: BusMessage): void;
  subscribe(listener: (message: BusMessage) => void): () => void;
}

export function createEventBus(): EventBus {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(0);
  return {
    publish(message) {
      emitter.emit('message', message);
    },
    subscribe(listener) {
      emitter.on('message', listener);
      return () => emitter.off('message', listener);
    },
  };
}
