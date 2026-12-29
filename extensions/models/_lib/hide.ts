/**
 * What is hidden in what `run` stores, logs or throws (793-2 A). Each hidden
 * part is replaced by `(hidden: KIND)`; in a reply, each is also listed with
 * its line, and everything else in the reply is kept exactly as received.
 *
 * Matches are found on the text as received, every rule at once; where two
 * overlap, the rule listed first wins; the author rule is first, so an author
 * value is hidden whole. A word may start just after a JSON escape such as
 * `\n`, as in a description of several lines. A value or word shorter than three
 * characters is never hidden, so a HOME of `/` hides nothing. An account word
 * the person typed as a collective or a name part is left as typed, so no
 * marker stands in for a typed name.
 *
 * @module
 */

/** The kinds of hidden part. */
export type HideKind =
  | "secret"
  | "signature"
  | "email"
  | "author"
  | "account"
  | "temporary-folder"
  | "home-folder"
  | "computer-name";

/** One hidden part of a reply. */
export interface HiddenAt {
  /** The line of the reply it was on, counted from 1. */
  line: number;
  /** What it was. */
  kind: HideKind;
}

/** What to hide, besides what every run hides by its shape. */
export interface HideConfig {
  /** Sign-in values known to this run (an API key, a sign-in token). */
  secrets: string[];
  /** The signed-in account's own names: username, name and email. */
  accountWords: string[];
  /** Collectives and name parts the person typed, never hidden as account words. */
  keepWords: string[];
  /** The home folder. */
  homes: string[];
  /** The throwaway folder and the temporary folder. */
  tempDirs: string[];
  /** This computer's name, in full and before its first dot. */
  hostnames: string[];
}

/** Hides one text. */
export interface Hider {
  /** Hides a reply and lists each hidden part with its line. */
  hide(text: string): { text: string; hidden: HiddenAt[] };
  /** Hides a string, without the list. */
  hideText(text: string): string;
}

interface Span {
  start: number;
  end: number;
  kind: HideKind;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const MIN = 3;

/**
 * The start of a word: not after a letter, digit or `_`, or just after a JSON
 * escape such as `\n`, `\t`, `\\` or `\"`, which is not part of the word.
 */
const START = String
  .raw`(?:(?<![A-Za-z0-9_\\])|(?<=\\[nrtbf\\/"])|(?<=\\u[0-9A-Fa-f]{4}))`;

/** Literal values, as they are and as JSON writes them inside a string. */
function literals(values: string[]): string[] {
  const out = new Set<string>();
  for (const raw of values) {
    for (const v of raw.split(/\r?\n/)) {
      const t = v.trim();
      if (t.length < MIN) continue;
      out.add(t);
      const j = JSON.stringify(t).slice(1, -1);
      if (j !== t) out.add(j);
    }
  }
  return [...out].sort((a, b) => b.length - a.length);
}

/** A rule: a pattern, and which of its groups is the hidden part. */
interface Rule {
  kind: HideKind;
  re: RegExp;
  group?: number;
}

function wordRule(kind: HideKind, words: string[], flags = "gi"): Rule | null {
  const ws = literals(words);
  if (ws.length === 0) return null;
  return {
    kind,
    re: new RegExp(
      `${START}(?:${ws.map(escape).join("|")})(?![A-Za-z0-9_])`,
      flags,
    ),
  };
}

function literalRule(kind: HideKind, values: string[]): Rule | null {
  const vs = literals(values);
  if (vs.length === 0) return null;
  return { kind, re: new RegExp(vs.map(escape).join("|"), "g") };
}

/** Makes a hider for one run. */
export function makeHider(cfg: HideConfig): Hider {
  const keep = new Set(cfg.keepWords.map((w) => w.toLowerCase()));
  const account = cfg.accountWords.filter((w) =>
    !keep.has(w.trim().toLowerCase())
  );
  const dirs = cfg.tempDirs.flatMap((d) => {
    const t = d.replace(/\/+$/, "");
    return t.startsWith("/var/") ? [t, `/private${t}`] : [t];
  });
  const rules: Rule[] = [
    // First: an author value is hidden whole, whatever else it holds.
    {
      kind: "author",
      re: /("(?:username|displayName)"\s*:\s*")((?:[^"\\]|\\.)+)(")/g,
      group: 2,
    },
    literalRule("secret", cfg.secrets),
    literalRule("temporary-folder", dirs),
    {
      kind: "temporary-folder",
      re: /(?:\/private)?\/var\/folders\/[^\s"'\\]+/g,
    },
    literalRule("home-folder", cfg.homes),
    {
      kind: "home-folder",
      re:
        /\/Users\/[^\/\s"'\\]+|\/home\/[^\/\s"'\\]+|[A-Za-z]:\\\\?Users\\\\?[^\\\s"']+/g,
    },
    {
      kind: "secret",
      re: new RegExp(
        START +
          String
            .raw`(?:Bearer\s+[A-Za-z0-9._~+\/=-]{8,}|swamp_[A-Za-z0-9_]{8,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})`,
        "g",
      ),
    },
    {
      kind: "signature",
      re:
        /([?&](?:X-Goog-Signature|X-Goog-Credential|Signature|sig|token|X-Amz-[A-Za-z-]+)=)([^&\s"'\\\])]+)/gi,
      group: 2,
    },
    {
      kind: "email",
      re:
        /(?:(?<![A-Za-z0-9._%+\\-])|(?<=\\[nrtbf\\/"]))[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?![A-Za-z0-9-])/g,
    },
    wordRule("account", account),
    wordRule("computer-name", cfg.hostnames),
  ].filter((r): r is Rule => r !== null);

  const spans = (text: string): Span[] => {
    const all: Array<Span & { rank: number }> = [];
    rules.forEach((rule, rank) => {
      rule.re.lastIndex = 0;
      for (const m of text.matchAll(rule.re)) {
        let start = m.index!;
        let part = m[0];
        if (rule.group) {
          for (let g = 1; g < rule.group; g++) start += (m[g] ?? "").length;
          part = m[rule.group] ?? "";
        }
        if (part.length === 0 || part.includes("\n")) continue;
        all.push({ start, end: start + part.length, kind: rule.kind, rank });
      }
    });
    all.sort((a, b) => a.rank - b.rank || a.start - b.start);
    const kept: Span[] = [];
    for (const s of all) {
      if (kept.some((k) => s.start < k.end && k.start < s.end)) continue;
      kept.push(s);
    }
    return kept.sort((a, b) => a.start - b.start);
  };

  const hide = (text: string) => {
    const found = spans(text);
    if (found.length === 0) return { text, hidden: [] };
    let out = "";
    let at = 0;
    let line = 1;
    let lineAt = 0;
    const hidden: HiddenAt[] = [];
    for (const s of found) {
      for (let i = lineAt; i < s.start; i++) if (text[i] === "\n") line++;
      lineAt = s.start;
      out += text.slice(at, s.start) + `(hidden: ${s.kind})`;
      at = s.end;
      hidden.push({ line, kind: s.kind });
    }
    return { text: out + text.slice(at), hidden };
  };

  return { hide, hideText: (text) => hide(text).text };
}
