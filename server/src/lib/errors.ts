/**
 * Application errors map to stable HTTP responses:
 * { error: { code, message, fields?, details? } }
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields?: Record<string, string>,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, fields?: Record<string, string>, details?: unknown) =>
  new AppError(400, 'invalid', message, fields, details);
export const unauthorized = (message = 'Sign in to continue') => new AppError(401, 'unauthenticated', message);
export const forbidden = (message = 'You do not have permission to do this') => new AppError(403, 'forbidden', message);
/** Out-of-scope records answer 404, so their existence is not revealed. */
export const notFound = (message = 'Not found') => new AppError(404, 'not_found', message);
export const conflict = (message = 'This record changed since you opened it. Reload and try again.', details?: unknown) =>
  new AppError(409, 'conflict', message, undefined, details);
/** A workflow rule blocks the action; `details` lists the unmet requirements. */
export const blocked = (message: string, details?: unknown) => new AppError(422, 'blocked', message, undefined, details);
