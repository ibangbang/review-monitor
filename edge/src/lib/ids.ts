import { ulid } from 'ulid';

/** External identifier: 26-char ULID, non-enumerable and time-sortable. */
export function newPublicId(): string {
  return ulid();
}

export function requestIdFrom(incoming: string | undefined): string {
  return incoming && incoming.length <= 64 ? incoming : `req_${ulid()}`;
}
