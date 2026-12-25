import { Fragment } from "react";
import type { IconType } from "react-icons";
import { FiDatabase, FiGitBranch, FiLayers, FiServer, FiShield } from "react-icons/fi";
import { cn } from "@/lib/utils";
import { mostUrgentCell } from "./reducer";
import type { NodeCell, NodeId, NodeStatus, PipelineNode } from "./types";
import { Panel } from "./ui";

const STATUS_STYLES: Record<NodeStatus, { text: string; mark: string; card: string }> = {
  pending: { text: "text-ink-3", mark: "bg-line-3", card: "border-line" },
  processing: { text: "text-ink", mark: "bg-ink motion-safe:animate-pulse", card: "border-ink bg-surface" },
  success: { text: "text-sim-ok", mark: "bg-sim-ok", card: "border-sim-ok/50 bg-sim-ok/6" },
  deduplicated: { text: "text-sim-skip", mark: "bg-sim-skip", card: "border-sim-skip/60 bg-sim-skip/8" },
  retrying: {
    text: "text-sim-wait",
    mark: "bg-sim-wait motion-safe:animate-pulse",
    card: "border-sim-wait/60 bg-sim-wait/6",
  },
  failed: { text: "text-red-ink", mark: "bg-red", card: "border-red" },
  bypassed: { text: "text-sim-wait", mark: "bg-sim-wait", card: "border-dashed border-sim-wait/60" },
};

type NodeMeta = { id: NodeId; title: string; subtitle: string; icon: IconType };

const PIPELINE: NodeMeta[] = [
  { id: "hmac", title: "1.\u00a0HMAC Auth Gate", subtitle: "SHA-256", icon: FiShield },
  { id: "idempotency", title: "2.\u00a0Idempotency Store", subtitle: "Postgres/Redis", icon: FiDatabase },
  { id: "queue", title: "3.\u00a0Async Worker Queue", subtitle: "202, then work", icon: FiLayers },
  { id: "downstream", title: "4.\u00a0Downstream Service & Ledger", subtitle: "Retry and commit", icon: FiServer },
];

function NodeCard({ meta: { icon: Icon, title, subtitle }, node }: { meta: NodeMeta; node: PipelineNode }) {
  const { status, detail } = mostUrgentCell(node.cells);
  const style = STATUS_STYLES[status];
  return (
    <li
      className={cn(
        "flex min-w-0 flex-1 flex-col gap-2 rounded-sm border p-3 transition-colors duration-300",
        style.card,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <Icon aria-hidden="true" className={cn("size-4.5", style.text)} />
        <span className="font-mono text-[0.8125rem] leading-5 text-ink-2 tabular-nums">
          {node.latencyMs !== null && `${node.latencyMs.toLocaleString("en-US")} ms`}
        </span>
      </div>
      <div className="flex-1">
        <h4 className="text-[0.8125rem] leading-snug font-semibold tracking-tight text-ink">{title}</h4>
        <p className="text-[0.8125rem] leading-snug text-ink-3">{subtitle}</p>
      </div>
      <div className="text-[0.8125rem] leading-snug">
        <p className={cn("flex items-center gap-1.5 font-semibold", style.text)}>
          <span aria-hidden="true" className={cn("size-1.5 rounded-full", style.mark)} />
          {status}
        </p>
        <p className="text-ink-2 @lg:min-h-9">{detail}</p>
      </div>
      <div aria-hidden="true" className="flex h-1 gap-1">
        {node.cells.length > 1 &&
          node.cells.map((cell, i) => <span key={i} className={cn("h-full flex-1", STATUS_STYLES[cell.status].mark)} />)}
      </div>
    </li>
  );
}

function linkStyle(cells: NodeCell[]) {
  if (cells.some(({ status }) => status === "processing" || status === "retrying")) return "bg-ink motion-safe:animate-pulse";
  return cells.some(({ status }) => status !== "pending") ? "bg-ink-3" : "bg-line-2";
}

export function Pipeline({ nodes }: { nodes: Record<NodeId, PipelineNode> }) {
  return (
    <Panel title="Live pipeline" icon={FiGitBranch}>
      <div className="@container p-4">
        <ol className="flex flex-col @lg:flex-row">
          {PIPELINE.map((meta, i) => (
            <Fragment key={meta.id}>
              {i > 0 && (
                <li
                  aria-hidden="true"
                  className={cn(
                    "mx-auto h-3 w-0.5 transition-colors @lg:my-auto @lg:h-0.5 @lg:w-3 @lg:shrink-0",
                    linkStyle(nodes[meta.id].cells),
                  )}
                />
              )}
              <NodeCard meta={meta} node={nodes[meta.id]} />
            </Fragment>
          ))}
        </ol>
        <p className="mt-3 text-[0.8125rem] leading-snug text-ink-2">
          Latencies are modeled. Playback is slowed so you can follow each step.
        </p>
      </div>
    </Panel>
  );
}
