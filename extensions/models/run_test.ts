/**
 * Tests of `run` and the `run` method against the fixture registry: the
 * acceptance criteria AC1 to AC5 of spec version 2, swamp's environment and
 * commands, the throwaway folder, the version cap and the failures.
 *
 * Every value is made up.
 *
 * @module
 */
import {
  assert,
  assertEquals,
  assertRejects,
  assertStringIncludes,
} from "jsr:@std/assert@1.0.19";
import { stub } from "jsr:@std/testing@1.0.21/mock";
import {
  behaviour,
  type Body,
  io,
  model,
  type Result,
  run,
} from "./registry_exposure.ts";
import {
  ACCOUNT,
  type Fixture,
  type FixtureExtension,
  type FixtureOptions,
  fixtureRegistry,
  NOT_SIGNED_IN,
  OTHER_HOME,
  SAMPLE_HOME,
  WHOAMI_NOT_SIGNED_IN,
  WIDGET,
} from "./testdata/fixture_registry.ts";
import type { SwampReply } from "./_lib/signed_in.ts";
import type { WebReply } from "./_lib/signed_out.ts";
import { assertSafe } from "./_lib/safe.ts";

const HOST = "sample-mac.example";
/** A made-up token, put together so no token is written whole in this file. */
const TOKEN = "ghp_" + "Q".repeat(36);
const KEY = "sk-made-up-api-key-0123456789";
/** Words that must never be stored, shown, logged or thrown. */
const SECRETS = [
  ACCOUNT.username,
  ACCOUNT.name,
  ACCOUNT.email,
  TOKEN,
  KEY,
  SAMPLE_HOME,
  OTHER_HOME,
  HOST,
  "sample-mac",
  "/var/folders",
  "rx-test-",
  "pub-person",
  "Pub Person",
  "abcdefghijklmnopqrst",
];
/** All of them in one piece of reply text. */
const ECHO = [
  ACCOUNT.username,
  ACCOUNT.name,
  ACCOUNT.email,
  KEY,
  TOKEN,
  "Bearer abcdefghijklmnopqrst",
  `${SAMPLE_HOME}/dev/thing`,
  `${OTHER_HOME}/x`,
  "/var/folders/xy/T/x",
  HOST,
].join(" | ");

interface SetUp {
  fx: Fixture;
  temps: string[];
  restore: () => void;
}

/** Points `io` at a fixture registry. */
function setUp(
  opts: FixtureOptions = {},
  env: Record<string, string> = { PATH: "/bin", HOME: SAMPLE_HOME },
): SetUp {
  const fx = fixtureRegistry(opts);
  const saved = { ...io };
  const temps: string[] = [];
  io.runSwamp = fx.runSwamp;
  io.fetchRegistry = fx.fetchRegistry;
  io.env = () => env;
  io.cwd = () => "/work/start";
  io.makeTempDir = async () => {
    const d = await Deno.makeTempDir({ prefix: "rx-test-" });
    temps.push(d);
    return d;
  };
  return { fx, temps, restore: () => Object.assign(io, saved) };
}

async function gone(path: string): Promise<boolean> {
  try {
    await Deno.stat(path);
    return false;
  } catch {
    return true;
  }
}

function versionOf(body: Body, name: string, version: string) {
  const item = body.items.find((i) => i.name === name)!;
  return item.versions.find((v) => v.version === version)!;
}

function lookup(
  body: Body,
  caller: "signed-in" | "signed-out",
  kind: string,
  version: string | null = null,
) {
  return body.items[0].lookups.find((l) =>
    l.caller === caller && l.kind === kind && l.version === version
  )!;
}

/** Runs the method as swamp would, keeping its writes and log lines. */
async function execute(extensions: string) {
  const writes: Record<string, unknown>[] = [];
  const logs: string[] = [];
  await model.methods.run.execute({ extensions }, {
    globalArgs: {},
    logger: {
      info: (m, p) => logs.push(m + JSON.stringify(p)),
      warn: (m, p) => logs.push(m + JSON.stringify(p)),
    },
    writeResource: (_s, name, data) => {
      writes.push(data);
      return Promise.resolve({ name });
    },
  });
  return { writes, logs };
}

function assertNoSecret(text: string, where: string) {
  for (const bad of SECRETS) {
    assertEquals(text.includes(bad), false, `${bad} is in ${where}`);
  }
}

const THREE_UNKNOWN = {
  listed: "unknown",
  readable: "unknown",
  pullable: "unknown",
};

// AC1 -----------------------------------------------------------------------

Deno.test("AC1: a yanked version's answers, signed in and signed out", async () => {
  const s = setUp();
  try {
    const body = await run({ extensions: "@example/widget" }, {});
    const item = body.items[0];
    assertEquals(item.versions.map((v) => v.version), [
      "2026.01.03.1",
      "2026.01.02.1",
      "2026.01.01.1",
    ]);
    assertEquals(versionOf(body, "@example/widget", "2026.01.01.1"), {
      version: "2026.01.01.1",
      yanked: "yes",
      deprecated: "no",
      signedIn: { listed: "unknown", readable: "unknown", pullable: "no" },
      signedOut: { listed: "yes", readable: "yes", pullable: "no" },
    });
    assertEquals(versionOf(body, "@example/widget", "2026.01.03.1"), {
      version: "2026.01.03.1",
      yanked: "no",
      deprecated: "no",
      signedIn: { listed: "yes", readable: "yes", pullable: "yes" },
      signedOut: { listed: "yes", readable: "yes", pullable: "yes" },
    });
    assertEquals(item.extension, {
      yanked: "no",
      deprecated: "no",
      signedIn: { listed: "yes", readable: "yes" },
      signedOut: { listed: "yes", readable: "yes" },
    });
    assertEquals(body.signedIn, { available: true, error: null });
    assertStringIncludes(
      body.summary.join("\n"),
      "@example/widget 2026.01.01.1 yanked, not deprecated: signed in listed unknown, readable unknown, pullable no; signed out listed yes, readable yes, pullable no.",
    );
  } finally {
    s.restore();
  }
});

Deno.test("AC1: one named version is the only one read and pulled", async () => {
  const s = setUp();
  try {
    const body = await run({ extensions: "@example/widget@2026.01.01.1" }, {});
    assertEquals(body.items[0].versions.map((v) => v.version), [
      "2026.01.01.1",
    ]);
    assertEquals(
      s.fx.swampCalls.filter((c) => c.args[1] === "pull").length,
      1,
    );
    assertEquals(
      s.fx.webCalls.filter((u) => u.endsWith("/checksum")).length,
      1,
    );
    assertEquals(body.items[0].versions[0].signedOut.listed, "yes");
  } finally {
    s.restore();
  }
});

Deno.test("AC1: not signed in, the signed-in answers are unknown and the signed-out ones stand", async () => {
  const s = setUp({ account: null });
  try {
    const body = await run({ extensions: "@example/widget" }, {});
    const v = versionOf(body, "@example/widget", "2026.01.01.1");
    assertEquals(v.signedIn, THREE_UNKNOWN);
    assertEquals(v.signedOut, {
      listed: "yes",
      readable: "yes",
      pullable: "no",
    });
    assertEquals(body.signedIn, { available: false, error: "denied" });
    assertEquals(s.fx.swampCalls.length, 1);
  } finally {
    s.restore();
  }
});

Deno.test("AC1: a deprecated extension is deprecated on every version; no field is unknown", async () => {
  const s = setUp({
    extensions: [{ ...WIDGET, deprecationReason: `Use another, ${ECHO}` }],
  });
  try {
    const body = await run({ extensions: "@example/widget" }, {});
    assertEquals(body.items[0].extension.deprecated, "yes");
    for (const v of body.items[0].versions) assertEquals(v.deprecated, "yes");
    assertEquals(lookup(body, "signed-out", "info").outcome, "deprecated");
    assertEquals(lookup(body, "signed-in", "info").outcome, "deprecated");
    assertEquals(
      lookup(body, "signed-out", "version", "2026.01.03.1").outcome,
      "deprecated",
    );
    assertEquals(
      lookup(body, "signed-out", "version", "2026.01.01.1").outcome,
      "yanked",
    );
    assertStringIncludes(
      body.summary.join("\n"),
      "@example/widget 2026.01.03.1 not yanked, deprecated:",
    );
    assertNoSecret(JSON.stringify(body), "the result");
  } finally {
    s.restore();
  }
  const t = setUp({ extensions: [{ ...WIDGET, noDeprecatedField: true }] });
  try {
    const body = await run({ extensions: "@example/widget" }, {});
    assertEquals(body.items[0].extension.deprecated, "unknown");
    for (const v of body.items[0].versions) {
      assertEquals(v.deprecated, "unknown");
    }
  } finally {
    t.restore();
  }
});

Deno.test("AC1: a wholly yanked extension makes every version yanked, whichever way info says it", async () => {
  for (const wholeYank of ["200", "410"] as const) {
    const s = setUp({
      extensions: [{ ...WIDGET, yankReason: `Gone, ${ECHO}`, wholeYank }],
    });
    try {
      const body = await run({ extensions: "@example/widget" }, {});
      assertEquals(body.items[0].extension.yanked, "yes", wholeYank);
      for (const v of body.items[0].versions) {
        assertEquals(v.yanked, "yes", `${wholeYank} ${v.version}`);
      }
      assertEquals(lookup(body, "signed-out", "info").outcome, "yanked");
      assertEquals(lookup(body, "signed-out", "info").error, null);
      if (wholeYank === "200") {
        assertEquals(lookup(body, "signed-in", "info").outcome, "yanked");
      }
      assertNoSecret(JSON.stringify(body), "the result");
    } finally {
      s.restore();
    }
  }
});

Deno.test("AC1: a checksum or a pull that says yanked makes the version yanked", async () => {
  const unyankedRead = (url: string): WebReply | undefined =>
    url.endsWith("@2026.01.01.1")
      ? {
        status: 200,
        body: JSON.stringify({
          name: "@example/widget",
          version: {
            version: "2026.01.01.1",
            yankedAt: null,
            yankReason: null,
          },
          yankedAt: null,
          deprecatedAt: null,
        }),
      }
      : url.includes("/versions?")
      ? {
        status: 200,
        body: JSON.stringify({
          versions: [],
          meta: { total: 0, page: 1, perPage: 100 },
        }),
      }
      : undefined;
  const s = setUp({ web: unyankedRead });
  try {
    const body = await run({ extensions: "@example/widget@2026.01.01.1" }, {});
    assertEquals(body.items[0].versions[0].yanked, "yes");
    assertEquals(
      lookup(body, "signed-out", "pull-check", "2026.01.01.1").outcome,
      "yanked",
    );
    assertEquals(
      lookup(body, "signed-in", "pull-check", "2026.01.01.1").outcome,
      "yanked",
    );
  } finally {
    s.restore();
  }
  // Only swamp's pull knows: the extension is private, so signed out sees nothing.
  const t = setUp({ extensions: [{ ...WIDGET, private: true }] });
  try {
    const body = await run({ extensions: "@example/widget@2026.01.01.1" }, {});
    assertEquals(body.items[0].versions[0].yanked, "yes");
    assertEquals(body.items[0].versions[0].signedOut, {
      listed: "no",
      readable: "no",
      pullable: "no",
    });
  } finally {
    t.restore();
  }
});

Deno.test("AC1: yanked no needs a field that was there and empty", async () => {
  // The version read fails and the list row has no yankedAt: unknown.
  const s = setUp({
    web: (url) =>
      url.endsWith("@2026.01.02.1") || url.endsWith("@2026.01.02.1/checksum")
        ? { status: 500, body: "x" }
        : url.includes("/versions?")
        ? {
          status: 200,
          body: JSON.stringify({
            versions: [{ version: "2026.01.02.1" }],
            meta: { total: 1, page: 1, perPage: 100 },
          }),
        }
        : undefined,
    swamp: (a) =>
      a[1] === "pull"
        ? { code: -1, stdout: "", stderr: "", timedOut: true }
        : undefined,
  });
  try {
    const body = await run({ extensions: "@example/widget@2026.01.02.1" }, {});
    assertEquals(body.items[0].versions[0].yanked, "unknown");
  } finally {
    s.restore();
  }
});

Deno.test("a name of several parts is found by its last part, signed in and out", async () => {
  const s = setUp({
    extensions: [{
      name: "@example/a/widget",
      versions: [{ version: "2026.02.01.1" }],
    }],
  });
  try {
    const body = await run({ extensions: "@example/a/widget" }, {});
    assertEquals(body.items[0].extension.signedIn.listed, "yes");
    assertEquals(body.items[0].extension.signedOut.listed, "yes");
    assertEquals(body.items[0].versions[0].signedIn.listed, "yes");
    const searches = s.fx.swampCalls.filter((c) => c.args[1] === "search");
    assertEquals(searches[0].args[2], "widget");
    assert(s.fx.webCalls.some((u) => u.includes("search?q=widget&")));
  } finally {
    s.restore();
  }
});

Deno.test("a version list cut short never answers listed no", async () => {
  const many = Array.from({ length: 7 }, (_, i) => ({
    version: `2026.01.0${i + 1}.1`,
  }));
  const s = setUp({
    extensions: [{ name: "@example/widget", versions: many }],
    perPage: 1,
  });
  try {
    const body = await run({ extensions: "@example/widget@2026.01.01.1" }, {});
    assertEquals(body.items[0].versions[0].signedOut.listed, "unknown");
  } finally {
    s.restore();
  }
  const t = setUp({
    perPage: 1,
    web: (u) =>
      u.includes("/versions") && u.includes("page=2")
        ? { status: 500, body: ECHO }
        : undefined,
  });
  try {
    const body = await run({ extensions: "@example/widget@2026.01.01.1" }, {});
    assertEquals(body.items[0].versions[0].signedOut.listed, "unknown");
    assertEquals(body.failures.some((f) => f.error === "other"), true);
  } finally {
    t.restore();
  }
});

Deno.test("an empty version page short of its total leaves listed unknown", async () => {
  const s = setUp({
    web: (url) =>
      url.includes("/versions?")
        ? {
          status: 200,
          body: JSON.stringify({
            versions: [],
            meta: { total: 3, page: 1, perPage: 100 },
          }),
        }
        : undefined,
  });
  try {
    const body = await run({ extensions: "@example/widget@2026.01.02.1" }, {});
    assertEquals(body.items[0].versions[0].signedOut.listed, "unknown");
  } finally {
    s.restore();
  }
});

Deno.test("a bare name's version list cut short is a failed versions lookup, category other", async () => {
  const many = Array.from({ length: 7 }, (_, i) => ({
    version: `2026.01.0${i + 1}.1`,
  }));
  // More pages than are read (7 at 1 a page, 5 read).
  const s = setUp({
    extensions: [{ name: "@example/widget", versions: many }],
    perPage: 1,
  });
  try {
    const body = await run({ extensions: "@example/widget" }, {});
    const lists = body.items[0].lookups.filter((l) => l.kind === "versions");
    assertEquals(lists.length, 5);
    assertEquals(lists.at(-1)!.outcome, "error");
    assertEquals(lists.at(-1)!.error, "other");
    assertEquals(
      lists.slice(0, -1).every((l) => l.outcome === "found" && !l.error),
      true,
    );
    assertEquals(body.failures, [{
      extension: "@example/widget",
      caller: "signed-out",
      lookup: "versions",
      version: null,
      error: "other",
    }]);
    assertEquals(body.counts.failedLookups, 1);
  } finally {
    s.restore();
  }
  // An empty page before the total.
  const t = setUp({
    extensions: [{ name: "@example/widget", versions: many }],
    web: (url) =>
      url.includes("/versions?") && url.includes("page=2")
        ? {
          status: 200,
          body: JSON.stringify({
            versions: [],
            meta: { total: 7, page: 2, perPage: 100 },
          }),
        }
        : undefined,
    perPage: 1,
  });
  try {
    const body = await run({ extensions: "@example/widget" }, {});
    const lists = body.items[0].lookups.filter((l) => l.kind === "versions");
    assertEquals(lists.length, 2);
    assertEquals(lists[1].outcome, "error");
    assertEquals(lists[1].error, "other");
    assertEquals(
      body.failures.map((f) => [f.caller, f.lookup, f.error]),
      [["signed-out", "versions", "other"]],
    );
  } finally {
    t.restore();
  }
});

Deno.test("a whole version list has no failed lookup", async () => {
  const s = setUp({ perPage: 1 });
  try {
    const body = await run({ extensions: "@example/widget" }, {});
    const lists = body.items[0].lookups.filter((l) => l.kind === "versions");
    assert(lists.length >= 1);
    assertEquals(lists.every((l) => l.outcome === "found" && !l.error), true);
    assertEquals(body.failures, []);
  } finally {
    s.restore();
  }
});

// AC2 -----------------------------------------------------------------------

const LOOKUP_KEYS = [
  "caller",
  "error",
  "exitCode",
  "extension",
  "kind",
  "outcome",
  "version",
];

Deno.test("AC2: each lookup stores its kind, caller, extension, version, exit code and outcome, and nothing else", async () => {
  const s = setUp();
  const seenSwamp: Array<{ args: string[]; reply: SwampReply }> = [];
  const sw = io.runSwamp;
  io.runSwamp = async (args, o) => {
    const r = await sw(args, o);
    seenSwamp.push({ args, reply: r });
    return r;
  };
  try {
    const body = await run({ extensions: "@example/widget" }, {});
    const lookups = body.items[0].lookups;
    for (const l of lookups) {
      assertEquals(Object.keys(l).sort(), LOOKUP_KEYS);
      assertEquals(l.extension, "@example/widget");
    }
    const web = lookups.filter((l) => l.caller === "signed-out");
    assertEquals(web.length, s.fx.webCalls.length);
    for (const l of web) assertEquals(l.exitCode, null);
    // whoami is not a lookup of an extension, and is never stored.
    const sIn = lookups.filter((l) => l.caller === "signed-in");
    assertEquals(sIn.length, seenSwamp.length - 1);
    sIn.forEach((l, i) =>
      assertEquals(l.exitCode, seenSwamp[i + 1].reply.code)
    );
    const outcomes = lookups.map((l) =>
      `${l.caller} ${l.kind} ${l.version ?? "-"} ${l.outcome} ${l.error}`
    );
    assertEquals(outcomes.sort(), [
      "signed-in info - found null",
      "signed-in pull-check 2026.01.01.1 yanked null",
      "signed-in pull-check 2026.01.02.1 found null",
      "signed-in pull-check 2026.01.03.1 found null",
      "signed-in search - found null",
      "signed-out info - found null",
      "signed-out pull-check 2026.01.01.1 yanked null",
      "signed-out pull-check 2026.01.02.1 found null",
      "signed-out pull-check 2026.01.03.1 found null",
      "signed-out search - found null",
      "signed-out version 2026.01.01.1 yanked null",
      "signed-out version 2026.01.02.1 found null",
      "signed-out version 2026.01.03.1 found null",
      "signed-out versions - found null",
    ]);
    assertEquals(
      lookup(body, "signed-in", "pull-check", "2026.01.01.1").exitCode,
      1,
    );
  } finally {
    s.restore();
  }
});

Deno.test("AC2: nothing of a 900 KB reply is stored", async () => {
  const big = JSON.stringify({
    name: "@example/widget",
    version: { version: "2026.01.03.1", yankedAt: null, yankReason: null },
    yankedAt: null,
    deprecatedAt: null,
    pad: "x".repeat(900 * 1024),
  });
  const s = setUp({
    web: (u) =>
      u.endsWith("@2026.01.03.1") ? { status: 200, body: big } : undefined,
  });
  try {
    const body = await run({ extensions: "@example/widget@2026.01.03.1" }, {});
    assertEquals(body.items[0].versions[0].signedOut.readable, "yes");
    assert(JSON.stringify(body).length < 10_000);
    assertEquals(JSON.stringify(body).includes("xxxx"), false);
  } finally {
    s.restore();
  }
});

Deno.test("an extension that doesn't exist answers no where it can", async () => {
  const s = setUp();
  try {
    const body = await run({ extensions: "@example/nothing" }, {});
    const item = body.items[0];
    assertEquals(item.versions, []);
    assertEquals(item.extension, {
      yanked: "unknown",
      deprecated: "unknown",
      signedIn: { listed: "no", readable: "no" },
      signedOut: { listed: "no", readable: "no" },
    });
    assertEquals(body.failures, []);
    for (const l of item.lookups) {
      assertEquals(l.outcome, "not found", `${l.caller} ${l.kind}`);
    }
    assertStringIncludes(
      body.summary.join("\n"),
      "@example/nothing: no versions found, yank unknown, deprecation unknown; signed in listed no, readable no; signed out listed no, readable no.",
    );
  } finally {
    s.restore();
  }
});

// AC3 -----------------------------------------------------------------------

Deno.test("AC3: a signed-out run needs no credential", async () => {
  const s = setUp({ account: null }, {
    PATH: "/bin",
    HOME: "/h",
    SWAMP_API_KEY: KEY,
  });
  try {
    const body = await run({ extensions: "@example/widget" }, {});
    for (const v of body.items[0].versions) {
      for (const a of Object.values(v.signedOut)) assert(a !== "unknown");
    }
    assertEquals(body.items[0].extension.signedOut.listed, "yes");
    for (const u of s.fx.webCalls) {
      assert(u.startsWith("https://swamp-club.com/api/v1/extensions/"), u);
      assertEquals(u.includes(KEY), false);
    }
    assertEquals(model.globalArguments.shape, {});
  } finally {
    s.restore();
  }
});

// AC4 -----------------------------------------------------------------------

/** An extension whose every reply holds the words that must not be stored. */
const LEAKY: FixtureExtension = {
  name: "@example/widget",
  description: ECHO,
  deprecationReason: ECHO,
  versions: [
    { version: "2026.01.01.1", yankReason: `Ask ${ECHO}` },
    { version: "2026.01.02.1" },
    { version: `../${ACCOUNT.username}` },
    { version: `2026.01.03.1-${ACCOUNT.email}` },
  ],
};
/** A neighbour the searches find, its name holding the account's name. */
const NEIGHBOUR: FixtureExtension = {
  name: `@example/widget-${ACCOUNT.username}`,
  description: ECHO,
  versions: [{ version: "2026.01.09.1" }],
};

function leakyOptions(): FixtureOptions {
  return {
    extensions: [LEAKY, NEIGHBOUR],
    author: { username: ACCOUNT.username, displayName: ACCOUNT.name },
    swamp: (args) =>
      args[1] === "pull"
        ? {
          code: 0,
          stdout: JSON.stringify({
            warnings: [{ file: `${args[args.indexOf("--repo-dir") + 1]}/x` }],
          }) + "\n",
          stderr: `${ECHO}\n`,
        }
        : undefined,
  };
}
const LEAKY_ENV = {
  PATH: "/bin",
  HOME: SAMPLE_HOME,
  SWAMP_API_KEY: KEY,
  TMPDIR: "/var/folders/xy/T/",
};

Deno.test("AC4: an email, home paths, host, account name and token in replies are in no stored result or output", async () => {
  const s = setUp(leakyOptions(), LEAKY_ENV);
  try {
    const body = await run({ extensions: "@example/widget" }, {});
    const { writes, logs } = await execute("@example/widget");
    assertNoSecret(JSON.stringify(body), "the returned body");
    assertNoSecret(JSON.stringify(writes), "the stored result");
    assertNoSecret(logs.join("\n"), "the log lines");
    assertSafe(writes[0]);
    // Each distinct bad version is one row; the bad latestVersion is the same
    // text as a list row, so it adds no row.
    const vs = body.items[0].versions;
    assertEquals(vs.map((v) => v.version), [
      "2026.01.02.1",
      "2026.01.01.1",
      "(other name)",
      "(other name)",
    ]);
    for (const v of vs.filter((x) => x.version === "(other name)")) {
      assertEquals(v, {
        version: "(other name)",
        yanked: "unknown",
        deprecated: "yes",
        signedIn: THREE_UNKNOWN,
        signedOut: { listed: "yes", readable: "unknown", pullable: "unknown" },
      });
    }
    assertEquals(body.counts.versions, 4);
    // No lookup is made of a bad version.
    for (const u of s.fx.webCalls) {
      assertEquals(u.includes(ACCOUNT.username), false, u);
    }
    for (const c of s.fx.swampCalls) {
      assertEquals(c.args.join(" ").includes(ACCOUNT.username), false);
    }
  } finally {
    s.restore();
  }
});

Deno.test("AC4: a named version adds no (other name) row", async () => {
  const s = setUp(leakyOptions(), LEAKY_ENV);
  try {
    const body = await run({ extensions: "@example/widget@2026.01.02.1" }, {});
    assertEquals(body.items[0].versions.map((v) => v.version), [
      "2026.01.02.1",
    ]);
  } finally {
    s.restore();
  }
});

Deno.test("AC4: bad versions don't count to the cap", async () => {
  const many = Array.from(
    { length: 50 },
    (_, i) => ({ version: `2026.02.01.${i + 1}` }),
  );
  const s = setUp({
    extensions: [{
      name: "@example/widget",
      versions: [{ version: "1.0.0" }, ...many],
    }],
  });
  try {
    const body = await run({ extensions: "@example/widget" }, {});
    assertEquals(body.counts.versions, 51);
  } finally {
    s.restore();
  }
});

Deno.test("AC4: the run method checks the whole result before it logs or writes anything", async () => {
  const logs: string[] = [];
  const writes: unknown[] = [];
  using _ = stub(behaviour, "run", () =>
    Promise.resolve({
      registry: "https://swamp-club.com",
      signedIn: { available: true, error: null },
      items: [],
      counts: { extensions: 0, versions: 0, lookups: 0, failedLookups: 1 },
      failures: [{
        extension: "@example/widget",
        caller: "signed-out",
        lookup: "info",
        version: null,
        error: ACCOUNT.email,
      }],
      summary: [],
    } as unknown as Body));
  const e = await assertRejects(() =>
    model.methods.run.execute({ extensions: "@example/widget" }, {
      globalArgs: {},
      logger: {
        info: (m) => logs.push(m),
        warn: (m) => logs.push(m),
      },
      writeResource: (_s, name, data) => {
        writes.push(data);
        return Promise.resolve({ name });
      },
    })
  );
  assertEquals((e as Error).message.includes(ACCOUNT.email), false);
  assertEquals(logs, []);
  assertEquals(writes, []);
});

Deno.test("AC4: an error outside the lookups is thrown as fixed text", async () => {
  const s = setUp();
  io.makeTempDir = () =>
    Promise.reject(
      new Error(
        `could not make a folder in ${SAMPLE_HOME}/tmp ${ACCOUNT.email}`,
      ),
    );
  try {
    const e = await assertRejects(
      () => run({ extensions: "@example/widget" }, {}),
      Error,
    );
    assertNoSecret(e.message, "the thrown message");
  } finally {
    s.restore();
  }
});

Deno.test("AC4: a refused input names the item by position, not its text", async () => {
  const s = setUp();
  try {
    const e = await assertRejects(
      () => run({ extensions: `@example/widget ${ACCOUNT.email}` }, {}),
      Error,
      "item 2",
    );
    assertNoSecret(e.message, "the thrown message");
    assertEquals(s.fx.webCalls.length + s.fx.swampCalls.length, 0);
  } finally {
    s.restore();
  }
});

// AC5 -----------------------------------------------------------------------

const WEB_FAIL = (status: number): WebReply => ({ status, body: ECHO });

Deno.test("AC5: each failure stores only its category, never its text", async () => {
  type Case = {
    name: string;
    opts: FixtureOptions;
    caller: "signed-in" | "signed-out";
    kind: string;
    outcome: "error" | "denied";
    error: string;
  };
  const swampInfo = (r: SwampReply): FixtureOptions => ({
    swamp: (a) => a[1] === "info" ? r : undefined,
  });
  const webInfo = (r: WebReply): FixtureOptions => ({
    web: (u) => u.endsWith("%2Fwidget") ? r : undefined,
  });
  const cases: Case[] = [
    {
      name: "swamp time-out",
      opts: swampInfo({ code: -1, stdout: ECHO, stderr: ECHO, timedOut: true }),
      caller: "signed-in",
      kind: "info",
      outcome: "error",
      error: "timeout",
    },
    {
      name: "swamp HTTP 401",
      opts: swampInfo({
        code: 1,
        stdout: "",
        stderr: JSON.stringify({
          error: `Extension API error (HTTP 401): ${ECHO}`,
        }),
      }),
      caller: "signed-in",
      kind: "info",
      outcome: "denied",
      error: "denied",
    },
    {
      name: "swamp HTTP 403",
      opts: swampInfo({
        code: 1,
        stdout: "",
        stderr: JSON.stringify({
          error: `Extension API error (HTTP 403): ${ECHO}`,
        }),
      }),
      caller: "signed-in",
      kind: "info",
      outcome: "denied",
      error: "denied",
    },
    {
      name: "swamp HTTP 429",
      opts: swampInfo({ code: 1, stdout: "", stderr: `HTTP 429 ${ECHO}` }),
      caller: "signed-in",
      kind: "info",
      outcome: "error",
      error: "other",
    },
    {
      name: "swamp unreachable",
      opts: swampInfo({ code: 1, stdout: "", stderr: `fetch failed ${ECHO}` }),
      caller: "signed-in",
      kind: "info",
      outcome: "error",
      error: "network",
    },
    {
      name: "swamp other",
      opts: swampInfo({ code: 1, stdout: ECHO, stderr: ECHO }),
      caller: "signed-in",
      kind: "info",
      outcome: "error",
      error: "other",
    },
    {
      name: "web 500",
      opts: webInfo(WEB_FAIL(500)),
      caller: "signed-out",
      kind: "info",
      outcome: "error",
      error: "other",
    },
    {
      name: "web not JSON",
      opts: webInfo(WEB_FAIL(200)),
      caller: "signed-out",
      kind: "info",
      outcome: "error",
      error: "other",
    },
    {
      name: "web 200 without the field",
      opts: webInfo({ status: 200, body: JSON.stringify({ note: ECHO }) }),
      caller: "signed-out",
      kind: "info",
      outcome: "error",
      error: "other",
    },
    {
      name: "web 401",
      opts: webInfo(WEB_FAIL(401)),
      caller: "signed-out",
      kind: "info",
      outcome: "denied",
      error: "denied",
    },
    {
      name: "web 403",
      opts: webInfo(WEB_FAIL(403)),
      caller: "signed-out",
      kind: "info",
      outcome: "denied",
      error: "denied",
    },
    {
      name: "web search 404",
      opts: { web: (u) => u.includes("/search?") ? WEB_FAIL(404) : undefined },
      caller: "signed-out",
      kind: "search",
      outcome: "error",
      error: "not found",
    },
    {
      name: "web time-out",
      opts: webInfo({ error: "timeout" }),
      caller: "signed-out",
      kind: "info",
      outcome: "error",
      error: "timeout",
    },
  ];
  for (const c of cases) {
    const s = setUp(c.opts);
    try {
      const body = await run(
        { extensions: "@example/widget@2026.01.03.1" },
        {},
      );
      const l = lookup(body, c.caller, c.kind);
      assertEquals([l.outcome, l.error], [c.outcome, c.error], c.name);
      assertEquals(
        body.failures.some((f) =>
          f.caller === c.caller && f.lookup === c.kind && f.error === c.error
        ),
        true,
        c.name,
      );
      if (c.kind === "info") {
        const e = body.items[0].extension[
          c.caller === "signed-in" ? "signedIn" : "signedOut"
        ];
        assertEquals(e.readable, "unknown", c.name);
      }
      assertNoSecret(JSON.stringify(body), c.name);
    } finally {
      s.restore();
    }
  }
});

Deno.test("AC5: a denied version read, checksum or list page gives unknown, never no", async () => {
  const s = setUp({
    perPage: 1,
    web: (u) =>
      u.endsWith("@2026.01.02.1") || u.endsWith("@2026.01.02.1/checksum")
        ? WEB_FAIL(403)
        : u.includes("/versions?") && u.includes("page=2")
        ? WEB_FAIL(401)
        : undefined,
  });
  try {
    const body = await run({ extensions: "@example/widget@2026.01.02.1" }, {});
    assertEquals(body.items[0].versions[0].signedOut, THREE_UNKNOWN);
    for (
      const [kind, version] of [
        ["version", "2026.01.02.1"],
        ["pull-check", "2026.01.02.1"],
      ]
    ) {
      const l = lookup(body, "signed-out", kind, version);
      assertEquals([l.outcome, l.error], ["denied", "denied"], kind);
    }
    assertEquals(
      body.failures.filter((f) => f.error === "denied").length,
      3,
    );
    assertNoSecret(JSON.stringify(body), "the result");
  } finally {
    s.restore();
  }
});

Deno.test("AC5: a whoami that fails stops the signed-in half with its category", async () => {
  const cases: Array<[SwampReply, "denied" | "other"]> = [
    [{ code: -1, stdout: "", stderr: "", notFound: true }, "other"],
    [NOT_SIGNED_IN, "denied"],
    [WHOAMI_NOT_SIGNED_IN, "denied"],
    [{ code: -1, stdout: ECHO, stderr: ECHO, timedOut: true }, "other"],
    [{ code: 1, stdout: "", stderr: `500 ${ECHO}` }, "other"],
    [{ code: 0, stdout: '{"authenticated": true}', stderr: "" }, "other"],
    [{ code: 0, stdout: ECHO, stderr: "" }, "other"],
    [{ code: 0, stdout: '{"username": ""}', stderr: "" }, "other"],
  ];
  for (const [reply, error] of cases) {
    const s = setUp({ swamp: (a) => a[0] === "auth" ? reply : undefined });
    try {
      const body = await run({ extensions: "@example/widget" }, {});
      assertEquals(body.signedIn, { available: false, error });
      assertEquals(s.fx.swampCalls.length, 1);
      assertEquals(
        body.items[0].lookups.filter((l) => l.caller === "signed-in").length,
        0,
      );
      assertEquals(body.items[0].versions[0].signedOut.readable, "yes");
      assertNoSecret(JSON.stringify(body), error);
    } finally {
      s.restore();
    }
  }
});

Deno.test("AC5: the registry unreachable or rate-limiting stops the signed-out half", async () => {
  for (
    const [reply, error] of [
      [{ error: "unreachable" }, "network"],
      [{ status: 429, body: ECHO }, "other"],
    ] as const
  ) {
    const s = setUp({ web: () => reply });
    try {
      const body = await run({ extensions: "@example/widget" }, {});
      assertEquals(s.fx.webCalls.length, 1);
      const out = body.items[0].lookups.filter((l) =>
        l.caller === "signed-out"
      );
      assertEquals(out.length, 1);
      assertEquals([out[0].outcome, out[0].error], ["error", error]);
      for (const v of body.items[0].versions) {
        assertEquals(v.signedOut, THREE_UNKNOWN);
      }
      assertEquals(body.items[0].versions[0].signedIn.pullable, "yes");
    } finally {
      s.restore();
    }
  }
});

Deno.test("a yank reason with failure words still reads as yanked, pullable no", async () => {
  const s = setUp({
    extensions: [{
      name: "@example/widget",
      versions: [
        {
          version: "2026.01.01.1",
          yankReason: "fetch failed in CI (HTTP 503)",
        },
        { version: "2026.01.02.1" },
      ],
    }],
  });
  try {
    const body = await run({ extensions: "@example/widget@2026.01.01.1" }, {});
    const v = body.items[0].versions[0];
    assertEquals(v.yanked, "yes");
    assertEquals(v.signedIn.pullable, "no");
    assertEquals(v.signedOut.pullable, "no");
    assertEquals(body.failures, []);
  } finally {
    s.restore();
  }
});

// swamp, the throwaway folder and the cap ---------------------------------------

Deno.test("swamp gets only PATH, HOME, TMPDIR, the sign-in variables and telemetry off", async () => {
  const s = setUp({}, {
    PATH: "/bin",
    HOME: SAMPLE_HOME,
    TMPDIR: "/tmp/elsewhere",
    SWAMP_API_KEY: KEY,
    SWAMP_API_KEY_FILE: "keys/swamp.key",
    SWAMP_CONFIG_DIR: "/opt/swamp-config",
    SWAMP_CLUB_URL: "https://club.example",
    SWAMP_SERVE_URL: "ws://127.0.0.1:1",
    SWAMP_REPO_DIR: "/somewhere",
    SWAMP_SERVER_TOKEN: "t.secret",
    OTHER: "x",
  });
  try {
    await run({ extensions: "@example/widget@2026.01.03.1" }, {});
    assert(s.fx.swampCalls.length > 0);
    const dir = s.temps[0];
    for (const c of s.fx.swampCalls) {
      assertEquals(c.cwd, dir);
      assertEquals(c.env, {
        PATH: "/bin",
        HOME: SAMPLE_HOME,
        TMPDIR: dir,
        SWAMP_API_KEY: KEY,
        SWAMP_API_KEY_FILE: "/work/start/keys/swamp.key",
        SWAMP_CONFIG_DIR: "/opt/swamp-config",
        SWAMP_NO_TELEMETRY: "1",
      });
    }
  } finally {
    s.restore();
  }
});

Deno.test("only the allowed swamp commands run, each pull into its own new folder", async () => {
  const s = setUp();
  try {
    await run({ extensions: "@example/widget" }, {});
    const dir = s.temps[0];
    const seen = new Set<string>();
    for (const c of s.fx.swampCalls) {
      const cmd = c.args.slice(0, 2).join(" ");
      assert(
        [
          "auth whoami",
          "extension search",
          "extension info",
          "extension pull",
        ].includes(cmd),
        cmd,
      );
      assert(!c.args.includes("--set"));
      assert(c.args.includes("--json") && c.args.includes("--no-telemetry"));
      if (cmd === "extension pull") {
        const repo = c.args[c.args.indexOf("--repo-dir") + 1];
        assert(repo.startsWith(`${dir}/pull-`), repo);
        assert(!seen.has(repo));
        seen.add(repo);
        assertEquals(c.repoFiles, [".swamp.yaml"]);
        assert(c.args.includes("--yes"));
      }
    }
    assertEquals(seen.size, 3);
  } finally {
    s.restore();
  }
});

Deno.test("the throwaway folder is gone after a run that succeeds, throws or is not signed in", async () => {
  for (
    const opts of [
      {},
      { account: null },
      {
        swamp: (): SwampReply => {
          throw new Error("boom");
        },
      },
    ] as FixtureOptions[]
  ) {
    const s = setUp(opts);
    try {
      await run({ extensions: "@example/widget" }, {}).catch(() => {});
      assertEquals(s.temps.length, 1);
      assert(await gone(s.temps[0]));
    } finally {
      s.restore();
    }
  }
});

Deno.test("a throwaway folder that can't be deleted is reported in the log, with no path", async () => {
  const s = setUp();
  const realRemove = Deno.remove;
  const removeStub = stub(
    Deno,
    "remove",
    () => Promise.reject(new Error(`busy ${SAMPLE_HOME}`)),
  );
  try {
    const { writes, logs } = await execute("@example/widget");
    assertEquals(writes.length, 1);
    assertEquals(
      logs.filter((l) => l.includes("throwaway folder could not be deleted"))
        .length,
      1,
    );
    for (const l of logs) assertNoSecret(l, "a log line");
  } finally {
    removeStub.restore();
    s.restore();
    for (const d of s.temps) await realRemove(d, { recursive: true });
  }
});

Deno.test("a throwaway folder that is deleted adds no warning", async () => {
  const s = setUp();
  try {
    const { logs } = await execute("@example/widget");
    assertEquals(logs.some((l) => l.includes("throwaway folder")), false);
  } finally {
    s.restore();
  }
});

Deno.test("more than 50 versions after expansion is refused before any version is read or pulled", async () => {
  const many = Array.from(
    { length: 51 },
    (_, i) => ({ version: `2026.02.01.${i + 1}` }),
  );
  const s = setUp({
    extensions: [{ name: "@example/widget", versions: many }],
  });
  try {
    await assertRejects(
      () => run({ extensions: "@example/widget" }, {}),
      Error,
      "51",
    );
    assertEquals(s.fx.webCalls.filter((u) => /@[0-9]/.test(u)).length, 0);
    assertEquals(s.fx.swampCalls.filter((c) => c.args[1] === "pull").length, 0);
    assert(await gone(s.temps[0]));
  } finally {
    s.restore();
  }
});

Deno.test("the run method stores one result with the arguments, the time and the body", async () => {
  const s = setUp();
  try {
    const { writes, logs } = await execute("@example/widget");
    assertEquals(writes.length, 1);
    const r = writes[0] as unknown as Result;
    assertEquals(r.args, { extensions: "@example/widget" });
    assert(!Number.isNaN(Date.parse(r.ranAt)));
    assertEquals(r.registry, "https://swamp-club.com");
    assertEquals(r.counts.extensions, 1);
    assertEquals(r.counts.versions, 3);
    assertEquals(r.counts.lookups, r.items[0].lookups.length);
    assertEquals(r.items[0].name, WIDGET.name);
    assertEquals(logs.length, 1);
  } finally {
    s.restore();
  }
});
