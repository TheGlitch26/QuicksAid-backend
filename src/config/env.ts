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

  // Dev-only helpers (simulators, /dev routes). Always off in production.
  DEV_TOOLS: bool.default(false),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === 'production' && env.DEV_TOOLS) {
    throw new Error('DEV_TOOLS must be false in production');
  }
  return env;
}
