// Turns every failure into the contract's error body { message, code } with the right status.
import fp from 'fastify-plugin';
import { ApiError, errorBody, MSG } from '../lib/errors.js';

interface FastifyLikeError {
  statusCode?: number;
  code?: string;
  message: string;
}

export const errorsPlugin = fp(
  async (app) => {
    app.setErrorHandler((error, request, reply) => {
      if (error instanceof ApiError) {
        // Expected refusals (wrong code, no access…): one line with the reason, so a 400 in the log can be explained.
        request.log.info({ code: error.code, status: error.status }, 'request refused');
        return reply.status(error.status).send(errorBody(error));
      }

      const { statusCode, code } = error as FastifyLikeError;

      // Fastify's own client errors: malformed JSON, body too large, wrong content type…
      if (statusCode && statusCode >= 400 && statusCode < 500) {
        request.log.info({ code, message: (error as FastifyLikeError).message }, 'client error');
        const machineCode = statusCode === 413 ? 'payload_too_large' : code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE' ? 'unsupported_media_type' : 'bad_request';
        return reply.status(statusCode).send({ message: MSG.requestFailed, code: machineCode });
      }

      // Anything else is our bug: log it in full, show the user a neutral message.
      request.log.error({ err: error }, 'unhandled error');
      return reply.status(500).send({ message: MSG.serverError, code: 'internal' });
    });

    app.setNotFoundHandler((request, reply) => {
      reply.status(404).send({ message: MSG.notFound, code: 'not_found' });
    });
  },
  { name: 'errors' },
);
