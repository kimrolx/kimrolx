import type { IconType } from "react-icons";
import {
  FiAlertTriangle,
  FiCode,
  FiFileText,
  FiGitBranch,
  FiKey,
  FiLoader,
  FiRefreshCw,
  FiRepeat,
  FiSend,
  FiShield,
  FiZap,
} from "react-icons/fi";
import { Button } from "@/components/base-components/button";
import { cn } from "@/lib/utils";
import { SCENARIOS, toJson } from "./scenarios";
import type { ScenarioId, Toggles } from "./types";
import { Highlighted, Panel, Switch, TextButton } from "./ui";

const SCENARIO_ICONS: Record<ScenarioId, IconType> = {
  ledger: FiFileText,
  duplicate: FiRepeat,
  ratelimit: FiZap,
  hmac: FiShield,
  outbox: FiGitBranch,
};

type ToolbarProps = {
  scenarioId: ScenarioId;
  running: boolean;
  canSend: boolean;
  onPreset: (id: ScenarioId) => void;
  onSend: () => void;
  onReset: () => void;
};

export function Toolbar({ scenarioId, running, canSend, onPreset, onSend, onReset }: ToolbarProps) {
  const SendIcon = running ? FiLoader : FiSend;
  return (
    <div className="flex flex-col gap-3 bg-bg p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <span className="label text-ink-3">Simulation mode</span>
        <div className="flex items-center gap-3">
          <TextButton onClick={onReset}>
            <FiRefreshCw aria-hidden="true" className="size-4" />
            Reset state
          </TextButton>
          <Button
            onClick={onSend}
            disabled={running || !canSend}
            className="min-h-11 focus-visible:outline-solid"
          >
            <SendIcon aria-hidden="true" className={cn("size-4", running && "motion-safe:animate-spin")} />
            Send webhook
          </Button>
        </div>
      </div>
      <div role="group" aria-label="Scenario presets" className="flex flex-wrap gap-2">
        {SCENARIOS.map(({ id, label }) => {
          const Icon = SCENARIO_ICONS[id];
          const active = id === scenarioId;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              disabled={running}
              onClick={() => onPreset(id)}
              className={cn(
                "inline-flex min-h-11 items-center gap-2 rounded-sm border px-3 text-[0.8125rem] font-medium transition-colors disabled:pointer-events-none",
                active
                  ? "border-red text-ink"
                  : "border-line text-ink-2 hover:border-red hover:text-red-ink disabled:opacity-50",
              )}
            >
              <Icon aria-hidden="true" className="size-4" />
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const EDITOR_TEXT = "font-mono text-[0.8125rem] leading-5 whitespace-pre max-sm:text-base max-sm:leading-6";

type PayloadEditorProps = {
  value: string;
  error: string | null;
  onChange: (next: string) => void;
  onNewId: () => void;
};

export function PayloadEditor({ value, error, onChange, onNewId }: PayloadEditorProps) {
  return (
    <Panel
      title="Payload"
      icon={FiCode}
      action={
        <div className="-mr-2 flex">
          <TextButton onClick={onNewId} disabled={error !== null}>
            New ID
          </TextButton>
          <TextButton onClick={() => onChange(toJson(JSON.parse(value)))} disabled={error !== null}>
            Format JSON
          </TextButton>
        </div>
      }
    >
      <div data-lenis-prevent className="max-h-80 overflow-auto bg-inset">
        {/* The highlighted copy sizes the box; the textarea sits exactly on top of it. */}
        <div className="relative w-max min-w-full">
          <pre aria-hidden="true" className={cn("p-4 text-ink-2", EDITOR_TEXT)}>
            <Highlighted code={`${value}\n`} language="json" />
          </pre>
          <textarea
            aria-label="Webhook JSON payload"
            aria-invalid={error !== null}
            aria-describedby="webhook-payload-error"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={cn(
              "absolute inset-0 size-full resize-none overflow-hidden bg-transparent p-4 text-transparent caret-red -outline-offset-2",
              EDITOR_TEXT,
            )}
          />
        </div>
      </div>
      <p
        id="webhook-payload-error"
        role="status"
        className={cn("text-xs text-red-ink", error && "border-t border-line px-4 py-2")}
      >
        {error && `Error: ${error}`}
      </p>
    </Panel>
  );
}

export function HeadersPreview({ headers }: { headers: [name: string, value: string][] }) {
  return (
    <Panel title="HTTP headers" icon={FiKey}>
      <dl className="space-y-2 p-4 font-mono text-[0.8125rem] leading-5">
        {headers.map(([name, value]) => (
          <div key={name}>
            <dt className="text-ink-3">{name}</dt>
            <dd className="truncate text-ink" title={value}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

const TOGGLE_FIELDS: { key: keyof Toggles; label: string; hint: string }[] = [
  { key: "validHmac", label: "Valid HMAC signature", hint: "Off signs with the wrong secret" },
  { key: "enforceIdempotency", label: "Enforce idempotency key", hint: "Off lets repeats credit twice" },
  { key: "rateLimit", label: "Simulate 429 rate limit", hint: "Rejects calls, then recovers" },
  { key: "timeout", label: "Simulate 504 timeout", hint: "First call times out" },
];

export function ChaosControls({ toggles, onChange }: { toggles: Toggles; onChange: (next: Toggles) => void }) {
  return (
    <Panel title="Chaos and reliability" icon={FiAlertTriangle}>
      <div className="divide-y divide-line py-1">
        {TOGGLE_FIELDS.map(({ key, label, hint }) => (
          <Switch
            key={key}
            label={label}
            hint={hint}
            checked={toggles[key]}
            onChange={(next) => onChange({ ...toggles, [key]: next })}
          />
        ))}
      </div>
      <p className="border-t border-line px-4 py-3 text-[0.8125rem] leading-snug text-ink-2">
        Turn on both 429 and 504 for a full outage that ends in the DLQ.
      </p>
    </Panel>
  );
}
