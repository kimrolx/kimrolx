import { randomHex } from "./format";
import { EVENT_TYPES, type EventType, type ScenarioId, type Toggles, type WebhookEvent } from "./types";

export const HOME_ACCOUNT = "acct_01J9X";

export const DEFAULT_TOGGLES: Toggles = {
  validHmac: true,
  enforceIdempotency: true,
  rateLimit: false,
  timeout: false,
};

export interface Scenario {
  id: ScenarioId;
  label: string;
  toggles: Toggles;
  /** "repeat" sends one event `count` times; "burst" sends distinct events. */
  pattern: { kind: "repeat" | "burst"; count: number };
  payload: (id: string) => object;
}

export const newEventId = () => `evt_${randomHex(8)}`;

const buildPayload = (id: string, type: EventType, data: object) => ({
  id,
  type,
  created_at: new Date().toISOString(),
  data: { account_id: HOME_ACCOUNT, ...data },
});

const paymentPayload = (id: string, amountCents: number) =>
  buildPayload(id, "payment.succeeded", {
    invoice_id: "in_4Kd81",
    amount_cents: amountCents,
    currency: "usd",
    plan: "pro",
  });

export const SCENARIOS: readonly Scenario[] = [
  {
    id: "ledger",
    label: "Normal Ledger Sync",
    toggles: DEFAULT_TOGGLES,
    pattern: { kind: "repeat", count: 1 },
    payload: (id) => paymentPayload(id, 25_000),
  },
  {
    id: "duplicate",
    label: "Duplicate Retry Storm",
    toggles: DEFAULT_TOGGLES,
    pattern: { kind: "repeat", count: 3 },
    payload: (id) => paymentPayload(id, 25_000),
  },
  {
    id: "ratelimit",
    label: "Traffic Spike 429 Backoff",
    toggles: { ...DEFAULT_TOGGLES, rateLimit: true },
    pattern: { kind: "burst", count: 5 },
    payload: (id) =>
      buildPayload(id, "subscription.updated", {
        subscription_id: "sub_7Qm20",
        plan: "pro",
        seats: 12,
        version: Math.floor(Date.now() / 1000),
      }),
  },
  {
    id: "hmac",
    label: "Invalid HMAC Signature",
    toggles: { ...DEFAULT_TOGGLES, validHmac: false },
    pattern: { kind: "repeat", count: 1 },
    payload: (id) => paymentPayload(id, 2_500_000),
  },
  {
    id: "outbox",
    label: "Multi-Service Outbox Recovery",
    toggles: { ...DEFAULT_TOGGLES, timeout: true },
    pattern: { kind: "repeat", count: 1 },
    payload: (id) =>
      buildPayload(id, "workspace.provisioned", {
        workspace_id: "ws_acme_prod",
        region: "ap-southeast-1",
        sync_targets: ["billing", "analytics"],
      }),
  },
];

export const getScenario = (id: ScenarioId): Scenario =>
  SCENARIOS.find((scenario) => scenario.id === id) ?? SCENARIOS[0];

export const toJson = (value: unknown) => JSON.stringify(value, null, 2);

type ParseResult = { ok: true; event: WebhookEvent } | { ok: false; error: string };

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Validates the editor text at the boundary, so the engine only sees typed events. */
export function parseEvent(raw: string): ParseResult {
  const fail = (error: string): ParseResult => ({ ok: false, error });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Invalid JSON");
  }
  if (!isRecord(body)) return fail("The payload must be a JSON object.");
  if (typeof body.id !== "string" || !body.id) return fail('Add a string "id". It is the idempotency key.');
  const type = EVENT_TYPES.find((candidate) => candidate === body.type);
  if (!type) return fail(`"type" must be one of: ${EVENT_TYPES.join(", ")}.`);
  if (!isRecord(body.data)) return fail('Add a "data" object.');
  const { data } = body;
  if (typeof data.account_id !== "string" || !data.account_id) return fail('Add a string "data.account_id".');

  const amount = data.amount_cents;
  const validAmount = typeof amount === "number" && Number.isSafeInteger(amount) && amount > 0;
  if (type === "payment.succeeded" && !validAmount) {
    return fail('"data.amount_cents" must be a positive whole number.');
  }
  return {
    ok: true,
    event: {
      id: body.id,
      type,
      accountId: data.account_id,
      amountCents: type === "payment.succeeded" && validAmount ? amount : 0,
      plan: typeof data.plan === "string" ? data.plan : null,
      seats: typeof data.seats === "number" ? data.seats : null,
      version: typeof data.version === "number" ? data.version : null,
      workspaceId: typeof data.workspace_id === "string" ? data.workspace_id : null,
    },
  };
}

export function expandDeliveries(event: WebhookEvent, pattern: Scenario["pattern"]): WebhookEvent[] {
  return Array.from({ length: pattern.count }, (_, i) =>
    pattern.kind !== "burst" || i === 0
      ? event
      : {
          ...event,
          id: `${event.id}_${i + 1}`,
          seats: event.seats === null ? null : event.seats + i,
          version: event.version === null ? null : event.version + i,
        },
  );
}
