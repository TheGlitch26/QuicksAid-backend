// /auth/* — CONTRACT.md → Endpoint-lər → Sessiya.
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { caller, guard } from '../../auth/plugin.js';
import type { SessionMeta } from '../../auth/sessions.js';
import { ApiError } from '../../lib/errors.js';
import { T } from '../../lib/texts.js';
import { parse } from '../../lib/validate.js';
import { createAuthService } from './service.js';

const text = (max = 200) => z.string().max(max);

const LoginRequest = z.object({
  identifier: text(60),
  password: text(200),
  role: z.enum(['user', 'dispatcher', 'admin', 'crew']),
  desk: z.string().max(20).nullish(), // checked by the service: missing / unknown → 400 with the desk message
  code: z.union([z.string(), z.number()]).nullish().transform((value) => (value == null ? value : String(value))),
});
const IdentityVerifyRequest = z.object({ method: z.enum(['sima', 'id']), fin: text(20), serial: text(20).nullish() });
const RegisterRequest = z.object({ identityToken: text(60), phone: text(30), password: text(200) });
const OtpRequest = z.object({ phone: text(30) });
const OtpVerifyRequest = z.object({ phone: text(30), code: z.union([z.string(), z.number()]).transform(String) });
const PasswordResetRequest = z.object({ phone: text(30), code: z.union([z.string(), z.number()]).transform(String), password: text(200) });
const PasswordChangeRequest = z.object({ current: text(200), next: text(200) });

const meta = (request: FastifyRequest): SessionMeta => ({ userAgent: request.headers['user-agent'], ip: request.ip });

// SİMA is an advanced feature (PLAN.md → Later). Until then the frontend gets a clear message.
const simaUnavailable = async () => {
  throw new ApiError(503, T.simaUnavailable, 'sima_unavailable');
};

export const authRoutes: FastifyPluginAsync = async (app) => {
  const auth = createAuthService(app.ctx);

  app.post('/auth/login', async (request) => auth.login(parse(LoginRequest, request.body), meta(request)));

  app.post('/auth/identity/verify', async (request) => auth.verifyIdentity(parse(IdentityVerifyRequest, request.body), request.ip));
  app.post('/auth/otp/request', async (request) => auth.requestOtp(parse(OtpRequest, request.body).phone));
  app.post('/auth/otp/verify', async (request) => {
    const { phone, code } = parse(OtpVerifyRequest, request.body);
    return auth.verifyOtp(phone, code);
  });
  app.post('/auth/register', async (request) => auth.register(parse(RegisterRequest, request.body), meta(request)));
  app.post('/auth/password/reset', async (request) => auth.resetPassword(parse(PasswordResetRequest, request.body)));

  app.post('/auth/sima/start', simaUnavailable);
  app.get('/auth/sima/:requestId', simaUnavailable);

  // Both work while mustChangePassword is set: the change-password screen has a "log out" button too.
  const signedIn = { preHandler: guard('any', { allowPasswordChange: true }) };

  app.post('/auth/password/change', signedIn, async (request) => {
    const me = caller(request);
    return auth.changePassword(me.userId, me.sessionId, parse(PasswordChangeRequest, request.body));
  });

  app.post('/auth/logout', signedIn, async (request) => {
    const me = caller(request);
    return auth.logout(me.userId, me.sessionId);
  });
};
