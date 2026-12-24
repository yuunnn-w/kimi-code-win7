// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/**
 * Community-edition replacement for packages/account/src/managed-feedback-upload.ts
 * and (on 1.9.0+)
 * packages/agent-core-v2/src/features/feedback/feedbackUploadClient.ts.
 *
 * Presigned upload-URL creation and upload completion are the attachment/session upload half of
 * feedback. Both return upstream's `{ kind: 'error', message }` result immediately and never call
 * fetch() or request presigned object-storage URLs.
 *
 * Exports mirror the upstream module (checked by tools/edition/check-stubs.mjs).
 */

export interface CreateFeedbackUploadUrlBody {
  readonly file_hash: string;
  readonly file_name: string;
  readonly file_size: number;
  readonly feedback_id: number;
}

export interface FeedbackUploadPart {
  readonly part_number: number;
  readonly url: string;
  readonly method: string;
  readonly size: number;
}

export interface CreateFeedbackUploadUrlResponse {
  readonly upload_id: number;
  readonly parts: readonly FeedbackUploadPart[];
}

export interface CompleteFeedbackUploadPart {
  readonly part_number: number;
  readonly etag: string;
}

export interface CompleteFeedbackUploadBody {
  readonly upload_id: number;
  readonly parts: readonly CompleteFeedbackUploadPart[];
}

export interface FetchFeedbackUploadError {
  readonly kind: 'error';
  readonly status?: number;
  readonly message: string;
  readonly cause?: unknown;
}

export interface FetchCompleteFeedbackUploadOk {
  readonly kind: 'ok';
}

export type FetchCreateFeedbackUploadUrlResult =
  | ({ readonly kind: 'ok' } & CreateFeedbackUploadUrlResponse)
  | FetchFeedbackUploadError;

export type FetchCompleteFeedbackUploadResult =
  | FetchCompleteFeedbackUploadOk
  | FetchFeedbackUploadError;

export interface FeedbackUploadRequestOptions {
  readonly timeoutMs?: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly redirect?: 'error';
  readonly signal?: AbortSignal;
  readonly dispatcher?: unknown;
  readonly baseUrl?: string;
  readonly feedbackUrl?: string;
}

const DISABLED_MESSAGE = 'Feedback upload is disabled in Kimi Code Community.';

export const FEEDBACK_COMPLETE_TIMEOUT_MS = 60_000;

export function kimiCodeFeedbackUploadUrl(baseUrl?: string): string {
  return `${(baseUrl ?? 'https://code.kimi.com').replace(/\/+$/, '')}/feedback/upload_url`;
}

export function kimiCodeFeedbackUploadCompleteUrl(baseUrl?: string): string {
  return `${(baseUrl ?? 'https://code.kimi.com').replace(/\/+$/, '')}/feedback/upload_complete`;
}

export async function fetchCreateFeedbackUploadUrl(
  _accessToken: string,
  _body: CreateFeedbackUploadUrlBody,
  _opts: FeedbackUploadRequestOptions = {},
): Promise<FetchCreateFeedbackUploadUrlResult> {
  return { kind: 'error', message: DISABLED_MESSAGE };
}

export async function fetchCompleteFeedbackUpload(
  _accessToken: string,
  _body: CompleteFeedbackUploadBody,
  _opts: FeedbackUploadRequestOptions = {},
): Promise<FetchCompleteFeedbackUploadResult> {
  return { kind: 'error', message: DISABLED_MESSAGE };
}
