import { MAX_ATTEMPTS } from "./engine";
import { formatMoney, plural } from "./format";
import type { RunReport } from "./types";

export interface Impact {
  tone: "good" | "bad" | "warn";
  headline: string;
  summary: string;
  riskLabel: string;
  risk: string;
  takeaways: [string, string, string];
}

export function describeImpact(r: RunReport): Impact {
  const money = r.amountCents > 0;
  const total = (count: number) => formatMoney(count * r.amountCents);
  const failureNames = [r.rateLimited > 0 && "rate limits (429)", r.timeouts > 0 && "timeouts (504)"]
    .filter(Boolean)
    .join(" and ");
  const retryNote =
    r.retries > 0 ? ` Along the way, ${plural(r.retries, "automatic retry", "automatic retries")} handled ${failureNames}.` : "";

  if (r.rejected > 0) {
    return {
      tone: "good",
      headline: "A forged request was stopped at the door",
      summary:
        "The signature did not match the message body, so the system could not trust who sent it. It answered 401 Unauthorized and stopped before touching the queue, the database or the ledger.",
      riskLabel: "Data and revenue risk prevented",
      risk: money
        ? `Blocked an unverified ${total(r.rejected)} credit. No customer balance or plan changed.`
        : "Blocked an unverified account change. No customer data changed.",
      takeaways: [
        "Verify the signature on the raw bytes, before parsing the JSON.",
        "Compare signatures in constant time, so response timing leaks nothing.",
        "Reject before writing anything, so forged traffic costs almost nothing.",
      ],
    };
  }
  if (r.deadLettered > 0) {
    return {
      tone: "warn",
      headline: "The outage outlasted the retries, but no event was lost",
      summary: `The downstream service kept failing. After ${MAX_ATTEMPTS} attempts, ${plural(r.deadLettered, "event")} moved to the dead-letter queue instead of retrying forever.`,
      riskLabel: "Data and revenue risk contained",
      risk: money
        ? `${total(r.deadLettered)} in credits is parked for replay, not lost. The ledger was left unchanged.`
        : "The change is parked for replay, not lost. The account record was left unchanged.",
      takeaways: [
        "Cap the retries, so one bad event cannot block the queue.",
        "Before replaying a day-old event, ask billing if it already went through. It may have forgotten the key.",
        "Allow replays with the same key. Turn the failures off and press Send webhook to try it.",
      ],
    };
  }
  if (r.duplicatesApplied > 0) {
    return {
      tone: "bad",
      headline: money ? "The customer was credited more than once" : "The same event was written more than once",
      summary: `The idempotency check was off, so repeat deliveries of one event were treated as new.${retryNote}`,
      riskLabel: "Data and revenue damage",
      risk: money
        ? `${plural(r.duplicatesApplied, "duplicate ledger credit")} went through, overstating the balance by ${total(r.duplicatesApplied)}.`
        : `${plural(r.duplicatesApplied, "duplicate ledger row")} went through. No money moved this time, but the audit trail is wrong.`,
      takeaways: [
        "Webhook providers can deliver an event twice. Treat repeats as normal.",
        "A unique constraint in the database stops this, even across several servers.",
        "Fixing a wrong balance later takes support, finance and engineering time.",
      ],
    };
  }
  if (r.duplicatesSkipped > 0) {
    return {
      tone: "good",
      headline: "Repeat deliveries had no effect",
      summary: `The same event arrived again and the system recognized its key.${r.processed > 0 ? " It was processed exactly once." : " It had already been processed, so nothing changed."}${retryNote}`,
      riskLabel: "Data and revenue risk prevented",
      risk: money
        ? `Prevented ${plural(r.duplicatesSkipped, "duplicate ledger credit")} (${total(r.duplicatesSkipped)}) and kept the balance exact.`
        : `Prevented ${plural(r.duplicatesSkipped, "duplicate update")} and kept the account record exact.`,
      takeaways: [
        "The key is claimed with one atomic insert, so two servers cannot both win.",
        "Duplicates get a 200 response, which tells the sender to stop retrying.",
        "The ledger has its own unique constraint as a second line of defense.",
      ],
    };
  }
  if (r.retries > 0) {
    const isFanOut = r.eventType === "workspace.provisioned";
    return {
      tone: "good",
      headline: isFanOut ? "A service failed and the sync repaired itself" : "The slowdown was absorbed, and every event landed",
      summary: `The downstream service returned ${failureNames}. The system waited and tried again ${plural(r.retries, "time")}, and ${r.processed === 1 ? "the event" : `all ${r.processed} events`} completed without anyone stepping in.`,
      riskLabel: "Data and revenue risk prevented",
      risk: isFanOut
        ? "Prevented a half-provisioned workspace, where billing knows about the customer and analytics does not."
        : money
          ? `Prevented a lost ${total(r.processed)} credit during a temporary failure.`
          : `Prevented lost plan and seat changes during a temporary failure. ${plural(r.processed, "update")} saved.`,
      takeaways: isFanOut
        ? [
            "Each service has its own outbox row, so one failure does not affect the other.",
            "Only the failed service is retried. Billing was not called twice.",
            "A timeout may hide a success, so every call carries an idempotency key.",
          ]
        : [
            "Each wait is longer than the last, which gives the service room to recover.",
            "Random jitter spreads retries out, so they do not all return at once.",
            "The sender got its 202 early and never saw the slowdown.",
          ],
    };
  }
  return {
    tone: r.toggles.enforceIdempotency ? "good" : "warn",
    headline: money ? "The payment reached the ledger once" : "The change was applied once",
    summary: money
      ? `A verified payment arrived, was queued, and credited ${total(r.processed)}. The customer's plan was updated in the same transaction.`
      : `${plural(r.processed, "verified event")} arrived, was queued and applied to the account record.`,
    riskLabel: r.toggles.enforceIdempotency ? "Data and revenue risk prevented" : "Data and revenue risk still open",
    risk: r.toggles.enforceIdempotency
      ? "Nothing went wrong in this run. The event's key is now stored, so a repeat delivery cannot be applied again."
      : "The idempotency check is off. Press Send webhook again to see the same event applied twice.",
    takeaways: [
      "Acknowledge first, process later. The sender gets a fast answer.",
      "Balance and plan change in one transaction, so they cannot disagree.",
      "The ledger only adds rows, so every balance can be traced to an event.",
    ],
  };
}
