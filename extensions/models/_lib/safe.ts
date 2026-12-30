/**
 * What may be stored, shown, logged or thrown (ADR 0005): no text from a
 * reply, only values of a few known-safe kinds.
 *
 * - an extension name matching the registry's pattern, else `(other name)`;
 * - a CalVer version, else `(other name)`;
 * - a number, `true` or `false`, or `null`;
 * - a value from one of the fixed lists below;
 * - the person's own input, already held to those patterns by the parser;
 * - the run's time, and summary lines made by the templates here.
 *
 * `assertSafe` checks a whole result against these before anything is logged,
 * returned or written; its message never holds the value it refused.
 *
 * @module
 */
import { VERSION } from "./names.ts";
import type { FailureKind } from "./summary.ts";

/** Stored for a name or version that doesn't match the registry's pattern. */
export const OTHER_NAME = "(other name)";

/** Each lookup's outcome (spec version 2). */
export const OUTCOMES = [
  "found",
  "not found",
  "denied",
  "yanked",
  "deprecated",
  "error",
] as const;
/** A lookup's outcome. */
export type Outcome = typeof OUTCOMES[number];

/** A failed lookup's error category (spec version 2). */
export const ERRORS = [
  "not found",
  "denied",
  "network",
  "timeout",
  "other",
] as const;
/** A failed lookup's error category. */
export type ErrorCategory = typeof ERRORS[number];

/** An answer; `unknown` is where no lookup for that caller answers it. */
export const ANSWERS = ["yes", "no", "unknown"] as const;
/** The two kinds of caller. */
export const CALLERS = ["signed-in", "signed-out"] as const;
/** The kinds of lookup. */
export const KINDS = [
  "search",
  "info",
  "versions",
  "version",
  "pull-check",
] as const;

/** The registry both halves ask, the one URL stored. */
export const REGISTRY_URL = "https://swamp-club.com";

const NAME_BODY = "@[a-z0-9][a-z0-9_-]*(?:/[a-z0-9][a-z0-9._-]*)+";
const NAME = new RegExp(`^${NAME_BODY}$`);
/** A name with no part that is only dots. */
const validName = (s: string) =>
  NAME.test(s) && !s.split("/").slice(1).some((p) => /^\.+$/.test(p));

/** The name if it matches the registry's pattern, else `(other name)`. */
export function safeName(s: string): string {
  return validName(s) ? s : OTHER_NAME;
}

/** The version if it is CalVer, else `(other name)`. */
export function safeVersion(s: string): string {
  return VERSION.test(s) ? s : OTHER_NAME;
}

/** Which of the five categories a failure kind is. */
export function categoryOf(kind: FailureKind): ErrorCategory {
  switch (kind) {
    case "not-signed-in":
    case "denied":
      return "denied";
    case "timeout":
      return "timeout";
    case "unreachable":
      return "network";
    case "not-found":
      return "not found";
    default:
      return "other";
  }
}

type Answer = typeof ANSWERS[number];
interface Three {
  listed: Answer;
  readable: Answer;
  pullable: Answer;
}
interface Two {
  listed: Answer;
  readable: Answer;
}

const yankWord = (a: Answer) =>
  a === "yes" ? "yanked" : a === "no" ? "not yanked" : "yank unknown";
const deprecatedWord = (a: Answer) =>
  a === "yes"
    ? "deprecated"
    : a === "no"
    ? "not deprecated"
    : "deprecation unknown";

/** One summary line for a version. */
export function versionLine(
  name: string,
  v: {
    version: string;
    yanked: Answer;
    deprecated: Answer;
    signedIn: Three;
    signedOut: Three;
  },
): string {
  return `${safeName(name)} ${
    v.version === OTHER_NAME ? OTHER_NAME : safeVersion(v.version)
  } ${yankWord(v.yanked)}, ${
    deprecatedWord(v.deprecated)
  }: signed in listed ${v.signedIn.listed}, readable ${v.signedIn.readable}, pullable ${v.signedIn.pullable}; signed out listed ${v.signedOut.listed}, readable ${v.signedOut.readable}, pullable ${v.signedOut.pullable}.`;
}

/** The summary line for an extension with no versions found. */
export function extensionLine(
  name: string,
  e: { yanked: Answer; deprecated: Answer; signedIn: Two; signedOut: Two },
): string {
  return `${safeName(name)}: no versions found, ${yankWord(e.yanked)}, ${
    deprecatedWord(e.deprecated)
  }; signed in listed ${e.signedIn.listed}, readable ${e.signedIn.readable}; signed out listed ${e.signedOut.listed}, readable ${e.signedOut.readable}.`;
}

const A = "(?:yes|no|unknown)";
const VER = "(?:[0-9]{4}\\.[0-9]{2}\\.[0-9]{2}\\.[0-9]+|\\(other name\\))";
const Y = "(?:yanked|not yanked|yank unknown)";
const D = "(?:deprecated|not deprecated|deprecation unknown)";
const VERSION_LINE = new RegExp(
  `^(${NAME_BODY}) ${VER} ${Y}, ${D}: signed in listed ${A}, readable ${A}, pullable ${A}; signed out listed ${A}, readable ${A}, pullable ${A}\\.$`,
);
const EXTENSION_LINE = new RegExp(
  `^(${NAME_BODY}): no versions found, ${Y}, ${D}; signed in listed ${A}, readable ${A}; signed out listed ${A}, readable ${A}\\.$`,
);
const ITEM = new RegExp(
  `^${NAME_BODY}(?:@[0-9]{4}\\.[0-9]{2}\\.[0-9]{2}\\.[0-9]+)?$`,
);
const RAN_AT =
  /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,3})?Z$/;
const KEY = /^[A-Za-z]+$/;

const FIXED = new Set<string>([
  OTHER_NAME,
  REGISTRY_URL,
  ...OUTCOMES,
  ...ERRORS,
  ...ANSWERS,
  ...CALLERS,
  ...KINDS,
]);

/** A value the guard refused. Its message never holds the value. */
export class UnsafeValueError extends Error {
  /** @param where the path of the refused value, made of the result's own keys */
  constructor(where: string) {
    super(
      `registry-exposure refused to store or show a value at ${where}: it is not a name, version, number, yes or no, or a value from a fixed list. Nothing was stored.`,
    );
    this.name = "UnsafeValueError";
  }
}

/** Whether one string is of a safe kind; `path` is where it is. */
function safeString(s: string, path: string[]): boolean {
  if (FIXED.has(s)) return true;
  if (validName(s) || VERSION.test(s)) return true;
  const key = path[path.length - 1];
  if (key === "ranAt") return RAN_AT.test(s);
  if (key === "extensions" && path[path.length - 2] === "args") {
    const items = s.split(/[\s,]+/).filter((x) => x !== "");
    return /^[\s,@a-z0-9._/-]*$/.test(s) &&
      items.every((x) => ITEM.test(x) && validName(x.replace(/@[0-9.]+$/, "")));
  }
  if (path[path.length - 2] === "summary") {
    const m = VERSION_LINE.exec(s) ?? EXTENSION_LINE.exec(s);
    return m !== null && validName(m[1]);
  }
  return false;
}

/**
 * Throws an `UnsafeValueError` unless every string in `value` is of a safe
 * kind and every key is a plain word. Run it on the whole result before any
 * of it is logged, returned or written.
 */
export function assertSafe(value: unknown, path: string[] = []): void {
  const where = () => path.length === 0 ? "the top" : path.join(".");
  if (
    value === null || typeof value === "number" || typeof value === "boolean"
  ) {
    if (typeof value === "number" && !Number.isFinite(value)) {
      throw new UnsafeValueError(where());
    }
    return;
  }
  if (typeof value === "string") {
    if (!safeString(value, path)) throw new UnsafeValueError(where());
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => assertSafe(v, [...path, String(i)]));
    return;
  }
  if (typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (!KEY.test(k)) throw new UnsafeValueError(where());
      assertSafe(v, [...path, k]);
    }
    return;
  }
  throw new UnsafeValueError(where());
}
