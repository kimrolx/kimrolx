import { Fragment, useEffect, useRef } from "react";
import { FiAlertTriangle, FiCheckCircle, FiClock, FiDatabase, FiFileText, FiTerminal } from "react-icons/fi";
import { cn } from "@/lib/utils";
import { formatMoney, titleCase } from "./format";
import type { SimState } from "./reducer";
import type { Account, DeliveryRow, DeliveryStatus, LedgerRow, LogLevel, LogLine } from "./types";
import { Panel } from "./ui";

type LedgerPanelProps = { account: Account; ledger: LedgerRow[]; sync: SimState["sync"] };

export function LedgerPanel({ account, ledger, sync }: LedgerPanelProps) {
  const corrupted = ledger.some((row) => row.duplicate);
  const targets = Object.entries(sync);
  return (
    <Panel title="Account & Entitlement Ledger" icon={FiFileText}>
      <div className="border-b border-line p-4 text-[0.8125rem] leading-5">
        <p className="font-mono break-all text-ink-3">{account.id}</p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
          <span
            className={cn(
              "text-2xl leading-8 font-extrabold tracking-tight",
              corrupted ? "text-red-ink" : "text-ink",
            )}
          >
            {formatMoney(account.balanceCents)}
          </span>
          <span className="text-ink-2">credits | {titleCase(account.plan)} Tier</span>
        </p>
        <p className="mt-1 text-ink-2">
          {account.seats} seats{account.workspaceId && `, workspace ${account.workspaceId}`}
        </p>
        {targets.length > 0 && (
          <p className="mt-1 flex flex-wrap gap-x-3">
            {targets.map(([target, status]) => {
              const synced = status === "synced";
              const Icon = synced ? FiCheckCircle : FiClock;
              return (
                <span
                  key={target}
                  className={cn("inline-flex items-center gap-1.5", synced ? "text-sim-ok" : "text-sim-wait")}
                >
                  <Icon aria-hidden="true" className="size-3.5" />
                  {target} {synced ? "synced" : "not synced"}
                </span>
              );
            })}
          </p>
        )}
        {corrupted && (
          <p className="mt-1 flex items-center gap-1.5 text-red-ink">
            <FiAlertTriangle aria-hidden="true" className="size-3.5" />
            Duplicate rows found in the ledger
          </p>
        )}
      </div>
      <ul data-lenis-prevent className="h-32 divide-y divide-line overflow-y-auto text-[0.8125rem] leading-5">
        {ledger.length === 0 && <li className="p-4 text-ink-2">No ledger rows yet.</li>}
        {ledger.map((row) => (
          <li key={row.key} className="flex items-center justify-between gap-2 px-4 py-1.5">
            <span className="min-w-0">
              <span className={cn("block truncate", row.duplicate ? "text-red-ink" : "text-ink")}>
                {row.label}
                {row.duplicate && " (duplicate)"}
              </span>
              <span className="block truncate font-mono text-ink-3">{row.webhookId}</span>
            </span>
            <span className={cn("font-mono tabular-nums", row.duplicate ? "text-red-ink" : "text-ink")}>
              {row.amountCents > 0 ? `+${formatMoney(row.amountCents)}` : "No charge"}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const DELIVERY_STYLES: Record<DeliveryStatus, string> = {
  PROCESSING: "text-ink",
  PROCESSED: "text-sim-ok",
  SKIPPED_DUPLICATE: "text-sim-skip",
  RETRYING: "text-sim-wait",
  DLQ: "text-red-ink",
};

export function KeysPanel({ deliveries }: { deliveries: DeliveryRow[] }) {
  return (
    <Panel title="Processed Webhook Keys" icon={FiDatabase}>
      <div data-lenis-prevent className="h-64 overflow-auto">
        <table className="w-full text-left font-mono text-[0.8125rem] leading-5">
          <thead className="sticky top-0 bg-bg text-ink-3">
            <tr>
              <th scope="col" className="px-3 py-2 font-normal">webhook_id</th>
              <th scope="col" className="py-2 font-normal">status</th>
              <th scope="col" className="px-3 py-2 text-right font-normal">attempts</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {deliveries.length === 0 && (
              <tr>
                <td colSpan={3} className="px-3 py-2 font-sans text-ink-2">
                  No keys stored. Rejected requests never get this far.
                </td>
              </tr>
            )}
            {deliveries.map((row) => (
              <tr key={row.key}>
                <td className="px-3 py-1.5 whitespace-nowrap text-ink">{row.webhookId}</td>
                <td className={cn("py-1.5", DELIVERY_STYLES[row.status])}>
                  {row.status.split("_").map((part, i) => (
                    <Fragment key={part}>
                      {i > 0 && (
                        <>
                          <wbr />_
                        </>
                      )}
                      {part}
                    </Fragment>
                  ))}
                </td>
                <td className="px-3 py-1.5 text-right text-ink-2 tabular-nums">{row.attempts}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

const LOG_STYLES: Record<LogLevel, string> = {
  info: "text-ink-2",
  ok: "text-sim-ok",
  warn: "text-sim-wait",
  error: "text-red-ink",
  dedupe: "text-sim-skip",
};

export function EventLog({ logs }: { logs: LogLine[] }) {
  const viewport = useRef<HTMLDivElement>(null);
  const following = useRef(true);

  useEffect(() => {
    const el = viewport.current;
    if (el && following.current) el.scrollTop = el.scrollHeight;
  }, [logs]);

  return (
    <Panel title="Execution event log" icon={FiTerminal} className="flex-1">
      <div
        ref={viewport}
        data-lenis-prevent
        role="log"
        aria-label="Execution event log"
        tabIndex={0}
        onScroll={({ currentTarget: el }) => {
          following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
        className="h-64 grow overflow-y-auto bg-inset p-4 font-mono text-[0.8125rem] leading-5 -outline-offset-2"
      >
        {logs.length === 0 && (
          <p className="text-ink-2">Waiting for a webhook. Pick a scenario or press Send webhook.</p>
        )}
        {logs.map((line) => (
          <p key={line.key} className={cn("break-words", LOG_STYLES[line.level])}>
            <span className="text-ink-3">[{line.time}]</span> {line.text}
          </p>
        ))}
      </div>
    </Panel>
  );
}
