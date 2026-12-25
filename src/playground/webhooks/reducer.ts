import { HOME_ACCOUNT } from "./scenarios";
import type {
  Account,
  DeliveryRow,
  LedgerRow,
  LogLevel,
  LogLine,
  NodeCell,
  NodeId,
  NodeStatus,
  PipelineNode,
  RunReport,
  SyncStatus,
  Target,
  WebhookEvent,
} from "./types";

export interface SimState {
  running: boolean;
  nodes: Record<NodeId, PipelineNode>;
  accounts: Record<string, Account>;
  activeAccountId: string;
  ledger: LedgerRow[];
  deliveries: DeliveryRow[];
  sync: Partial<Record<Target, SyncStatus>>;
  logs: LogLine[];
  report: RunReport | null;
}

export type Action =
  | { type: "runStarted"; count: number; accountId: string }
  | { type: "node"; node: NodeId; index: number; status: NodeStatus; detail: string; latencyMs?: number }
  | { type: "log"; level: LogLevel; text: string }
  | { type: "delivery"; row: DeliveryRow }
  | { type: "sync"; target: Target; status: SyncStatus }
  | { type: "commit"; event: WebhookEvent; key: string; duplicate: boolean; stale: boolean }
  | { type: "runFinished"; report: RunReport }
  | { type: "reset" };

const MAX_LOG_LINES = 200;
const MAX_ROWS = 40;

const idleNodes = (count: number): Record<NodeId, PipelineNode> => {
  const idle = (): PipelineNode => ({
    cells: Array.from({ length: count }, () => ({ status: "pending", detail: "Waiting" })),
    latencyMs: null,
  });
  return { hmac: idle(), idempotency: idle(), queue: idle(), downstream: idle() };
};

const openAccount = (id: string, balanceCents = 0): Account => ({
  id,
  balanceCents,
  plan: "starter",
  seats: 5,
  workspaceId: null,
});

/** Account ids come from the payload editor, so "constructor" must not find an inherited member. */
const findOrOpenAccount = (accounts: SimState["accounts"], id: string): Account =>
  Object.hasOwn(accounts, id) ? accounts[id] : openAccount(id);

export const createInitialState = (): SimState => ({
  running: false,
  nodes: idleNodes(1),
  accounts: { [HOME_ACCOUNT]: openAccount(HOME_ACCOUNT, 25_000) },
  activeAccountId: HOME_ACCOUNT,
  ledger: [],
  deliveries: [],
  sync: {},
  logs: [],
  report: null,
});

function clockTime(date = new Date()): string {
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

function describeLedgerEntry(event: WebhookEvent, stale: boolean): string {
  if (event.type === "payment.succeeded") return "Credit";
  if (event.type === "workspace.provisioned") return `Workspace ${event.workspaceId ?? "created"}`;
  return stale ? "Older version, kept newer" : `Seats set to ${event.seats ?? "unchanged"}`;
}

export function reducer(state: SimState, action: Action): SimState {
  switch (action.type) {
    case "runStarted":
      return {
        ...state,
        running: true,
        nodes: idleNodes(action.count),
        sync: {},
        activeAccountId: action.accountId,
        accounts: {
          ...state.accounts,
          [action.accountId]: findOrOpenAccount(state.accounts, action.accountId),
        },
      };
    case "node": {
      const node = state.nodes[action.node];
      return {
        ...state,
        nodes: {
          ...state.nodes,
          [action.node]: {
            cells: node.cells.map((cell, i) =>
              i === action.index ? { status: action.status, detail: action.detail } : cell,
            ),
            latencyMs: action.latencyMs ?? node.latencyMs,
          },
        },
      };
    }
    case "log": {
      const key = (state.logs[state.logs.length - 1]?.key ?? 0) + 1;
      const line: LogLine = { key, time: clockTime(), level: action.level, text: action.text };
      return { ...state, logs: [...state.logs, line].slice(-MAX_LOG_LINES) };
    }
    case "delivery": {
      const exists = state.deliveries.some((row) => row.key === action.row.key);
      const deliveries = exists
        ? state.deliveries.map((row) => (row.key === action.row.key ? action.row : row))
        : [action.row, ...state.deliveries].slice(0, MAX_ROWS);
      return { ...state, deliveries };
    }
    case "sync":
      return { ...state, sync: { ...state.sync, [action.target]: action.status } };
    case "commit": {
      const { event, stale } = action;
      const account = state.accounts[event.accountId];
      const next: Account = {
        ...account,
        balanceCents: account.balanceCents + event.amountCents,
        plan: stale ? account.plan : event.plan ?? account.plan,
        seats: stale ? account.seats : event.seats ?? account.seats,
        workspaceId: event.workspaceId ?? account.workspaceId,
      };
      const row: LedgerRow = {
        key: action.key,
        accountId: event.accountId,
        webhookId: event.id,
        label: describeLedgerEntry(event, stale),
        amountCents: event.amountCents,
        duplicate: action.duplicate,
      };
      return {
        ...state,
        accounts: { ...state.accounts, [event.accountId]: next },
        ledger: [row, ...state.ledger].slice(0, MAX_ROWS),
      };
    }
    case "runFinished":
      return { ...state, running: false, report: action.report };
    case "reset":
      return createInitialState();
  }
}

export const activeLedger = (state: SimState): LedgerRow[] =>
  state.ledger.filter((row) => row.accountId === state.activeAccountId);

const STATUS_PRIORITY: readonly NodeStatus[] = [
  "processing",
  "retrying",
  "failed",
  "deduplicated",
  "bypassed",
  "success",
  "pending",
];

const rank = (cell: NodeCell) => STATUS_PRIORITY.indexOf(cell.status);

export const mostUrgentCell = (cells: NodeCell[]): NodeCell =>
  cells.reduce((best, cell) => (rank(cell) <= rank(best) ? cell : best));
