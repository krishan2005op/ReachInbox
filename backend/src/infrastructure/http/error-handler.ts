import type { ErrorRequestHandler, RequestHandler } from 'express';
import { AppError } from '../../domain/errors/app-error.js';

export const notFoundHandler: RequestHandler = (request, _response, next) => {
  next(new AppError(`Route not found: ${request.method} ${request.path}`, 404, 'NOT_FOUND'));
};

export const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  if (error instanceof AppError) {
    response.status(error.statusCode).json({ error: { code: error.code, message: error.message } });
    return;
  }

  if (error && typeof error === 'object' && 'type' in error) {
    const requestError = error as { type?: string };
    if (requestError.type === 'entity.parse.failed') {
      response.status(400).json({ error: { code: 'MALFORMED_JSON', message: 'Request body must be valid JSON' } });
      return;
    }
    if (requestError.type === 'entity.too.large') {
      response.status(413).json({ error: { code: 'REQUEST_TOO_LARGE', message: 'Request body is too large' } });
      return;
    }
  }

  console.error('Unhandled request error', error);
  response.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' } });
};
