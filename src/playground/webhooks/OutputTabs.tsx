import { useMemo, useState, type KeyboardEvent } from "react";
import type { IconType } from "react-icons";
import { FiAlertTriangle, FiCheckCircle } from "react-icons/fi";
import { cn } from "@/lib/utils";
import { buildNestCode, NEST_NOTES, POSTGRES_DDL } from "./codegen";
import { describeImpact, type Impact } from "./impact";
import { getScenario } from "./scenarios";
import type { Language } from "./tokenize";
import type { RunReport, ScenarioId } from "./types";
import { CopyButton, Highlighted } from "./ui";

const TONE_STYLES: Record<Impact["tone"], { box: string; text: string; icon: IconType }> = {
  good: { box: "border-sim-ok/50", text: "text-sim-ok", icon: FiCheckCircle },
  warn: { box: "border-sim-wait/50", text: "text-sim-wait", icon: FiAlertTriangle },
  bad: { box: "border-red", text: "text-red-ink", icon: FiAlertTriangle },
};

function ImpactView({ report, running }: { report: RunReport | null; running: boolean }) {
  if (!report) {
    return (
      <p className="p-5 text-sm text-ink-2">
        {running
          ? "Running. The summary appears when the last delivery settles."
          : "Run a scenario to see what it means for the business."}
      </p>
    );
  }
  const impact = describeImpact(report);
  const { box, text, icon: ToneIcon } = TONE_STYLES[impact.tone];
  const stats: [label: string, value: number][] = [
    ["Deliveries received", report.deliveries],
    ["Events applied", report.processed],
    ["Duplicates stopped", report.duplicatesSkipped],
    ["Automatic retries", report.retries],
  ];
  return (
    <div className="flex flex-col gap-5 p-5" aria-live="polite" aria-busy={running}>
      <div>
        <p className="text-[0.8125rem] text-ink-3">
          {running ? "Running, last result below" : `${getScenario(report.scenario).label}, last run`}
        </p>
        <h3 className="mt-1 text-xl leading-[1.15] tracking-tight">{impact.headline}</h3>
        <p className="mt-3 text-[0.9375rem] leading-[1.62] text-ink-2">{impact.summary}</p>
      </div>
      <div className={cn("rounded-sm border p-4", box)}>
        <p className={cn("flex items-center gap-2 text-sm font-semibold", text)}>
          <ToneIcon aria-hidden="true" className="size-4" />
          {impact.riskLabel}
        </p>
        <p className="mt-1.5 text-[0.9375rem] leading-[1.62] text-ink">{impact.risk}</p>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-line py-4">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt className="text-[0.8125rem] text-ink-3">{label}</dt>
            <dd className="text-xl leading-tight font-extrabold text-ink tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <div>
        <h4 className="text-sm font-semibold tracking-tight text-ink">Architectural takeaways</h4>
        <ul className="mt-2 flex flex-col gap-2 text-[0.9375rem] leading-[1.55] text-ink-2">
          {impact.takeaways.map((takeaway) => (
            <li key={takeaway} className="flex gap-3">
              <span aria-hidden="true" className="mt-[0.75em] h-px w-4 shrink-0 bg-red" />
              {takeaway}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

type CodeViewProps = { code: string; language: Language; caption: string; copyLabel: string };

function CodeView({ code, language, caption, copyLabel }: CodeViewProps) {
  return (
    <>
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line py-1 pr-2 pl-4">
        <p className="min-w-0 text-[0.8125rem] leading-snug text-ink-2">{caption}</p>
        <CopyButton text={code} label={copyLabel} />
      </div>
      <pre
        data-lenis-prevent
        tabIndex={0}
        className="min-h-0 flex-1 overflow-auto bg-inset p-4 font-mono text-[0.8125rem] leading-5 text-ink-2 -outline-offset-2"
      >
        <code>
          <Highlighted code={code} language={language} />
        </code>
      </pre>
    </>
  );
}

const TABS = [
  { id: "impact", label: "System Impact" },
  { id: "nest", label: "TypeScript / NestJS" },
  { id: "ddl", label: "Postgres DDL" },
] as const;

type OutputTabsProps = { scenarioId: ScenarioId; report: RunReport | null; running: boolean; className?: string };

export function OutputTabs({ scenarioId, report, running, className }: OutputTabsProps) {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("impact");
  const nestCode = useMemo(() => buildNestCode(scenarioId), [scenarioId]);

  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const index = TABS.findIndex(({ id }) => id === tab);
    const next = TABS[(index + step + TABS.length) % TABS.length].id;
    setTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  };

  return (
    <section
      className={cn("flex min-w-0 flex-col bg-bg", tab !== "impact" && "h-[44rem] @min-[72rem]/playground:h-auto", className)}
    >
      <div
        role="tablist"
        aria-label="Output"
        onKeyDown={onKeyDown}
        className="flex min-h-12 shrink-0 overflow-x-auto border-b border-line px-1"
      >
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            id={`tab-${id}`}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-controls="output-panel"
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
            className={cn(
              "shrink-0 border-b-2 px-2 text-[0.8125rem] font-semibold tracking-tight whitespace-nowrap transition-colors -outline-offset-2",
              tab === id ? "border-red text-ink" : "border-transparent text-ink-2 hover:text-ink",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        id="output-panel"
        role="tabpanel"
        aria-labelledby={`tab-${tab}`}
        data-lenis-prevent
        className="flex min-h-0 flex-1 flex-col overflow-y-auto"
      >
        {tab === "impact" && <ImpactView report={report} running={running} />}
        {tab === "nest" && (
          <CodeView
            key={scenarioId}
            code={nestCode}
            language="ts"
            caption={NEST_NOTES[scenarioId]}
            copyLabel="Copy code"
          />
        )}
        {tab === "ddl" && (
          <CodeView
            code={POSTGRES_DDL}
            language="sql"
            caption="Tables, indexes and the ledger transaction."
            copyLabel="Copy SQL"
          />
        )}
      </div>
    </section>
  );
}
