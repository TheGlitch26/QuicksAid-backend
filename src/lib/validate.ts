// Request validation with Zod. Routes call parse() on body / query / params;
// invalid input becomes a 400 { message, code: "validation", params: { fields } } like every other error.
//
// Zod's built-in messages are English and technical, so they are never shown to the user.
// To show a specific (Azerbaijani) message, wrap it with msg():
//   z.string().trim().min(1, msg('Ad boş ola bilməz.'))
import type { z } from 'zod';
import { ApiError, MSG } from './errors.js';

const USER_MESSAGES = new Set<string>();

/** Marks a validation message as safe to show to the user. */
export function msg(message: string): string {
  USER_MESSAGES.add(message);
  return message;
}

export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const issues = result.error.issues;
  const own = issues.find((issue) => USER_MESSAGES.has(issue.message));
  throw new ApiError(400, own?.message ?? MSG.requestFailed, 'validation', {
    fields: issues.map((issue) => issue.path.join('.')).filter(Boolean),
  });
}
