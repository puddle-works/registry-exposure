/**
 * How a reply becomes an answer: each lookup's reply is read, in memory only,
 * to classify it (an answer, the thing being absent, yanked, or a failure of a
 * fixed kind), and the per-version answers, each `yes`, `no` or `unknown`
 * (ADR 0004). No text of a reply is kept (ADR 0005): a caller takes from an
 * answer only the fields it needs and drops the rest.
 *
 * @module
 */
import type { WebReply } from "./signed_out.ts";
import type { SwampReply } from "./signed_in.ts";

/** An answer. `unknown` is where no lookup for that caller answers it. */
export type Answer = "yes" | "no" | "unknown";

/**
 * Why a lookup gave no answer. Each is stored only as one of the five
 * categories (`categoryOf` in safe.ts).
 */
export type FailureKind =
  | "not-signed-in"
  | "denied"
  | "not-found"
  | "no-swamp"
  | "whoami-failed"
  | "timeout"
  | "unreachable"
  | "rate-limited"
  | "server-error"
  | "failed";

/** The kinds of lookup. */
export type LookupKind =
  | "search"
  | "info"
  | "versions"
  | "version"
  | "pull-check";

/** What one reply says. The JSON of an answer is held in memory only. */
export type Reading =
  // deno-lint-ignore no-explicit-any
  | { state: "ok"; json: any }
  | { state: "absent" }
  | { state: "yanked" }
  | { state: "failure"; kind: FailureKind };

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Whether a 200 body has the field its lookup should have. */
function hasField(kind: LookupKind, j: unknown): boolean {
  if (!isObj(j)) return false;
  switch (kind) {
    case "search":
      return Array.isArray(j.extensions) && isObj(j.meta) &&
        typeof j.meta.total === "number";
    case "versions":
      return Array.isArray(j.versions) && isObj(j.meta) &&
        typeof j.meta.total === "number";
    case "info":
      return typeof j.name === "string";
    case "version":
      return isObj(j.version) && typeof j.version.version === "string";
    case "pull-check":
      return typeof j.checksum === "string";
  }
}

/** Reads a web reply. */
export function readWeb(kind: LookupKind, reply: WebReply): Reading {
  if ("error" in reply) return { state: "failure", kind: reply.error };
  const { status, body } = reply;
  if (status === 429) return { state: "failure", kind: "rate-limited" };
  if (status >= 500) return { state: "failure", kind: "server-error" };
  if (status === 401 || status === 403) {
    return { state: "failure", kind: "denied" };
  }
  if (status === 200) {
    const j = parse(body);
    return hasField(kind, j)
      ? { state: "ok", json: j }
      : { state: "failure", kind: "failed" };
  }
  if (status === 404) {
    return kind === "search"
      ? { state: "failure", kind: "not-found" }
      : { state: "absent" };
  }
  if (status === 410) {
    const j = parse(body);
    if (isObj(j) && /yanked/i.test(String(j.error ?? ""))) {
      return { state: "yanked" };
    }
    if (kind === "version" || kind === "pull-check") return { state: "absent" };
  }
  return { state: "failure", kind: "failed" };
}

function swampFailure(reply: SwampReply): FailureKind {
  if (reply.notFound) return "no-swamp";
  if (reply.timedOut) return "timeout";
  const text = `${reply.stderr}\n${reply.stdout}`;
  if (/auth_gate_blocked/.test(text)) return "not-signed-in";
  if (/HTTP 429/.test(text)) return "rate-limited";
  if (/HTTP 5\d\d/.test(text)) return "server-error";
  if (/HTTP 40[13]\b/.test(text)) return "denied";
  if (
    /Could not connect|fetch failed|error sending request|dns error|ECONNREFUSED|Network is unreachable/i
      .test(text)
  ) {
    return "unreachable";
  }
  return "failed";
}

/** Reads a swamp reply. */
export function readSwamp(kind: LookupKind, reply: SwampReply): Reading {
  if (reply.notFound || reply.timedOut) {
    return { state: "failure", kind: swampFailure(reply) };
  }
  if (reply.code === 0) {
    if (kind === "pull-check") return { state: "ok", json: null };
    const j = parse(reply.stdout);
    return hasField(kind, j)
      ? { state: "ok", json: j }
      : { state: "failure", kind: "failed" };
  }
  // swamp --json writes {"error": "..."}: read the message as text.
  const j = parse(reply.stderr);
  const err = isObj(j) && typeof j.error === "string" ? j.error : reply.stderr;
  // Yanked first: the publisher's reason follows, and may hold words that
  // would otherwise read as a failure. The reason itself is not read.
  if (
    (kind === "pull-check" || kind === "info") &&
    /HTTP 410\): (?:Version|Extension) has been yanked/.test(err)
  ) {
    return { state: "yanked" };
  }
  const f = swampFailure(reply);
  if (f !== "failed") return { state: "failure", kind: f };
  if (kind === "info" && /not found in the registry/.test(err)) {
    return { state: "absent" };
  }
  if (kind === "pull-check") {
    if (
      /HTTP 410|HTTP 404|not found in the registry|on no release channel/
        .test(err)
    ) {
      return { state: "absent" };
    }
  }
  return { state: "failure", kind: "failed" };
}

/**
 * Reads whoami: whether swamp is signed in, or why not. Nothing of the reply
 * is kept, not even the account's names.
 */
export function readWhoami(
  reply: SwampReply,
): { signedIn: true } | { kind: FailureKind } {
  if (reply.notFound) return { kind: "no-swamp" };
  if (
    /auth_gate_blocked|Not authenticated\. Run 'swamp auth login'/.test(
      `${reply.stderr}\n${reply.stdout}`,
    )
  ) {
    return { kind: "not-signed-in" };
  }
  if (reply.code !== 0 || reply.timedOut) return { kind: "whoami-failed" };
  const j = parse(reply.stdout);
  if (!isObj(j) || typeof j.username !== "string" || j.username.trim() === "") {
    return { kind: "whoami-failed" };
  }
  return { signedIn: true };
}

/** Newest first, comparing the numbers in each version. */
export function newestFirst(a: string, b: string): number {
  const pa = a.split(/[.+-]/);
  const pb = b.split(/[.+-]/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? "";
    const y = pb[i] ?? "";
    if (x === y) continue;
    const nx = Number(x);
    const ny = Number(y);
    if (x !== "" && y !== "" && !Number.isNaN(nx) && !Number.isNaN(ny)) {
      return ny - nx;
    }
    return y < x ? -1 : 1;
  }
  return 0;
}

/** `yes` for true, `no` for false, `unknown` for null. */
export const answer = (b: boolean | null): Answer =>
  b === null ? "unknown" : b ? "yes" : "no";
