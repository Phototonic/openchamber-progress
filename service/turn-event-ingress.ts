import { readSessionEventRequest } from '@openchamber/sdk';
import { identifier, ProgressError } from '../shared/progress.ts';

/** Host metadata only. These fields are matching evidence, not verified identity. */
export interface TurnEventMetadata {
  eventId: string;
  kind: 'turn-finished' | 'turn-failed' | 'turn-started';
  /** Occurrence time, in Unix milliseconds, not the delivery time. */
  at: number;
  sessionId: string;
  parentId: string | null;
  directory: string;
}
export type OnTurnEvent = (event: TurnEventMetadata) => void | Promise<void>;

/** Null means a valid delivery that cannot inform progress. */
export function decodeTurnEvent(body: string): TurnEventMetadata | null {
  const request = readSessionEventRequest(body);
  if (!request || !identifier(request.requestId)) throw new ProgressError('invalid');
  const { id, type, at, session, project } = request.event;
  const { directory } = project;
  if (!identifier(id) || !identifier(session.id) || (session.parentId !== null && !identifier(session.parentId))
      || !Number.isSafeInteger(at) || at <= 0 || at > 8_640_000_000_000_000
      || (directory !== null && (!directory.trim() || directory.length > 4096 || directory.includes('\0')))) {
    throw new ProgressError('invalid');
  }
  if (directory === null || (type !== 'turn-finished' && type !== 'turn-failed' && type !== 'turn-started')) return null;
  // Deliberately do not forward delivery IDs, content, linked resources or the wire body.
  return { eventId: id, kind: type, at, sessionId: session.id, parentId: session.parentId, directory };
}
