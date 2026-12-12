// All configuration comes from environment variables, validated once at startup.
// A missing or invalid value stops the server with a clear message instead of failing later.
import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().positive().default(8080),
  // Same prefix the frontend expects: VITE_API_URL = http://host:8080/api/v1
  API_PREFIX: z.string().default('/api/v1'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  // Comma-separated list of frontend origins allowed by CORS. "*" allows any (development only).
  CORS_ORIGINS: z.string().default('http://localhost:3000'),

  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_ISSUER: z.string().default('rtttym'),
  // Token lifetime. Citizens stay signed in on their phone; staff sessions last one shift.
  CITIZEN_TOKEN_TTL: z.string().default('30d'),
  STAFF_TOKEN_TTL: z.string().default('12h'),

  // How often crews on the road are moved and their ETA counted down (realtime/tracker.ts). 0 turns it off.
  // Off by default in tests, which call tracker.tick() with their own clock.
  TRACK_INTERVAL_MS: z.coerce.number().int().min(0).optional(),

  // Dev-only helpers (simulators, /dev routes). Always off in production.
  DEV_TOOLS: bool.default(false),
  // Dev only: every SMS code is this value (e.g. 123456) so demos need no log reading. Needs DEV_TOOLS=true.
  DEV_OTP_CODE: z
    .string()
    .regex(/^\d{6}$/, 'DEV_OTP_CODE must be 6 digits')
    .optional()
    .or(z.literal('').transform(() => undefined)),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  const env = { ...parsed.data, TRACK_INTERVAL_MS: parsed.data.TRACK_INTERVAL_MS ?? (parsed.data.NODE_ENV === 'test' ? 0 : 15_000) };
  if (env.NODE_ENV === 'production' && env.DEV_TOOLS) {
    throw new Error('DEV_TOOLS must be false in production');
  }
  if (env.DEV_OTP_CODE && !env.DEV_TOOLS) {
    throw new Error('DEV_OTP_CODE works only with DEV_TOOLS=true');
  }
  return env;
}
