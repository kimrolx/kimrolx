import { mock, test } from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { buildNestCode } from './codegen.ts';
import { createDatabase, runSimulation, type SimDatabase } from './engine.ts';
import { hmacSha256Hex, signBody } from './hmac.ts';
import { describeImpact } from './impact.ts';
import { activeLedger, createInitialState, reducer } from './reducer.ts';
import { getScenario, HOME_ACCOUNT, parseEvent, toJson } from './scenarios.ts';
import type { ScenarioId, Toggles } from './types.ts';

mock.timers.enable({ apis: ['setTimeout'] });

/** Small ticks, because jumping straight to the last timer would change how deliveries interleave. */
async function settle<T>(run: Promise<T>): Promise<T> {
  let done = false;
  const finish = () => {
    done = true;
  };
  run.then(finish, finish);
  while (!done) {
    mock.timers.tick(10);
    await nextTurn();
  }
  return run;
}

async function simulate(
  id: ScenarioId,
  overrides: Partial<Toggles> = {},
  db: SimDatabase = createDatabase(),
  state = createInitialState(),
  { eventId = 'evt_test', accountId = HOME_ACCOUNT } = {},
) {
  const scenario = getScenario(id);
  const toggles = { ...scenario.toggles, ...overrides };
  const rawBody = toJson(scenario.payload(eventId)).replace(HOME_ACCOUNT, accountId);
  const parsed = parseEvent(rawBody);
  assert.ok(parsed.ok);
  const report = await settle(runSimulation({
    scenario,
    event: parsed.event,
    rawBody,
    signature: signBody(rawBody, toggles.validHmac),
    toggles,
    db,
    signal: new AbortController().signal,
    emit: (action) => {
      state = reducer(state, action);
    },
  }));
  return { report, state, db };
}

const balance = (state: ReturnType<typeof createInitialState>) => state.accounts[state.activeAccountId].balanceCents;

test('hmac matches node:crypto across block boundaries', () => {
  for (const body of ['', 'é漢', 'x'.repeat(55), 'x'.repeat(64), 'x'.repeat(700)]) {
    assert.equal(hmacSha256Hex('key', body), createHmac('sha256', 'key').update(body).digest('hex'));
  }
});

test('a retry storm credits once with idempotency on, and again for every delivery with it off', async () => {
  const first = await simulate('duplicate');
  assert.equal(first.report.duplicatesSkipped, 2);
  assert.equal(balance(first.state), 50_000);

  const second = await simulate('duplicate', { enforceIdempotency: false }, first.db, first.state);
  assert.equal(second.report.duplicatesApplied, 3);
  assert.equal(balance(second.state), 125_000);
});

test('a tampered request changes nothing', async () => {
  const { report, state } = await simulate('hmac');
  assert.equal(report.rejected, 1);
  assert.equal(balance(state), 25_000);
  assert.equal(state.deliveries.length, 0);
});

test('a rate-limited burst drains completely', async () => {
  const { report, state } = await simulate('ratelimit');
  assert.equal(report.processed, 5);
  assert.equal(report.rateLimited, 4);
  assert.equal(state.accounts[state.activeAccountId].seats, 16);
});

test('a full outage dead-letters without crediting, and the event can be replayed', async () => {
  const outage = await simulate('ledger', { rateLimit: true, timeout: true });
  assert.equal(outage.report.deadLettered, 1);
  assert.equal(balance(outage.state), 25_000);

  const replay = await simulate('ledger', {}, outage.db, outage.state);
  assert.equal(replay.report.processed, 1);
  assert.equal(balance(replay.state), 50_000);
});

test('an event processed with idempotency off is still recognized once it is back on', async () => {
  const first = await simulate('ledger', { enforceIdempotency: false });
  const second = await simulate('ledger', {}, first.db, first.state);
  assert.equal(second.report.duplicatesSkipped, 1);
  assert.equal(second.report.duplicatesApplied, 0);
  assert.equal(balance(second.state), 50_000);
});

test('a dead-lettered event replayed with idempotency off cannot be claimed again', async () => {
  const outage = await simulate('ledger', { rateLimit: true, timeout: true });
  const replay = await simulate('ledger', { enforceIdempotency: false }, outage.db, outage.state);
  const again = await simulate('ledger', {}, replay.db, replay.state);
  assert.equal(again.report.duplicatesSkipped, 1);
  assert.equal(balance(again.state), 50_000);
});

test('account ids that match Object.prototype members open a normal account', async () => {
  for (const accountId of ['constructor', 'toString', '__proto__']) {
    const { state } = await simulate('ledger', {}, undefined, undefined, { accountId });
    const account = state.accounts[state.activeAccountId];
    assert.equal(account.id, accountId);
    assert.equal(account.plan, 'pro');
    assert.equal(account.balanceCents, 25_000);
  }
});

test('the ledger shows only the active account', async () => {
  const first = await simulate('duplicate', { enforceIdempotency: false });
  assert.ok(activeLedger(first.state).some((row) => row.duplicate));

  const second = await simulate('ledger', {}, first.db, first.state, { eventId: 'evt_other', accountId: 'acct_2' });
  assert.deepEqual(activeLedger(second.state).map((row) => row.webhookId), ['evt_other']);
  assert.ok(activeLedger(second.state).every((row) => !row.duplicate));
});

test('replaying a dead-lettered workspace event calls only the service that failed', async () => {
  const outage = await simulate('outbox', { rateLimit: true, timeout: true });
  assert.equal(outage.report.deadLettered, 1);

  const replay = await simulate('outbox', {}, outage.db, { ...outage.state, logs: [] });
  const calls = replay.state.logs.filter((line) => / accepted .* on attempt /.test(line.text));
  assert.deepEqual(calls.map((line) => line.text.split(' ')[0]), ['analytics']);
  assert.deepEqual(replay.state.sync, { billing: 'synced', analytics: 'synced' });
});

test('an outage counts one event once, however many times it was delivered', async () => {
  const { report } = await simulate('duplicate', { enforceIdempotency: false, rateLimit: true, timeout: true });
  assert.equal(report.deadLettered, 1);
  const { summary, risk } = describeImpact(report);
  assert.match(summary, /1 event moved/);
  assert.match(risk, /^\$250\.00 /);
});

test('generated code imports RawBodyRequest as a type', () => {
  const code = buildNestCode('ledger');
  assert.match(code, /import type \{ RawBodyRequest \} from '@nestjs\/common'/);
  assert.equal(code.match(/import \{[^}]*\} from '@nestjs\/common'/)?.[0].includes('RawBodyRequest'), false);
});
