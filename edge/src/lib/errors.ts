export interface ErrorDetail {
  field?: string;
  message: string;
  [key: string]: unknown;
}

export type ErrorDetails = ErrorDetail[] | Record<string, unknown>;

/** Domain failure carrying the stable `code` the web/dash clients depend on. */
export class DomainError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number = 400,
    readonly details?: ErrorDetails,
  ) {
    super(message);
    this.name = 'DomainError';
  }

  static badRequest(code: string, message: string, details?: ErrorDetails): DomainError {
    return new DomainError(code, message, 400, details);
  }

  static unauthorized(code = 'AUTH_REQUIRED', message = 'Authentication required'): DomainError {
    return new DomainError(code, message, 401);
  }

  static forbidden(code: string, message: string): DomainError {
    return new DomainError(code, message, 403);
  }

  static notFound(code: string, message: string): DomainError {
    return new DomainError(code, message, 404);
  }

  static conflict(code: string, message: string): DomainError {
    return new DomainError(code, message, 409);
  }

  static tooManyRequests(code = 'RATE_LIMITED', message = 'Too many requests'): DomainError {
    return new DomainError(code, message, 429);
  }

  static unprocessable(code: string, message: string): DomainError {
    return new DomainError(code, message, 422);
  }
}

export function defaultCode(status: number): string {
  switch (status) {
    case 400:
      return 'BAD_REQUEST';
    case 401:
      return 'AUTH_REQUIRED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 422:
      return 'UNPROCESSABLE_ENTITY';
    case 429:
      return 'RATE_LIMITED';
    default:
      return status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_FAILED';
  }
}
