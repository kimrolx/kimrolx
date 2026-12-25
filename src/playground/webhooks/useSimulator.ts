import { useCallback, useReducer, useRef } from "react";
import { createDatabase, runSimulation } from "./engine";
import { signBody } from "./hmac";
import { createInitialState, reducer } from "./reducer";
import { parseEvent, type Scenario } from "./scenarios";
import type { Toggles } from "./types";

/** Owns the reducer, the simulated database and the lifetime of the current run. */
export function useSimulator() {
  const [state, dispatch] = useReducer(reducer, undefined, createInitialState);
  const db = useRef(createDatabase());
  const controller = useRef<AbortController | null>(null);

  const run = useCallback(async (scenario: Scenario, rawBody: string, toggles: Toggles) => {
    const parsed = parseEvent(rawBody);
    if (!parsed.ok) return;
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    try {
      const report = await runSimulation({
        scenario,
        event: parsed.event,
        rawBody,
        signature: signBody(rawBody, toggles.validHmac),
        toggles,
        db: db.current,
        signal: current.signal,
        emit: dispatch,
      });
      dispatch({ type: "runFinished", report });
    } catch (error) {
      if (!current.signal.aborted) throw error;
    }
  }, []);

  const reset = useCallback(() => {
    controller.current?.abort();
    db.current = createDatabase();
    dispatch({ type: "reset" });
  }, []);

  return { state, run, reset };
}
