import { getScenario } from "./scenarios";
import type { ScenarioId } from "./types";

export const NEST_NOTES: Record<ScenarioId, string> = {
  ledger: "Credits the ledger and sets the plan in one transaction.",
  duplicate: "The unique idempotency_key turns repeat deliveries into a no-op.",
  ratelimit: "Honors Retry-After on 429 and ignores out-of-order versions.",
  hmac: "Tampered bodies fail verifySignature and never reach the database.",
  outbox: "Fans out through outbox rows, so only the failed target retries.",
};

const CREDIT_HANDLER = `  private async handle(job: WebhookJob): Promise<void> {
    const { account_id, amount_cents, plan } = job.payload.data;
    await this.sendOnce('billing', job.idempotency_key, job);

    await this.inTransaction(async (tx) => {
      const entry = await tx.query(
        \`INSERT INTO ledger_entries (account_id, idempotency_key, amount_cents)
         VALUES ($1, $2, $3)
         ON CONFLICT (idempotency_key) DO NOTHING\`,
        [account_id, job.idempotency_key, amount_cents],
      );
      // Second line of defense: only a new ledger row may move the balance.
      if (entry.rowCount === 1) {
        await tx.query(
          \`UPDATE accounts
              SET balance_cents = balance_cents + $2, plan = COALESCE($3, plan)
            WHERE id = $1\`,
          [account_id, amount_cents, plan ?? null],
        );
      }
      await this.markProcessed(tx, job.id);
    });
  }`;

const SUBSCRIPTION_HANDLER = `  private async handle(job: WebhookJob): Promise<void> {
    const { account_id, plan, seats, version } = job.payload.data;
    await this.sendOnce('billing', job.idempotency_key, job);

    await this.inTransaction(async (tx) => {
      // Retries can finish out of order. An older version never wins.
      await tx.query(
        \`UPDATE accounts
            SET plan = COALESCE($2, plan), seats = $3, seats_version = $4
          WHERE id = $1 AND seats_version < $4\`,
        [account_id, plan ?? null, seats, version],
      );
      await this.markProcessed(tx, job.id);
    });
  }`;

const OUTBOX_HANDLER = `  private async handle(job: WebhookJob): Promise<void> {
    const targets = ['billing', 'analytics'];

    // One outbox row per target. Re-running this after a crash is harmless.
    await this.db.query(
      \`INSERT INTO outbox_messages (event_id, target)
       SELECT $1, unnest($2::text[])
       ON CONFLICT (event_id, target) DO NOTHING\`,
      [job.id, targets],
    );
    const { rows } = await this.db.query<{ target: string }>(
      'SELECT target FROM outbox_messages WHERE event_id = $1 AND delivered_at IS NULL',
      [job.id],
    );

    const results = await Promise.allSettled(
      rows.map(async ({ target }) => {
        await this.sendOnce(target, \`\${job.idempotency_key}:\${target}\`, job);
        await this.db.query(
          'UPDATE outbox_messages SET delivered_at = now() WHERE event_id = $1 AND target = $2',
          [job.id, target],
        );
      }),
    );

    // Delivered targets stay delivered. The next attempt only sees the rest.
    const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed) throw failed.reason;

    const { account_id, workspace_id } = job.payload.data;
    await this.inTransaction(async (tx) => {
      await tx.query('UPDATE accounts SET workspace_id = $2 WHERE id = $1', [account_id, workspace_id]);
      await this.markProcessed(tx, job.id);
    });
  }`;

const CREDIT = { fields: "amount_cents: number; plan?: string", handler: CREDIT_HANDLER };

const TEMPLATES: Record<ScenarioId, { fields: string; handler: string }> = {
  ledger: CREDIT,
  duplicate: CREDIT,
  hmac: CREDIT,
  ratelimit: { fields: "plan?: string; seats: number; version: number", handler: SUBSCRIPTION_HANDLER },
  outbox: { fields: "workspace_id: string", handler: OUTBOX_HANDLER },
};

export function buildNestCode(id: ScenarioId): string {
  const { fields, handler } = TEMPLATES[id];
  return `// Scenario: ${getScenario(id).label}
// ${NEST_NOTES[id]}
//
// main.ts must keep the raw body:
//   NestFactory.create(AppModule, { rawBody: true })
// AppModule needs ScheduleModule.forRoot() and a pg Pool provider.

import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException, Controller, Headers, HttpCode, Injectable,
  Logger, Post, Req, UnauthorizedException,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import type { Request } from 'express';
import { Pool, PoolClient } from 'pg';

const MAX_ATTEMPTS = 4;
const BASE_DELAY_MS = 1_000;
const MAX_DELAY_MS = 60_000;
const REQUEST_TIMEOUT_MS = 5_000;
// Many providers forget idempotency keys after about 24 hours. Check yours and stay below it.
const KEY_SAFE_MS = 20 * 60 * 60 * 1_000;

interface WebhookPayload {
  id: string;
  type: string;
  data: { account_id: string; ${fields} };
}

interface WebhookJob {
  id: string;
  idempotency_key: string;
  payload: WebhookPayload;
  attempts: number;
  received_at: Date;
}

// ---------- Signature ----------

export function verifySignature(rawBody: Buffer, signature: string | undefined): boolean {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret) throw new Error('WEBHOOK_SECRET is not set');
  if (!signature || !/^[0-9a-f]{64}$/i.test(signature)) return false;

  const expected = createHmac('sha256', secret).update(rawBody).digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

// ---------- Ingestion ----------

@Injectable()
export class WebhookIngestService {
  constructor(private readonly db: Pool) {}

  /** Claims the key atomically. A key in the DLQ may be claimed again for replay. */
  async accept(event: WebhookPayload): Promise<'accepted' | 'duplicate'> {
    const claimed = await this.db.query(
      \`INSERT INTO webhook_events (idempotency_key, topic, payload)
       VALUES ($1, $2, $3)
       ON CONFLICT (idempotency_key) DO UPDATE
         SET status = 'PENDING', attempts = 0, locked_until = now()
         WHERE webhook_events.status = 'DLQ'
       RETURNING id\`,
      [event.id, event.type, JSON.stringify(event)],
    );
    return claimed.rowCount === 1 ? 'accepted' : 'duplicate';
  }
}

@Controller('webhooks')
export class WebhookController {
  constructor(private readonly ingest: WebhookIngestService) {}

  @Post()
  @HttpCode(202)
  async receive(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-webhook-id') webhookId: string | undefined,
    @Headers('x-hmac-sha256') signature: string | undefined,
  ) {
    if (!req.rawBody || !verifySignature(req.rawBody, signature)) {
      throw new UnauthorizedException('Invalid signature');
    }
    const event = JSON.parse(req.rawBody.toString('utf8')) as WebhookPayload;
    // The signature covers the body, not the headers, so the two ids must agree.
    if (!event.id || event.id !== webhookId) {
      throw new BadRequestException('X-Webhook-Id does not match the signed body');
    }
    return { status: await this.ingest.accept(event) };
  }
}

// ---------- Downstream client ----------

export class DownstreamError extends Error {
  constructor(message: string, readonly retryable: boolean, readonly retryAfterMs = 0) {
    super(message);
  }
}

@Injectable()
export class DownstreamClient {
  async send(target: string, key: string, event: unknown): Promise<void> {
    const res = await this.request(target, target, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': key },
      // The reference outlives the idempotency key, so exists() can find it later.
      body: JSON.stringify({ reference: key, event }),
    });
    if (!res.ok) throw this.toError(target, res);
  }

  /** Did an earlier attempt land? Map this to your provider's lookup or search API. */
  async exists(target: string, key: string): Promise<boolean> {
    const res = await this.request(target, \`\${target}/by-reference/\${encodeURIComponent(key)}\`);
    if (res.status === 404) return false;
    if (!res.ok) throw this.toError(target, res); // Unknown is not "no", so never send on a guess.
    return true;
  }

  private async request(target: string, path: string, init: RequestInit = {}): Promise<Response> {
    try {
      return await fetch(\`\${process.env.DOWNSTREAM_URL}/\${path}\`, {
        ...init,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      throw new DownstreamError(\`\${target} unreachable: \${String(err)}\`, true);
    }
  }

  private toError(target: string, res: Response): DownstreamError {
    const retryAfter = Number(res.headers.get('retry-after')); // seconds form only
    return new DownstreamError(
      \`\${target} returned \${res.status}\`,
      res.status === 429 || res.status >= 500,
      Number.isFinite(retryAfter) ? retryAfter * 1_000 : 0,
    );
  }
}

/** Exponential backoff with equal jitter. A longer Retry-After wins. */
export function nextDelayMs(attempt: number, retryAfterMs = 0): number {
  const ceiling = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** (attempt - 1));
  const jittered = ceiling / 2 + Math.random() * (ceiling / 2);
  return Math.round(Math.max(jittered, retryAfterMs));
}

// ---------- Worker ----------

@Injectable()
export class WebhookWorker {
  private readonly logger = new Logger(WebhookWorker.name);
  private busy = false;

  constructor(
    private readonly db: Pool,
    private readonly downstream: DownstreamClient,
  ) {}

  @Interval(500)
  async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      for (let job = await this.claim(); job; job = await this.claim()) {
        await this.process(job);
      }
    } catch (err) {
      this.logger.error(err);
    } finally {
      this.busy = false;
    }
  }

  /** SKIP LOCKED lets many workers poll. An expired lease recovers crashed jobs. */
  private async claim(): Promise<WebhookJob | undefined> {
    const { rows } = await this.db.query<WebhookJob>(
      \`UPDATE webhook_events
          SET status = 'PROCESSING', attempts = attempts + 1,
              locked_until = now() + interval '60 seconds'
        WHERE id = (
          SELECT id FROM webhook_events
           WHERE status IN ('PENDING', 'RETRYING', 'PROCESSING')
             AND locked_until <= now()
           ORDER BY locked_until
           LIMIT 1
           FOR UPDATE SKIP LOCKED
        )
        RETURNING id, idempotency_key, payload, attempts, received_at\`,
    );
    return rows[0];
  }

  private async process(job: WebhookJob): Promise<void> {
    try {
      await this.handle(job);
    } catch (err) {
      const known = err instanceof DownstreamError ? err : undefined;
      const giveUp = known?.retryable === false || job.attempts >= MAX_ATTEMPTS;
      const delay = giveUp ? 0 : nextDelayMs(job.attempts, known?.retryAfterMs);
      await this.db.query(
        \`UPDATE webhook_events
            SET status = $2, last_error = $3,
                locked_until = now() + $4 * interval '1 millisecond'
          WHERE id = $1 AND status = 'PROCESSING'\`,
        [job.id, giveUp ? 'DLQ' : 'RETRYING', String(err), delay],
      );
      this.logger.warn(\`\${job.idempotency_key} attempt \${job.attempts}: \${String(err)}\`);
    }
  }

${handler}

  /** A late DLQ replay may outlive the idempotency key, so ask the target before sending. */
  private async sendOnce(target: string, key: string, job: WebhookJob): Promise<void> {
    const isLate = Date.now() - job.received_at.getTime() > KEY_SAFE_MS;
    if (isLate && (await this.downstream.exists(target, key))) return;
    await this.downstream.send(target, key, job.payload);
  }

  private async markProcessed(tx: PoolClient, id: string): Promise<void> {
    await tx.query(
      "UPDATE webhook_events SET status = 'PROCESSED', processed_at = now() WHERE id = $1",
      [id],
    );
  }

  private async inTransaction(work: (tx: PoolClient) => Promise<void>): Promise<void> {
    const tx = await this.db.connect();
    try {
      await tx.query('BEGIN');
      await work(tx);
      await tx.query('COMMIT');
    } catch (err) {
      await tx.query('ROLLBACK');
      throw err;
    } finally {
      tx.release();
    }
  }
}
`;
}

export const POSTGRES_DDL = `-- PostgreSQL 13 or later

CREATE TYPE webhook_status AS ENUM (
  'PENDING', 'PROCESSING', 'RETRYING', 'PROCESSED', 'DLQ'
);

CREATE TABLE accounts (
  id             text PRIMARY KEY,
  balance_cents  bigint NOT NULL DEFAULT 0,
  plan           text   NOT NULL DEFAULT 'starter',
  seats          int    NOT NULL DEFAULT 5,
  seats_version  bigint NOT NULL DEFAULT 0,
  workspace_id   text
);

CREATE TABLE webhook_events (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key  text NOT NULL,
  topic            text NOT NULL,
  payload          jsonb NOT NULL,
  status           webhook_status NOT NULL DEFAULT 'PENDING',
  attempts         int NOT NULL DEFAULT 0 CHECK (attempts >= 0), -- retry count
  last_error       text,
  -- Lease while PROCESSING, next attempt time while RETRYING.
  locked_until     timestamptz NOT NULL DEFAULT now(),
  -- Replays keep this value. The worker uses it to spot late ones.
  received_at      timestamptz NOT NULL DEFAULT now(),
  processed_at     timestamptz,
  CONSTRAINT webhook_events_idempotency_key_uq UNIQUE (idempotency_key)
);

-- Partial index: the worker only scans open jobs.
CREATE INDEX webhook_events_locked_until_idx
  ON webhook_events (locked_until)
  WHERE status IN ('PENDING', 'RETRYING', 'PROCESSING');

-- Append-only. The unique key blocks a double credit even if a worker runs twice.
CREATE TABLE ledger_entries (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id       text   NOT NULL REFERENCES accounts (id),
  idempotency_key  text   NOT NULL UNIQUE
                   REFERENCES webhook_events (idempotency_key),
  amount_cents     bigint NOT NULL CHECK (amount_cents <> 0),
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ledger_entries_account_idx
  ON ledger_entries (account_id, created_at DESC);

-- One row per event and target, so each service retries on its own.
CREATE TABLE outbox_messages (
  event_id      uuid NOT NULL REFERENCES webhook_events (id) ON DELETE CASCADE,
  target        text NOT NULL,
  delivered_at  timestamptz,
  PRIMARY KEY (event_id, target)
);

-- ---------- Transactional ledger update ----------
-- $1 = account id, $2 = idempotency key, $3 = amount in cents, $4 = plan

BEGIN;

WITH entry AS (
  INSERT INTO ledger_entries (account_id, idempotency_key, amount_cents)
  VALUES ($1, $2, $3)
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING account_id, amount_cents
)
UPDATE accounts a
   SET balance_cents = a.balance_cents + entry.amount_cents,
       plan = COALESCE($4, a.plan)
  FROM entry
 WHERE a.id = entry.account_id;

UPDATE webhook_events
   SET status = 'PROCESSED', processed_at = now()
 WHERE idempotency_key = $2;

COMMIT;

-- ---------- Reconciliation: should return no rows ----------
-- Assumes every balance started at zero.

SELECT a.id, a.balance_cents, COALESCE(sum(l.amount_cents), 0) AS ledger_cents
  FROM accounts a
  LEFT JOIN ledger_entries l ON l.account_id = a.id
 GROUP BY a.id
HAVING a.balance_cents <> COALESCE(sum(l.amount_cents), 0);
`;
