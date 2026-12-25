import { useCallback, useEffect, useMemo, useState } from "react";
import { ChaosControls, HeadersPreview, PayloadEditor, Toolbar } from "./Controls";
import { signBody } from "./hmac";
import { OutputTabs } from "./OutputTabs";
import { Pipeline } from "./Pipeline";
import { activeLedger } from "./reducer";
import { DEFAULT_TOGGLES, getScenario, isRecord, newEventId, parseEvent, toJson } from "./scenarios";
import { EventLog, KeysPanel, LedgerPanel } from "./StatePanels";
import type { ScenarioId } from "./types";
import { useSimulator } from "./useSimulator";

export function WebhookPlayground() {
  const { state, run, reset } = useSimulator();
  const [scenarioId, setScenarioId] = useState<ScenarioId>("ledger");
  const [toggles, setToggles] = useState(DEFAULT_TOGGLES);
  const [payload, setPayload] = useState(() => toJson(getScenario("ledger").payload(newEventId())));

  const loadPreset = useCallback(
    (id: ScenarioId) => {
      const scenario = getScenario(id);
      const body = toJson(scenario.payload(newEventId()));
      setScenarioId(id);
      setToggles(scenario.toggles);
      setPayload(body);
      void run(scenario, body, scenario.toggles);
    },
    [run],
  );

  useEffect(() => {
    loadPreset("ledger");
    return reset;
  }, [loadPreset, reset]);

  const parsed = useMemo(() => parseEvent(payload), [payload]);
  const signature = useMemo(() => signBody(payload, toggles.validHmac), [payload, toggles.validHmac]);

  const assignNewId = () => {
    const body: unknown = JSON.parse(payload);
    if (isRecord(body)) setPayload(toJson({ ...body, id: newEventId() }));
  };

  return (
    <div className="@container/playground">
      <div className="overflow-hidden rounded-sm border border-line-2">
        <Toolbar
          scenarioId={scenarioId}
          running={state.running}
          canSend={parsed.ok}
          onPreset={loadPreset}
          onSend={() => void run(getScenario(scenarioId), payload, toggles)}
          onReset={reset}
        />
        <div className="grid grid-cols-[minmax(0,1fr)] gap-px border-t border-line bg-line @min-[56rem]/playground:grid-cols-[280px_minmax(0,1fr)] @min-[72rem]/playground:h-[60rem] @min-[72rem]/playground:grid-cols-[272px_minmax(0,1fr)_332px]">
          <div
            data-lenis-prevent
            className="order-2 min-h-0 divide-y divide-line overflow-y-auto bg-bg @min-[56rem]/playground:order-1"
          >
            <PayloadEditor
              value={payload}
              error={parsed.ok ? null : parsed.error}
              onChange={setPayload}
              onNewId={assignNewId}
            />
            <HeadersPreview
              headers={[
                ["X-Webhook-Topic", parsed.ok ? parsed.event.type : "(fix the payload)"],
                ["X-Webhook-Id", parsed.ok ? parsed.event.id : "(fix the payload)"],
                ["X-Hmac-Sha256", signature],
              ]}
            />
            <ChaosControls toggles={toggles} onChange={setToggles} />
          </div>
          <div className="order-1 flex min-h-0 flex-col divide-y divide-line bg-bg @min-[56rem]/playground:order-2">
            <Pipeline nodes={state.nodes} />
            <div className="@container">
              <div className="grid grid-cols-[minmax(0,1fr)] gap-px bg-line @min-[34rem]:grid-cols-2">
                <LedgerPanel
                  account={state.accounts[state.activeAccountId]}
                  ledger={activeLedger(state)}
                  sync={state.sync}
                />
                <KeysPanel deliveries={state.deliveries} />
              </div>
            </div>
            <EventLog logs={state.logs} />
          </div>
          <OutputTabs
            className="order-3 min-h-0 @min-[56rem]/playground:col-span-2 @min-[72rem]/playground:col-span-1"
            scenarioId={scenarioId}
            report={state.report}
            running={state.running}
          />
        </div>
      </div>
    </div>
  );
}
