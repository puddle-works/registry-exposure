/**
 * Tests of what may be stored (ADR 0005): names and versions held to the
 * registry's patterns, the fixed lists, the error categories, the summary
 * lines and the guard that refuses any other string.
 *
 * Every value is made up.
 *
 * @module
 */
import { assertEquals, assertThrows } from "jsr:@std/assert@1.0.19";
import {
  assertSafe,
  categoryOf,
  ERRORS,
  extensionLine,
  OTHER_NAME,
  OUTCOMES,
  safeName,
  safeVersion,
  UnsafeValueError,
  versionLine,
} from "./_lib/safe.ts";

const EMAIL = ["someone", "example.com"].join("@");
const TOKEN = "ghp_" + "A".repeat(36);
const HOME = ["", "Users", "sample-user", "dev"].join("/");

Deno.test("the fixed lists are the spec's", () => {
  assertEquals([...OUTCOMES], [
    "found",
    "not found",
    "denied",
    "yanked",
    "deprecated",
    "error",
  ]);
  assertEquals([...ERRORS], [
    "not found",
    "denied",
    "network",
    "timeout",
    "other",
  ]);
  assertEquals(OTHER_NAME, "(other name)");
});

Deno.test("a name is kept only when it matches the registry's pattern", () => {
  for (const n of ["@example/widget", "@swamp/aws/ec2", "@charmed_life/td"]) {
    assertEquals(safeName(n), n);
  }
  for (
    const n of [
      "example/widget",
      "@Example/widget",
      `@example/${EMAIL}`,
      `@example/widget ${TOKEN}`,
      "@example/../x",
      "@example/",
      "",
      HOME,
    ]
  ) {
    assertEquals(safeName(n), OTHER_NAME, n);
  }
});

Deno.test("a version is kept only when it is CalVer", () => {
  assertEquals(safeVersion("2026.01.02.1"), "2026.01.02.1");
  for (
    const v of [
      "1.0.0",
      `2026.01.01.1-${EMAIL}`,
      "../sample-user",
      "2026.1.1.1",
      " 2026.01.02.1",
      "",
    ]
  ) {
    assertEquals(safeVersion(v), OTHER_NAME, v);
  }
});

Deno.test("each failure kind has one of the five categories", () => {
  assertEquals(categoryOf("not-signed-in"), "denied");
  assertEquals(categoryOf("denied"), "denied");
  assertEquals(categoryOf("timeout"), "timeout");
  assertEquals(categoryOf("unreachable"), "network");
  assertEquals(categoryOf("not-found"), "not found");
  for (
    const k of [
      "no-swamp",
      "whoami-failed",
      "rate-limited",
      "server-error",
      "failed",
    ] as const
  ) {
    assertEquals(categoryOf(k), "other", k);
  }
});

const THREE = { listed: "yes", readable: "no", pullable: "unknown" } as const;

/** A result of the stored shape, every value safe. */
function sample() {
  return {
    args: { extensions: "@example/widget, @example/a/b@2026.01.01.1" },
    ranAt: "2026-12-30T10:00:00.000Z",
    registry: "https://swamp-club.com",
    signedIn: { available: true, error: null },
    items: [{
      name: "@example/widget",
      extension: {
        yanked: "no",
        deprecated: "unknown",
        signedIn: { listed: "yes", readable: "yes" },
        signedOut: { listed: "yes", readable: "yes" },
      },
      versions: [
        {
          version: "2026.01.01.1",
          yanked: "yes",
          deprecated: "no",
          signedIn: THREE,
          signedOut: THREE,
        },
        {
          version: OTHER_NAME,
          yanked: "unknown",
          deprecated: "no",
          signedIn: THREE,
          signedOut: THREE,
        },
      ],
      lookups: [{
        caller: "signed-out",
        kind: "pull-check",
        extension: "@example/widget",
        version: "2026.01.01.1",
        exitCode: null,
        outcome: "error",
        error: "not found",
      }],
    }],
    counts: { extensions: 1, versions: 2, lookups: 1, failedLookups: 1 },
    failures: [{
      extension: "@example/widget",
      caller: "signed-out",
      lookup: "pull-check",
      version: "2026.01.01.1",
      error: "not found",
    }],
    summary: [
      versionLine("@example/widget", {
        version: "2026.01.01.1",
        yanked: "yes",
        deprecated: "no",
        signedIn: THREE,
        signedOut: THREE,
      }),
      versionLine("@example/widget", {
        version: OTHER_NAME,
        yanked: "unknown",
        deprecated: "unknown",
        signedIn: THREE,
        signedOut: THREE,
      }),
      extensionLine("@example/nothing", {
        yanked: "unknown",
        deprecated: "unknown",
        signedIn: { listed: "no", readable: "no" },
        signedOut: { listed: "no", readable: "no" },
      }),
    ],
  };
}

Deno.test("the summary lines are made from safe values only", () => {
  assertEquals(
    sample().summary[0],
    "@example/widget 2026.01.01.1 yanked, not deprecated: signed in listed yes, readable no, pullable unknown; signed out listed yes, readable no, pullable unknown.",
  );
  assertEquals(
    sample().summary[2],
    "@example/nothing: no versions found, yank unknown, deprecation unknown; signed in listed no, readable no; signed out listed no, readable no.",
  );
});

Deno.test("the guard passes a result of safe values", () => {
  assertSafe(sample());
});

/** Every path to a string in a value. */
function stringPaths(v: unknown, path: (string | number)[] = []) {
  const out: (string | number)[][] = [];
  if (typeof v === "string") out.push(path);
  else if (Array.isArray(v)) {
    v.forEach((x, i) => out.push(...stringPaths(x, [...path, i])));
  } else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      out.push(...stringPaths(x, [...path, k]));
    }
  }
  return out;
}

function setAt(obj: unknown, path: (string | number)[], value: unknown) {
  // deno-lint-ignore no-explicit-any
  let o: any = obj;
  for (const k of path.slice(0, -1)) o = o[k];
  o[path[path.length - 1]] = value;
}

Deno.test("the guard refuses a free string in any field, and its message holds none of it", () => {
  const paths = stringPaths(sample());
  assertEquals(paths.length > 30, true);
  for (const bad of [EMAIL, TOKEN, HOME, "sample-mac.example", "Sample User"]) {
    for (const path of paths) {
      const r = sample();
      setAt(r, path, bad);
      const e = assertThrows(() => assertSafe(r), UnsafeValueError);
      assertEquals(e.message.includes(bad), false, e.message);
      for (const part of bad.split(/[/@.]/).filter((x) => x.length > 3)) {
        assertEquals(e.message.includes(part), false, e.message);
      }
    }
  }
});

Deno.test("the guard refuses a free string glued onto a safe one, and an extra key", () => {
  const glued = [
    ["items", 0, "name"],
    ["items", 0, "versions", 0, "version"],
    ["summary", 0],
    ["args", "extensions"],
    ["items", 0, "lookups", 0, "outcome"],
  ] as const;
  for (const path of glued) {
    const r = sample();
    // deno-lint-ignore no-explicit-any
    let o: any = r;
    for (const k of path.slice(0, -1)) o = o[k];
    o[path[path.length - 1]] += ` ${EMAIL}`;
    assertThrows(
      () => assertSafe(r),
      UnsafeValueError,
      undefined,
      path.join("."),
    );
  }
  const r = sample();
  // deno-lint-ignore no-explicit-any
  (r.items[0].lookups[0] as any).note = "fine words";
  assertThrows(() => assertSafe(r), UnsafeValueError);
});

Deno.test("the guard refuses typed input that isn't names and versions", () => {
  for (const text of [`@example/widget ${EMAIL}`, "@example/widget;rm", HOME]) {
    const r = sample();
    r.args.extensions = text;
    assertThrows(() => assertSafe(r), UnsafeValueError);
  }
});
