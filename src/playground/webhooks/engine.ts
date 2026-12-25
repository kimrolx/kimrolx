import { formatMoney, plural, randomHex } from "./format";
import { hmacSha256Hex, SIGNING_SECRET } from "./hmac";
import type { Action } from "./reducer";
import { expandDeliveries, type Scenario } from "./scenarios";
import type {
  DeliveryStatus,
  LogLevel,
  NodeId,
  NodeStatus,
  RunReport,
  Target,
  Toggles,
  WebhookEvent,
} from "./types";

export const MAX_ATTEMPTS = 4;
const BACKOFF_BASE_MS = 400;
const BACKOFF_CAP_MS = 2_000;

/** What the simulated Postgres remembers between runs. */
export interface SimDatabase {
  keys: Map<string, "CLAIMED" | "PROCESSED" | "DLQ">;
  seatVersions: Map<string, number>;
  /** Targets that accepted an event which has not committed yet, so a replay can skip them. */
  delivered: Map<string, Set<Target>>;
}

export const createDatabase = (): SimDatabase => ({
  keys: new Map(),
  seatVersions: new Map(),
  delivered: new Map(),
});

interface SimulationInput {
  scenario: Scenario;
  event: WebhookEvent;
  rawBody: string;
  signature: string;
  toggles: Toggles;
  db: SimDatabase;
  signal: AbortSignal;
  emit: (action: Action) => void;
}

const between = (min: number, max: number) => Math.round(min + Math.random() * (max - min));

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** Exponential growth with equal jitter: half fixed, half random. */
function backoffWithJitter(attempt: number): number {
  const ceiling = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** (attempt - 1));
  return between(ceiling / 2, ceiling);
}

/** How many times the downstream refuses this delivery before accepting it. */
function plannedFailures(toggles: Toggles, kind: Scenario["pattern"]["kind"], index: number): number {
  if (toggles.rateLimit && toggles.timeout) return Infinity;
  // The limiter admits two events per window, so a burst drains in pairs.
  if (toggles.rateLimit) return kind === "burst" ? Math.floor(index / 2) : 1;
  return toggles.timeout ? 1 : 0;
}

export async function runSimulation(input: SimulationInput): Promise<RunReport> {
  const { scenario, event, rawBody, signature, toggles, db, signal, emit } = input;
  const deliveries = expandDeliveries(event, scenario.pattern);
  const runKey = randomHex(6);
  const report: RunReport = {
    scenario: scenario.id,
    eventType: event.type,
    amountCents: event.amountCents,
    toggles,
    deliveries: deliveries.length,
    processed: 0,
    rejected: 0,
    duplicatesSkipped: 0,
    duplicatesApplied: 0,
    retries: 0,
    rateLimited: 0,
    timeouts: 0,
    deadLettered: 0,
  };
  const deadLetteredIds = new Set<string>();
  const log = (level: LogLevel, text: string) => emit({ type: "log", level, text });

  async function deliver(current: WebhookEvent, index: number): Promise<void> {
    const { id } = current;
    const rowKey = `${runKey}-${index}`;
    const setNode = (node: NodeId, status: NodeStatus, detail: string, latencyMs?: number) =>
      emit({ type: "node", node, index, status, detail, latencyMs });
    const setRow = (status: DeliveryStatus, attempts: number) =>
      emit({ type: "delivery", row: { key: rowKey, webhookId: id, status, attempts } });

    // Stage 1: authenticate the raw body before anything else touches it.
    setNode("hmac", "processing", "Verifying signature");
    await sleep(between(180, 300), signal);
    const hmacMs = between(1, 3);
    if (hmacSha256Hex(SIGNING_SECRET, rawBody) !== signature) {
      report.rejected++;
      setNode("hmac", "failed", "401 Unauthorized", hmacMs);
      log("error", `Signature mismatch on ${id}. Returned 401 Unauthorized, nothing was stored`);
      return;
    }
    setNode("hmac", "success", "Signature valid", hmacMs);
    log("info", `HMAC verified for ${id} in ${hmacMs}ms`);

    // Stage 2: claim the idempotency key. Check and claim happen in one synchronous step.
    setNode("idempotency", "processing", "Claiming key");
    await sleep(between(180, 320), signal);
    const storeMs = between(2, 6);
    if (!toggles.enforceIdempotency) {
      setNode("idempotency", "bypassed", "Check is off");
      log("warn", `Idempotency check is OFF, so ${id} goes through unchecked`);
    } else {
      const existing = db.keys.get(id);
      if (existing && existing !== "DLQ") {
        report.duplicatesSkipped++;
        setNode("idempotency", "deduplicated", "Key already claimed", storeMs);
        setRow("SKIPPED_DUPLICATE", 0);
        log("dedupe", `Duplicate key ${id} detected, skipped safely in ${storeMs}ms (200 OK)`);
        return;
      }
      db.keys.set(id, "CLAIMED");
      setNode("idempotency", "success", existing ? "Replaying from DLQ" : "Key claimed", storeMs);
      log("info", existing ? `Key ${id} was in the DLQ, reopened for replay` : `Key ${id} claimed in ${storeMs}ms`);
    }

    // Stage 3: acknowledge the sender now, do the slow work later.
    setNode("queue", "processing", "Enqueuing job");
    await sleep(between(150, 280), signal);
    const queueMs = between(4, 12);
    setNode("queue", "success", "202 sent to sender", queueMs);
    setRow("PROCESSING", 0);
    log("info", `Job for ${id} enqueued, 202 Accepted returned to sender`);

    // Stage 4: call each target, retrying only the ones that have not succeeded.
    const targets: Target[] = current.type === "workspace.provisioned" ? ["billing", "analytics"] : ["billing"];
    const flakyTarget = targets[targets.length - 1];
    const delivered = db.delivered.get(id) ?? new Set<Target>();
    db.delivered.set(id, delivered);
    for (const target of delivered) {
      emit({ type: "sync", target, status: "synced" });
      log("info", `${target} already accepted ${id} earlier, not called again`);
    }
    let pending = targets.filter((target) => !delivered.has(target));
    const failures = plannedFailures(toggles, scenario.pattern.kind, index);

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      setNode("downstream", "processing", `Attempt ${attempt} of ${MAX_ATTEMPTS}`);
      await sleep(between(240, 400), signal);

      const failing = attempt <= failures;
      const succeeded = pending.filter((target) => !(failing && target === flakyTarget));
      for (const target of succeeded) {
        delivered.add(target);
        emit({ type: "sync", target, status: "synced" });
        log("ok", `${target} accepted ${id} on attempt ${attempt}`);
      }
      pending = pending.filter((target) => !succeeded.includes(target));

      if (pending.length === 0) {
        commit(current, rowKey, attempt);
        setRow("PROCESSED", attempt);
        setNode("downstream", "success", "Committed", between(90, 240));
        return;
      }

      const isOutage = toggles.rateLimit && toggles.timeout;
      const code = (isOutage ? attempt % 2 === 0 : toggles.rateLimit) ? 429 : 504;
      const reason = code === 429 ? "429 Too Many Requests" : "504 Gateway Timeout";
      if (code === 429) report.rateLimited++;
      else report.timeouts++;
      emit({ type: "sync", target: flakyTarget, status: "failing" });

      if (attempt === MAX_ATTEMPTS) break;
      const delay = backoffWithJitter(attempt);
      report.retries++;
      setRow("RETRYING", attempt);
      setNode("downstream", "retrying", `${code}, retry in ${delay}ms`, code === 504 ? 5_000 : between(20, 60));
      log("warn", `${flakyTarget} returned ${reason} for ${id}. Attempt ${attempt} failed, retrying in ${delay}ms`);
      await sleep(delay, signal);
    }

    deadLetteredIds.add(id);
    report.deadLettered = deadLetteredIds.size;
    if (toggles.enforceIdempotency) db.keys.set(id, "DLQ");
    setRow("DLQ", MAX_ATTEMPTS);
    setNode("downstream", "failed", "Moved to DLQ");
    log("error", `${id} failed ${MAX_ATTEMPTS} attempts and moved to the dead-letter queue. The ledger was not changed`);
  }

  function commit(current: WebhookEvent, rowKey: string, attempt: number): void {
    const duplicate = db.keys.get(current.id) === "PROCESSED";
    db.keys.set(current.id, "PROCESSED");
    db.delivered.delete(current.id);
    report.processed++;
    if (duplicate) report.duplicatesApplied++;

    // Retries can land out of order, so an older version never overwrites a newer one.
    const latest = db.seatVersions.get(current.accountId) ?? -Infinity;
    const stale = current.version !== null && current.version < latest;
    if (current.version !== null && !stale) db.seatVersions.set(current.accountId, current.version);

    emit({ type: "commit", event: current, key: rowKey, duplicate, stale });
    const change =
      current.amountCents > 0
        ? `credited ${formatMoney(current.amountCents)} to ${current.accountId}`
        : `updated ${current.accountId}`;
    if (duplicate) log("error", `DUPLICATE WRITE: ${current.id} was applied again and ${change}`);
    else if (stale) log("info", `${current.id} is older than the stored version, recorded without overwriting`);
    else log("ok", `Transaction committed on attempt ${attempt}: ${change}`);
  }

  emit({ type: "runStarted", count: deliveries.length, accountId: event.accountId });
  log("info", `POST /webhooks ${event.type} (${plural(deliveries.length, "delivery", "deliveries")})`);
  await Promise.all(
    deliveries.map(async (delivery, index) => {
      await sleep(index * 170, signal);
      await deliver(delivery, index);
    }),
  );
  return report;
}
