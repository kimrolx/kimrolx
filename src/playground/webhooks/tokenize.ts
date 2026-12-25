export type Language = "json" | "ts" | "sql";

const KEYWORDS: Record<Language, RegExp> = {
  json: /^(true|false|null)$/,
  ts: /^(import|from|type|export|const|let|class|interface|extends|constructor|private|readonly|async|await|return|if|else|for|new|throw|try|catch|finally|function|this|super|as|void|string|number|boolean|unknown|undefined|true|false|instanceof|is)$/,
  sql: /^[A-Z]{2,}$|^(text|bigint|int|uuid|jsonb|timestamptz)$/,
};
const COMMENT: Record<Language, string> = { json: "(?!)", ts: "\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/", sql: "--[^\\n]*" };

type Token = { text: string; className?: string };

function classify([text, comment, string, number]: RegExpExecArray, language: Language, rest: string) {
  if (comment) return "text-ink-3";
  if (string) return language === "json" && /^\s*:/.test(rest) ? "text-ink" : "text-sim-ok";
  if (number) return "text-sim-wait";
  if (KEYWORDS[language].test(text) || text.startsWith("@")) return "text-ink";
}

export function tokenize(code: string, language: Language): Token[] {
  const pattern = new RegExp(
    `(${COMMENT[language]})|("(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\\\n]|\\\\.)*'|\`(?:[^\`\\\\]|\\\\[\\s\\S])*\`)|(\\b\\d[\\d_.]*\\b)|([A-Za-z_@][\\w]*)`,
    "g",
  );
  const tokens: Token[] = [];
  let cursor = 0;
  for (const match of code.matchAll(pattern)) {
    const [text] = match;
    if (match.index > cursor) tokens.push({ text: code.slice(cursor, match.index) });
    cursor = match.index + text.length;
    tokens.push({ text, className: classify(match, language, code.slice(cursor)) });
  }
  tokens.push({ text: code.slice(cursor) });
  return tokens;
}

