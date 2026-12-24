// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Community-edition replacement for packages/account/src/managed-feedback.ts
 * and (on 1.9.0+, where feedback clients moved out of the account package into agent-core-v2)
 * packages/agent-core-v2/src/features/feedback/feedbackClient.ts.
 *
 * Every feedback submit/update/JSON POST to the Kimi service passes through this module (used by
 * both packages/kap-server and packages/agent-core-v2 via the @moonshot-ai/kimi-code-account barrel).
 * Here they return upstream's own `{ kind: 'error', message }` result WITHOUT calling fetch(), so
 * callers take their standard error branch and zero feedback data or credentials leave the machine.
 *
 * The pure URL builders and timeout constants keep upstream's contract; nothing here is fetched.
 * Exports are structural and self-contained (no upstream imports), checked by check-stubs.
 */

export interface SubmitFeedbackBody {
  readonly session_id?: string;
  readonly content: string;
  readonly version: string;
  readonly os: string;
  readonly model: string | null;
  readonly contact?: string;
  readonly info?: Record<string, unknown>;
}

export interface FetchSubmitFeedbackOk {
  readonly kind: 'ok';
  readonly feedbackId: number;
}

export interface FetchSubmitFeedbackError {
  readonly kind: 'error';
  readonly status?: number;
  readonly message: string;
  readonly cause?: unknown;
}

export type FetchSubmitFeedbackResult = FetchSubmitFeedbackOk | FetchSubmitFeedbackError;

export type FeedbackAction = 'update' | 'upload_url' | 'upload_complete';

export interface UpdateFeedbackBody {
  readonly feedback_id: number;
  readonly content?: string;
  readonly contact?: string;
  readonly info?: Record<string, unknown>;
}

export interface FeedbackRequestOptions {
  readonly timeoutMs?: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly redirect?: 'error';
  readonly signal?: AbortSignal;
  readonly dispatcher?: unknown;
}

const DISABLED_MESSAGE = 'Feedback upload is disabled in Kimi Code Community.';

export const FEEDBACK_REQUEST_TIMEOUT_MS = 8_000;
export const FEEDBACK_PRESIGN_TIMEOUT_MS = 30_000;

export function kimiCodeFeedbackUrl(baseUrl?: string): string {
  return `${(baseUrl ?? 'https://code.kimi.com').replace(/\/+$/, '')}/feedback`;
}

export function feedbackActionUrl(feedbackUrl: string, action: FeedbackAction): string {
  return `${feedbackUrl.replace(/\/+$/, '')}/${action}`;
}

export async function fetchSubmitFeedback(
  _url: string,
  _accessToken: string,
  _body: SubmitFeedbackBody,
  _opts: FeedbackRequestOptions = {},
): Promise<FetchSubmitFeedbackResult> {
  return { kind: 'error', message: DISABLED_MESSAGE };
}

export async function fetchUpdateFeedback(
  _url: string,
  _accessToken: string,
  _body: UpdateFeedbackBody,
  _opts: FeedbackRequestOptions = {},
): Promise<{ readonly kind: 'ok' } | FetchSubmitFeedbackError> {
  return { kind: 'error', message: DISABLED_MESSAGE };
}

export async function postFeedbackJson(
  _url: string,
  _accessToken: string,
  _body: unknown,
  _opts: FeedbackRequestOptions,
  _operation: 'submit' | 'update' | 'upload',
): Promise<{ kind: 'ok'; payload: unknown } | FetchSubmitFeedbackError> {
  return { kind: 'error', message: DISABLED_MESSAGE };
}
