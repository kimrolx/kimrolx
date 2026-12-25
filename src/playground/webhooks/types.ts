export const EVENT_TYPES = ["payment.succeeded", "subscription.updated", "workspace.provisioned"] as const;
export type EventType = (typeof EVENT_TYPES)[number];
export type ScenarioId = "ledger" | "duplicate" | "ratelimit" | "hmac" | "outbox";
export type NodeId = "hmac" | "idempotency" | "queue" | "downstream";
export type Target = "billing" | "analytics";
export type SyncStatus = "synced" | "failing";

export type NodeStatus =
  | "pending"
  | "processing"
  | "success"
  | "deduplicated"
  | "retrying"
  | "failed"
  | "bypassed";

export type DeliveryStatus = "PROCESSING" | "PROCESSED" | "SKIPPED_DUPLICATE" | "RETRYING" | "DLQ";
export type LogLevel = "info" | "ok" | "warn" | "error" | "dedupe";

export interface Toggles {
  validHmac: boolean;
  enforceIdempotency: boolean;
  rateLimit: boolean;
  timeout: boolean;
}

export interface WebhookEvent {
  id: string;
  type: EventType;
  accountId: string;
  amountCents: number;
  plan: string | null;
  seats: number | null;
  version: number | null;
  workspaceId: string | null;
}

export interface Account {
  id: string;
  balanceCents: number;
  plan: string;
  seats: number;
  workspaceId: string | null;
}

export interface LedgerRow {
  key: string;
  accountId: string;
  webhookId: string;
  label: string;
  amountCents: number;
  duplicate: boolean;
}

export interface DeliveryRow {
  key: string;
  webhookId: string;
  status: DeliveryStatus;
  attempts: number;
}

export interface LogLine {
  key: number;
  time: string;
  level: LogLevel;
  text: string;
}

export interface NodeCell {
  status: NodeStatus;
  detail: string;
}

export interface PipelineNode {
  /** One entry per delivery in the current run. */
  cells: NodeCell[];
  latencyMs: number | null;
}

export interface RunReport {
  scenario: ScenarioId;
  eventType: EventType;
  amountCents: number;
  toggles: Toggles;
  deliveries: number;
  processed: number;
  rejected: number;
  duplicatesSkipped: number;
  duplicatesApplied: number;
  retries: number;
  rateLimited: number;
  timeouts: number;
  /** Distinct events, not deliveries. */
  deadLettered: number;
}
