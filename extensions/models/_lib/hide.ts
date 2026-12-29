/**
 * What is hidden in what `run` stores, logs or throws (793-2 A). Each hidden
 * part is replaced by `(hidden: KIND)`; in a reply, each is also listed with
 * its line, and everything else in the reply is kept exactly as received.
 *
 * A reply is read as received. Inside each quoted string that is valid JSON,
 * the rules run on the string's decoded text, and each match is mapped back to
 * the escapes it came from, so a value after `\n` or `\u0001` is found and
 * the JSON stays valid; anywhere else, and in plain text, they run on the text
 * itself, where a backslash ends a word like any other sign. An author value
 * (`"username"` or `"displayName"`) is hidden whole, first. Where two rules
 * overlap, the rule listed first wins. A value or word shorter than three
 * characters is never hidden, so a HOME of `/` hides nothing. A name, collective
 * or name part the person typed is left as typed wherever it stands, even when
 * it holds an account word, the computer's name, or looks like a token or a
 * home folder, so no marker stands in for any part of a typed name; only a
 * sign-in value known to the run, and an author value, are hidden inside one.
 * Each whole typed name is set aside before the other rules run, so no match
 * starts inside it whatever sign follows, unless it is only the start of a
 * longer name or an address; a value made of separately typed words
 * is still hidden. A home folder's name ends at a slash, space, quote,
 * backslash, backtick, bracket or one of `, ; : # ?`.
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
 * The start of a word: not after a letter or digit (so `_` and `-` end a word
 * too). In text that could not be decoded, also just after an escape such as
 * `\n` or `\u0001`, which is not part of the word, and after a URL escape such as `%40`.
 */
const START = String
  .raw`(?:(?<![A-Za-z0-9])|(?<=\\[nrtbf])|(?<=\\u[0-9A-Fa-f]{4})|(?<=%[0-9A-Fa-f]{2}))`;
/** The end of a word: no letter or digit next. */
const END = "(?![A-Za-z0-9])";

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
  /**
   * Hidden even inside a typed name: a sign-in value known to this run, and
   * author values, which are all hidden and so say nothing of the account.
   */
  always?: boolean;
}

function wordRule(kind: HideKind, words: string[], flags = "gi"): Rule | null {
  const ws = literals(words);
  if (ws.length === 0) return null;
  return {
    kind,
    re: new RegExp(
      `${START}(?:${
        ws.map((w) => escape(w).replace(/ +/g, String.raw`\s+`)).join("|")
      })${END}`,
      flags,
    ),
  };
}

function literalRule(kind: HideKind, values: string[]): Rule | null {
  const vs = literals(values);
  if (vs.length === 0) return null;
  return {
    kind,
    re: new RegExp(vs.map(escape).join("|"), "g"),
    always: kind === "secret",
  };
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
        /\/Users\/(?!\$)[^\/\s"'\\`()\[\]<>,;:#?]+|\/home\/(?!\$)[^\/\s"'\\`()\[\]<>,;:#?]+|[A-Za-z]:\\\\?Users\\\\?[^\\\s"']+/g,
    },
    {
      kind: "secret",
      re: new RegExp(
        START +
          String
            .raw`(?:Bearer\s+[^\s"'\\<>]{8,}|swamp_[A-Za-z0-9_]{8,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})`,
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
        /(?<![\p{L}\p{M}\p{N}._%+-])[\p{L}\p{M}\p{N}._%+-]+(?:@|%40)[\p{L}\p{M}\p{N}-]+(?:\.[\p{L}\p{M}\p{N}-]+)*\.\p{L}[\p{L}\p{M}]+(?![\p{L}\p{M}\p{N}])/gu,
    },
    wordRule("account", account),
    wordRule("computer-name", cfg.hostnames),
  ].filter((r): r is Rule => r !== null);

  // Where the person's own typed names and words stand, kept as typed:
  // nothing inside one is hidden there but a known sign-in value, so the
  // record never shows which part of a typed name is the account's, or reads
  // as a token or a path.
  const kept = literals(cfg.keepWords);
  const keepRe = kept.length === 0
    ? null
    : new RegExp(kept.map(escape).join("|"), "gi");
  // Each whole typed name (`@collective/name`) is set aside before any rule
  // but a known sign-in value runs, so no match can start inside one,
  // whatever sign stands after it. It is set aside only where it ends: not
  // where a letter, digit, _ or -, a dot or slash and a letter or digit, or
  // an @ without a version follow, which make it part of a longer name or
  // an address.
  const whole = literals(cfg.keepWords.filter((w) => w.includes("/")));
  const wholeRe = whole.length === 0 ? null : new RegExp(
    `(?:${whole.map(escape).join("|")})${String
      .raw`(?![\p{L}\p{M}\p{N}_-]|[./][\p{L}\p{M}\p{N}]|(?:@|%40)(?![0-9]))`}`,
    "giu",
  );
  const setAside = (text: string): string =>
    wholeRe === null
      ? text
      : text.replace(wholeRe, (m) => "\u0000".repeat(m.length));
  const typedIn = (text: string): Array<{ start: number; end: number }> =>
    keepRe === null ? [] : [...text.matchAll(keepRe)].map((m) => ({
      start: m.index!,
      end: m.index! + m[0].length,
    }));

  /** Matches of every rule in one piece of text, the first rule winning. */
  const spans = (text: string, list: Rule[] = rules): Span[] => {
    const all: Array<Span & { rank: number; always: boolean }> = [];
    const aside = setAside(text);
    const names = wholeRe === null ? [] : [...text.matchAll(wholeRe)].map(
      (m) => ({ start: m.index!, end: m.index! + m[0].length }),
    );
    // A match in the text itself that starts inside a set-aside name still
    // counts where it runs on past it into letters or digits of its own, as
    // an account name whose first word is the typed name's last part.
    const runsOn = (start: number, end: number) =>
      names.some((n) =>
        n.start <= start && start < n.end && end > n.end &&
        /[\p{L}\p{N}]/u.test(text.slice(n.end, end))
      );
    list.forEach((rule, rank) => {
      const found = (src: string, keep: (a: number, b: number) => boolean) => {
        rule.re.lastIndex = 0;
        const out: Array<[number, number]> = [];
        for (const m of src.matchAll(rule.re)) {
          let start = m.index!;
          let part = m[0];
          if (rule.group) {
            for (let g = 1; g < rule.group; g++) start += (m[g] ?? "").length;
            part = m[rule.group] ?? "";
          }
          if (part.length > 0 && keep(start, start + part.length)) {
            out.push([start, start + part.length]);
          }
        }
        return out;
      };
      const hits = rule.always ? found(text, () => true) : [
        ...found(aside, () => true),
        ...(names.length === 0 ? [] : found(text, runsOn)),
      ];
      for (const [start, end] of hits) {
        all.push({
          start,
          end,
          kind: rule.kind,
          rank,
          always: rule.always === true,
        });
      }
    });
    all.sort((a, b) => a.rank - b.rank || a.start - b.start);
    const typed = typedIn(text);
    // A match is dropped where it starts inside one typed name and stays in
    // it, or runs past its end only by signs, or by @ and a version.
    const spill = /^(?:(?:@|%40)[0-9][0-9.]*)?[^\p{L}\p{N}]*$/u;
    return keepFirst(
      all.filter((s) =>
        s.always ||
        !typed.some((t) =>
          t.start <= s.start && s.start < t.end &&
          spill.test(text.slice(t.end, s.end))
        )
      ).map(({ start, end, kind }) => ({ start, end, kind })),
    );
  };

  /** Matches in a reply, each quoted JSON string read decoded. */
  const replySpans = (text: string): Span[] => {
    const found: Span[] = spans(text, [AUTHOR]);
    let at = 0;
    const plain = (from: number, to: number) => {
      for (const s of spans(text.slice(from, to))) {
        found.push({ ...s, start: s.start + from, end: s.end + from });
      }
    };
    for (const m of text.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) {
      const from = m.index! + 1;
      plain(at, m.index!);
      const d = decode(m[1]);
      if (d === null) plain(from, from + m[1].length);
      else {
        for (const s of spans(d.text)) {
          found.push({
            ...s,
            start: from + d.starts[s.start],
            end: from + d.ends[s.end - 1],
          });
        }
      }
      at = from + m[1].length;
    }
    plain(at, text.length);
    return keepFirst(found).sort((a, b) => a.start - b.start);
  };

  const replace = (text: string, found: Span[]) => {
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

  return {
    hide: (text) => replace(text, replySpans(text)),
    hideText: (text) =>
      replace(text, spans(text).sort((a, b) => a.start - b.start)).text,
  };
}

/** An author value, hidden whole whatever it holds. */
const AUTHOR: Rule = {
  kind: "author",
  re: /("(?:username|displayName)"\s*:\s*")((?:[^"\\]|\\.)+)(")/g,
  group: 2,
  always: true,
};

/** Keeps each span that overlaps none kept before it. */
function keepFirst(all: Span[]): Span[] {
  const kept: Span[] = [];
  for (const s of all) {
    if (kept.some((k) => s.start < k.end && k.start < s.end)) continue;
    kept.push(s);
  }
  return kept;
}

const SIMPLE: Record<string, string> = {
  '"': '"',
  "\\": "\\",
  "/": "/",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
};

/**
 * Decodes the inside of a JSON string, with where each decoded character's
 * escape starts and ends in it; null when it isn't valid JSON.
 */
function decode(
  raw: string,
): { text: string; starts: number[]; ends: number[] } | null {
  let text = "";
  const starts: number[] = [];
  const ends: number[] = [];
  for (let i = 0; i < raw.length;) {
    let ch = raw[i];
    let len = 1;
    if (ch === "\\") {
      const next = raw[i + 1];
      const hex = raw.slice(i + 2, i + 6);
      if (next in SIMPLE) [ch, len] = [SIMPLE[next], 2];
      else if (next === "u" && /^[0-9A-Fa-f]{4}$/.test(hex)) {
        [ch, len] = [String.fromCharCode(parseInt(hex, 16)), 6];
      } else return null;
    } else if (ch < " ") return null;
    text += ch;
    starts.push(i);
    ends.push(i + len);
    i += len;
  }
  return { text, starts, ends };
}
