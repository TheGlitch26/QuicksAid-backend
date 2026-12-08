// Every error the API returns has the shape { message, code } (frontend: src/core/services/api/client.js).
// `message` is shown to the user as-is in a toast, so it is written in Azerbaijani; the frontend
// translates it when the same text exists in its dictionary (i18n/en.js, ru.js).
import { T as MSG } from './texts.js';

export type ErrorCode =
  | 'bad_request'
  | 'validation'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'password_change_required'
  | 'rate_limited'
  | 'internal'
  | (string & {});

export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly params: Record<string, unknown> | undefined;

  constructor(status: number, message: string, code: ErrorCode, params?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.params = params;
  }
}

// All texts live in texts.ts. MSG stays as the short name used by the generic handlers.
export { T as MSG } from './texts.js';

// Short constructors so services read like the contract: `throw conflict('…')`.
export const badRequest = (message: string = MSG.requestFailed, code: ErrorCode = 'bad_request') => new ApiError(400, message, code);
export const unauthorized = (message: string = MSG.sessionExpired, code: ErrorCode = 'unauthorized') => new ApiError(401, message, code);
export const forbidden = (message: string = MSG.forbidden, code: ErrorCode = 'forbidden') => new ApiError(403, message, code);
export const notFound = (message: string = MSG.notFound, code: ErrorCode = 'not_found') => new ApiError(404, message, code);
export const conflict = (message: string, code: ErrorCode = 'conflict') => new ApiError(409, message, code);
export const tooMany = (message: string = MSG.tooManyAttempts) => new ApiError(429, message, 'rate_limited');

export interface ErrorBody {
  message: string;
  code: ErrorCode;
  params?: Record<string, unknown>;
}

export const errorBody = (error: ApiError): ErrorBody =>
  error.params ? { message: error.message, code: error.code, params: error.params } : { message: error.message, code: error.code };
