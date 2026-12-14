const errorNames = ['AssertionError', 'ClientError', 'Error', 'TypeError', 'SyntaxError', 'TimeoutError', 'AbortError'] as const;
const serverErrors = ['InvalidRequestError', 'UnauthorizedError', 'LocationNotFoundError', 'SessionNotFoundError', 'SessionBusyError', 'ConflictError', 'ServiceUnavailableError'] as const;
const clientReasons = ['Transport', 'UnexpectedStatus', 'UnsupportedContentType', 'MalformedResponse', 'SseEventTooLarge'] as const;

function allowed<const T extends string>(values: readonly T[], value: unknown) {
  return values.find(candidate => candidate === value);
}

export type NativeRequestStep = 'prompt-sent' | 'waiting-for-terminal' | 'snapshot-read';

export class PollTimeoutError extends Error {}

export function classifyNativeFailure(error: unknown, step?: NativeRequestStep, waitTimedOut = false) {
  if (error instanceof PollTimeoutError) return { name: 'PollTimeoutError', category: 'poll-timeout' };
  const rawName = error instanceof Error ? error.name : undefined;
  const serverError = allowed(serverErrors, rawName);
  const name = serverError ?? allowed(errorNames, rawName) ?? 'unknown';
  const reason = allowed(clientReasons, name === 'ClientError' && error instanceof Error && 'reason' in error ? error.reason : undefined);
  const category = name === 'AssertionError' ? 'assertion'
    : step === 'waiting-for-terminal' && waitTimedOut ? 'wait-timeout'
    : reason === 'Transport' ? 'transport-error'
    : step === 'prompt-sent' && (serverError || reason === 'UnexpectedStatus') ? 'prompt-rejected'
    : serverError ? 'server-rejected'
    : reason === 'UnexpectedStatus' ? 'unexpected-status'
    : 'unknown';
  return { name, category, ...(reason && { reason }) };
}

export type NativeRequestCheckpoint = {
  request: number;
  requestInStage: number;
  step: NativeRequestStep;
  stepCompleted: boolean;
  sentAt: number;
  elapsedMs: Partial<Record<NativeRequestStep, number>>;
  waitTimedOut?: boolean;
};

export function nativeFailureCheckpoint(current: NativeRequestCheckpoint, replyAt?: number) {
  const { request, requestInStage, step, stepCompleted, elapsedMs, sentAt } = current;
  return {
    request, requestInStage, step, stepCompleted,
    elapsedMs: {
      ...elapsedMs,
      ...(typeof replyAt === 'number' && Number.isFinite(replyAt) && replyAt >= sentAt ? { 'reply-received': replyAt - sentAt } : {}),
    },
  };
}
