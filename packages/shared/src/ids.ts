import { monotonicFactory } from 'ulid';

const next = monotonicFactory();

/** New ULID: 26 chars, sortable by creation time, monotonic within the same millisecond (ADR-003). */
export function newId(now: number = Date.now()): string {
  return next(now);
}
