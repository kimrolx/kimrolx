import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { IconType } from "react-icons";
import { FiCheck, FiCopy, FiX } from "react-icons/fi";
import { cn } from "@/lib/utils";
import { tokenize, type Language } from "./tokenize";

type PanelProps = { title: string; icon: IconType; action?: ReactNode; className?: string; children: ReactNode };

export function Panel({ title, icon: Icon, action, className, children }: PanelProps) {
  return (
    <section className={cn("flex min-w-0 flex-col bg-bg", className)}>
      <header className="flex min-h-12 shrink-0 items-center justify-between gap-2 border-b border-line px-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold tracking-tight whitespace-nowrap text-ink">
          <Icon aria-hidden="true" className="size-4 text-ink-3" />
          {title}
        </h3>
        {action}
      </header>
      {children}
    </section>
  );
}

type TextButtonProps = { onClick: () => void; disabled?: boolean; children: ReactNode };

export function TextButton({ onClick, disabled, children }: TextButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex min-h-11 items-center gap-2 px-2 text-[0.8125rem] font-semibold tracking-tight whitespace-nowrap text-ink-2 transition-colors hover:text-red-ink disabled:pointer-events-none disabled:opacity-50"
    >
      {children}
    </button>
  );
}

type SwitchProps = {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (next: boolean) => void;
};

export function Switch({ label, hint, checked, onChange }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="group flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left -outline-offset-2"
    >
      <span className="min-w-0">
        <span className="block text-sm leading-snug font-medium text-ink transition-colors group-hover:text-red-ink">
          {label}
        </span>
        <span className="block text-[0.8125rem] leading-snug text-ink-2">{hint}</span>
      </span>
      <span
        className={cn(
          "flex h-5 w-9 shrink-0 rounded-sm border p-0.5 transition-colors",
          checked ? "border-ink bg-ink" : "border-line-3",
        )}
      >
        <span
          className={cn(
            "h-full w-3.5 rounded-[1px] transition-transform",
            checked ? "translate-x-4 bg-bg" : "bg-ink-3",
          )}
        />
      </span>
    </button>
  );
}

export function Highlighted({ code, language }: { code: string; language: Language }) {
  const tokens = useMemo(() => tokenize(code, language), [code, language]);
  return (
    <>
      {tokens.map((token, i) =>
        token.className ? (
          <span key={i} className={token.className}>
            {token.text}
          </span>
        ) : (
          token.text
        ),
      )}
    </>
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

const COPY_STATES = {
  idle: { icon: FiCopy, text: null },
  copied: { icon: FiCheck, text: "Copied" },
  failed: { icon: FiX, text: "Copy blocked" },
} as const;

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [result, setResult] = useState<keyof typeof COPY_STATES>("idle");

  useEffect(() => {
    if (result === "idle") return;
    const timer = setTimeout(() => setResult("idle"), 1_800);
    return () => clearTimeout(timer);
  }, [result]);

  const { icon: Icon, text: message } = COPY_STATES[result];
  return (
    <TextButton onClick={async () => setResult((await copyText(text)) ? "copied" : "failed")}>
      <Icon aria-hidden="true" className="size-4" />
      <span aria-live="polite">{message ?? label}</span>
    </TextButton>
  );
}
