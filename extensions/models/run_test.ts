/**
 * Tests of `run` and the `run` method against the fixture registry: the
 * acceptance criteria AC1 to AC4, swamp's environment and commands, the
 * throwaway folder, the version cap and the failures.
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
import { type Body, io, model, type Result, run } from "./registry_exposure.ts";
import {
  ACCOUNT,
  type Fixture,
  type FixtureOptions,
  fixtureRegistry,
  NOT_SIGNED_IN,
  SAMPLE_HOME,
  WHOAMI_NOT_SIGNED_IN,
  WIDGET,
} from "./testdata/fixture_registry.ts";
import type { SwampReply } from "./_lib/signed_in.ts";

const HOST = "sample-mac.example";

interface SetUp {
  fx: Fixture;
  temps: string[];
  restore: () => void;
}

/** Points `io` at a fixture registry and a made-up computer. */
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
  io.hostname = () => HOST;
  io.makeTempDir = async () => {
    const d = await Deno.makeTempDir({ prefix: "rx-test-" });
    temps.push(d);
    return d;
  };
  io.readTextFile = () => Promise.resolve("");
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
      yankReason: "Superseded by 2026.01.03.1",
      signedIn: { listed: "unknown", readable: "unknown", pullable: "no" },
      signedOut: { listed: "yes", readable: "yes", pullable: "no" },
    });
    assertEquals(versionOf(body, "@example/widget", "2026.01.03.1"), {
      version: "2026.01.03.1",
      yanked: "no",
      yankReason: null,
      signedIn: { listed: "yes", readable: "yes", pullable: "yes" },
      signedOut: { listed: "yes", readable: "yes", pullable: "yes" },
    });
    assertEquals(item.extension, {
      signedIn: { listed: "yes", readable: "yes", visibility: "public" },
      signedOut: { listed: "yes", readable: "yes", private: "no" },
    });
    assertEquals(body.signedIn, { available: true, failure: null });
    assertStringIncludes(
      body.summary.join("\n"),
      "@example/widget 2026.01.01.1 yanked: signed in listed unknown, readable unknown, pullable no; signed out listed yes, readable yes, pullable no.",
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
    const pulls = s.fx.swampCalls.filter((c) => c.args[1] === "pull");
    assertEquals(pulls.length, 1);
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
    assertEquals(v.signedIn, {
      listed: "unknown",
      readable: "unknown",
      pullable: "unknown",
    });
    assertEquals(v.signedOut, {
      listed: "yes",
      readable: "yes",
      pullable: "no",
    });
    assertEquals(body.signedIn.available, false);
    assertEquals(body.signedIn.failure?.kind, "not-signed-in");
    assertEquals(s.fx.swampCalls.length, 1);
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
        ? { status: 500, body: "oops" }
        : undefined,
  });
  try {
    const body = await run({ extensions: "@example/widget@2026.01.01.1" }, {});
    assertEquals(body.items[0].versions[0].signedOut.listed, "unknown");
    assertEquals(
      body.failures.some((f) => f.kind === "server-error"),
      true,
    );
  } finally {
    t.restore();
  }
});

Deno.test("AC2: every lookup is stored with its exit code or status and its exact reply", async () => {
  const s = setUp();
  const seenWeb = new Map<string, { status: number; body: string }>();
  const seenSwamp: Array<{ args: string[]; reply: SwampReply }> = [];
  const web = io.fetchRegistry;
  const sw = io.runSwamp;
  io.fetchRegistry = async (url) => {
    const r = await web(url);
    if ("status" in r) seenWeb.set(url, r);
    return r;
  };
  io.runSwamp = async (args, o) => {
    const r = await sw(args, o);
    seenSwamp.push({ args, reply: r });
    return r;
  };
  try {
    const body = await run({ extensions: "@example/widget" }, {});
    const lookups = body.items[0].lookups;
    const webLookups = lookups.filter((l) => l.caller === "signed-out");
    const swampLookups = lookups.filter((l) => l.caller === "signed-in");
    assertEquals(webLookups.length, seenWeb.size);
    for (const l of webLookups) {
      const got = seenWeb.get(l.asked.replace(/^GET /, ""))!;
      assertEquals(l.httpStatus, got.status);
      assertEquals(l.exitCode, null);
      if (l.hidden.length === 0) assertEquals(l.body, got.body);
    }
    // whoami is not a lookup of an extension, and is never stored.
    assertEquals(swampLookups.length, seenSwamp.length - 1);
    for (const l of swampLookups) {
      const got = seenSwamp.find((c) =>
        l.asked.startsWith(`swamp ${c.args.slice(0, 3).join(" ")}`)
      )!;
      assertEquals(l.exitCode, got.reply.code);
      assertEquals(l.httpStatus, null);
      if (l.hidden.length === 0) {
        assertEquals(l.stdout, got.reply.stdout);
        assertEquals(l.stderr, got.reply.stderr);
      }
    }
    const failedPull = swampLookups.find((l) =>
      l.kind === "pull-check" && l.version === "2026.01.01.1"
    )!;
    assertEquals(failedPull.exitCode, 1);
    assertStringIncludes(failedPull.stderr!, "HTTP 410");
  } finally {
    s.restore();
  }
});

Deno.test("AC2: a reply of 900 KB is stored whole", async () => {
  const big = JSON.stringify({
    name: "@example/widget",
    version: { version: "2026.01.03.1", yankedAt: null, yankReason: null },
    pad: "x".repeat(900 * 1024),
  });
  const s = setUp({
    web: (u) =>
      u.endsWith("@2026.01.03.1") ? { status: 200, body: big } : undefined,
  });
  try {
    const body = await run({ extensions: "@example/widget@2026.01.03.1" }, {});
    const l = body.items[0].lookups.find((x) => x.kind === "version")!;
    assertEquals(l.body, big);
    assertEquals(body.items[0].versions[0].signedOut.readable, "yes");
  } finally {
    s.restore();
  }
});

Deno.test("AC3: a signed-out run needs no credential", async () => {
  const s = setUp({ account: null }, { PATH: "/bin", HOME: "/h" });
  try {
    const body = await run({ extensions: "@example/widget" }, {});
    for (const v of body.items[0].versions) {
      for (const a of Object.values(v.signedOut)) assert(a !== "unknown");
    }
    assertEquals(body.items[0].extension.signedOut.listed, "yes");
    for (const u of s.fx.webCalls) {
      assert(u.startsWith("https://swamp-club.com/api/v1/extensions/"), u);
    }
    assertEquals(model.globalArguments.shape, {});
  } finally {
    s.restore();
  }
});

Deno.test("AC4: no sign-in value, email, path, host or account name is stored or logged", async () => {
  const KEY = "sk-made-up-api-key-0123456789";
  const echo = [
    ACCOUNT.username,
    ACCOUNT.name,
    ACCOUNT.email,
    KEY,
    "Bearer abcdefghijklmnopqrst",
    "https://store.example/a.tgz?X-Goog-Signature=abcdef123456&X-Goog-Credential=svc%40example.iam",
    `${SAMPLE_HOME}/dev/thing`,
    HOST,
    "sample-mac",
  ].join(" | ");
  const s = setUp({
    extensions: [{
      name: "@example/widget",
      description: echo,
      versions: [{
        version: "2026.01.01.1",
        yankReason: `Ask ${ACCOUNT.email} or ${ACCOUNT.username}`,
      }, { version: "2026.01.02.1" }],
    }],
    swamp: (args) =>
      args[1] === "pull"
        ? {
          code: 0,
          stdout: JSON.stringify({
            warnings: [{
              file: `${args[args.indexOf("--repo-dir") + 1]}/x.ts`,
            }],
          }) + "\n",
          stderr: `${echo}\n`,
        }
        : undefined,
  }, {
    PATH: "/bin",
    HOME: SAMPLE_HOME,
    SWAMP_API_KEY: KEY,
    TMPDIR: "/var/folders/xy/T/",
  });
  const logs: string[] = [];
  try {
    const body = await run({ extensions: "@example/widget" }, {});
    const writes: Record<string, unknown>[] = [];
    await model.methods.run.execute({ extensions: "@example/widget" }, {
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
    for (
      const text of [
        JSON.stringify(body),
        JSON.stringify(writes),
        logs.join("\n"),
      ]
    ) {
      for (
        const bad of [
          ACCOUNT.username,
          ACCOUNT.name,
          ACCOUNT.email,
          KEY,
          "abcdefghijklmnopqrst",
          "abcdef123456",
          "svc%40example",
          "/Users/",
          HOST,
          "sample-mac",
          "rx-test-",
          "pub-person",
          "Pub Person",
        ]
      ) {
        assertEquals(text.includes(bad), false, `${bad} is stored or logged`);
      }
    }
    const json = JSON.stringify(body);
    for (
      const kind of [
        "account",
        "email",
        "secret",
        "signature",
        "home-folder",
        "computer-name",
        "author",
        "temporary-folder",
      ]
    ) {
      assertStringIncludes(json, `(hidden: ${kind})`);
    }
    const info = body.items[0].lookups.find((l) =>
      l.caller === "signed-out" && l.kind === "info"
    )!;
    assert(info.hidden.length > 0);
    assert(info.hidden.every((h) => h.in === "body" && h.line === 1));
    assertEquals(
      versionOf(body, "@example/widget", "2026.01.01.1").yankReason,
      "Ask (hidden: email) or (hidden: account)",
    );
  } finally {
    s.restore();
  }
});

Deno.test("a whoami that fails any other way stops the signed-in half", async () => {
  const replies: SwampReply[] = [
    { code: -1, stdout: "", stderr: "", timedOut: true },
    { code: 1, stdout: "", stderr: "500 Internal Server Error" },
    { code: 0, stdout: '{"authenticated": true}', stderr: "" },
    { code: 0, stdout: "not json", stderr: "" },
    { code: 0, stdout: '{"username": ""}', stderr: "" },
  ];
  for (const reply of replies) {
    const s = setUp({
      swamp: (args) => args[0] === "auth" ? reply : undefined,
      extensions: [{
        name: "@example/widget",
        description: `by ${ACCOUNT.email}`,
        versions: [{ version: "2026.02.01.1" }],
      }],
    });
    try {
      const body = await run({ extensions: "@example/widget" }, {});
      assertEquals(body.signedIn.failure?.kind, "whoami-failed");
      assertEquals(s.fx.swampCalls.length, 1);
      assertEquals(
        body.items[0].lookups.filter((l) => l.caller === "signed-in").length,
        0,
      );
      assertEquals(JSON.stringify(body).includes(ACCOUNT.email), false);
      assertEquals(body.items[0].versions[0].signedOut.readable, "yes");
    } finally {
      s.restore();
    }
  }
});

Deno.test("a typed collective that is also the account's name stays as typed everywhere", async () => {
  const s = setUp({
    account: { ...ACCOUNT, username: "example" },
    author: { username: "example", displayName: "Example" },
  });
  try {
    const body = await run({ extensions: "@example/widget" }, {});
    const json = JSON.stringify(body);
    assertEquals(json.includes("(hidden: account)"), false);
    assertEquals(body.items[0].name, "@example/widget");
    assertStringIncludes(json, "(hidden: author)");
    assertStringIncludes(
      body.items[0].lookups.find((l) => l.kind === "info")!.body ??
        body.items[0].lookups.find((l) => l.kind === "info")!.stdout!,
      "@example/widget",
    );
  } finally {
    s.restore();
  }
});

Deno.test("a HOME of / hides no slash", async () => {
  const s = setUp({}, { PATH: "/bin", HOME: "/" });
  try {
    const body = await run({ extensions: "@example/widget@2026.01.03.1" }, {});
    const l = body.items[0].lookups.find((x) =>
      x.caller === "signed-out" && x.kind === "version"
    )!;
    assertEquals(l.hidden, []);
    assertStringIncludes(l.body!, "@example/widget");
  } finally {
    s.restore();
  }
});

Deno.test("swamp gets only PATH, HOME, TMPDIR, the sign-in variables and telemetry off", async () => {
  const s = setUp({}, {
    PATH: "/bin",
    HOME: SAMPLE_HOME,
    TMPDIR: "/tmp/elsewhere",
    SWAMP_API_KEY: "sk-made-up-0123456789",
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
        SWAMP_API_KEY: "sk-made-up-0123456789",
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
          "extension visibility",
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

Deno.test("a 200 without the field it should have is a failure, never a yes", async () => {
  const s = setUp({
    web: (u) =>
      /@2026\.01\.03\.1(\/checksum)?$/.test(u)
        ? { status: 200, body: '{"error":"x"}' }
        : undefined,
  });
  try {
    const body = await run({ extensions: "@example/widget@2026.01.03.1" }, {});
    const v = body.items[0].versions[0];
    assertEquals(v.signedOut.readable, "unknown");
    assertEquals(v.signedOut.pullable, "unknown");
    assertEquals(
      body.failures.filter((f) => f.kind === "failed").length,
      2,
    );
  } finally {
    s.restore();
  }
});

Deno.test("no swamp, or swamp too slow, stops the signed-in half with its kind", async () => {
  const cases: Array<[SwampReply, string]> = [
    [{ code: -1, stdout: "", stderr: "", notFound: true }, "no-swamp"],
    [NOT_SIGNED_IN, "not-signed-in"],
    [WHOAMI_NOT_SIGNED_IN, "not-signed-in"],
  ];
  for (const [reply, kind] of cases) {
    const s = setUp({ swamp: () => reply });
    try {
      const body = await run({ extensions: "@example/widget" }, {});
      assertEquals(body.signedIn.failure?.kind, kind);
      assertEquals(s.fx.swampCalls.length, 1);
    } finally {
      s.restore();
    }
  }
  const t = setUp({
    swamp: (a) =>
      a[1] === "info"
        ? { code: -1, stdout: "", stderr: "", timedOut: true }
        : undefined,
  });
  try {
    const body = await run({ extensions: "@example/widget@2026.01.03.1" }, {});
    const info = body.items[0].lookups.find((l) =>
      l.caller === "signed-in" && l.kind === "info"
    )!;
    assertEquals(info.failure?.kind, "timeout");
    assertEquals(body.items[0].versions[0].signedIn.readable, "unknown");
    assertEquals(body.items[0].versions[0].signedIn.pullable, "yes");
  } finally {
    t.restore();
  }
});

Deno.test("the registry unreachable or rate-limiting stops the signed-out half", async () => {
  for (
    const [reply, kind] of [
      [{ error: "unreachable" }, "unreachable"],
      [{ status: 429, body: "slow down" }, "rate-limited"],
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
      assertEquals(out[0].failure?.kind, kind);
      for (const v of body.items[0].versions) {
        assertEquals(v.signedOut, {
          listed: "unknown",
          readable: "unknown",
          pullable: "unknown",
        });
      }
      assertEquals(body.items[0].versions[0].signedIn.pullable, "yes");
    } finally {
      s.restore();
    }
  }
  const t = setUp({
    web: (u) =>
      u.endsWith("/checksum") ? { status: 503, body: "busy" } : undefined,
  });
  try {
    const body = await run({ extensions: "@example/widget" }, {});
    assertEquals(
      body.failures.filter((f) => f.kind === "server-error").length,
      3,
    );
  } finally {
    t.restore();
  }
});

Deno.test("an extension that doesn't exist answers no where it can", async () => {
  const s = setUp();
  try {
    const body = await run({ extensions: "@example/nothing" }, {});
    const item = body.items[0];
    assertEquals(item.versions, []);
    assertEquals(item.extension, {
      signedIn: { listed: "no", readable: "no", visibility: "not-visible" },
      signedOut: { listed: "no", readable: "no", private: "unknown" },
    });
    assertEquals(body.failures, []);
  } finally {
    s.restore();
  }
});

Deno.test("the run method stores one result with the arguments, the time and the body", async () => {
  const s = setUp();
  try {
    const writes: Array<{ spec: string; data: Record<string, unknown> }> = [];
    await model.methods.run.execute({ extensions: "@example/widget" }, {
      globalArgs: {},
      writeResource: (spec, name, data) => {
        writes.push({ spec, data });
        return Promise.resolve({ name });
      },
    });
    assertEquals(writes.length, 1);
    const r = writes[0].data as unknown as Result;
    assertEquals(r.args, { extensions: "@example/widget" });
    assert(!Number.isNaN(Date.parse(r.ranAt)));
    assertEquals(r.registry, "https://swamp-club.com");
    assertEquals(r.counts.extensions, 1);
    assertEquals(r.counts.versions, 3);
    assertEquals(r.counts.lookups, r.items[0].lookups.length);
    assertEquals(r.items[0].name, WIDGET.name);
  } finally {
    s.restore();
  }
});

Deno.test("AC4: values after a JSON-escaped line break are hidden in stored replies", async () => {
  const ghp = "ghp_" + "A".repeat(36);
  const s = setUp({
    extensions: [{
      ...WIDGET,
      description:
        `Notes\n${ACCOUNT.username} wrote this\n${ghp}\n\tsample-mac`,
    }],
  });
  try {
    const body = await run({ extensions: "@example/widget@2026.01.03.1" }, {});
    const stored = JSON.stringify(body);
    for (const leak of [ACCOUNT.username, ghp, "sample-mac"]) {
      assertEquals(stored.includes(leak), false, leak);
    }
    for (const l of body.items[0].lookups) {
      if (l.httpStatus === 200) JSON.parse(l.body!);
      if (l.exitCode === 0 && l.kind !== "pull-check") JSON.parse(l.stdout!);
    }
  } finally {
    s.restore();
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

Deno.test("a checksum that says yanked makes the version yanked, whatever the version read says", async () => {
  const s = setUp({
    web: (url) =>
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
        : undefined,
  });
  try {
    const body = await run({ extensions: "@example/widget@2026.01.01.1" }, {});
    const v = body.items[0].versions[0];
    assertEquals(v.yanked, "yes");
    assertEquals(v.yankReason, "Superseded by 2026.01.03.1");
  } finally {
    s.restore();
  }
});

Deno.test("an error making the throwaway folder is thrown hidden", async () => {
  const s = setUp();
  io.makeTempDir = () =>
    Promise.reject(new Error(`could not make a folder in ${SAMPLE_HOME}/tmp`));
  try {
    const e = await assertRejects(
      () => run({ extensions: "@example/widget" }, {}),
      Error,
    );
    assertEquals(e.message.includes(SAMPLE_HOME), false, e.message);
  } finally {
    s.restore();
  }
});

Deno.test("AC4: a yank reason with a backslash before a value to hide is stored hidden", async () => {
  const ghp = "ghp_" + "A".repeat(36);
  const reasons = [
    `Ask CORP\\${ACCOUNT.username}`,
    "Ask \\other@example.org",
    `Leaked \\${ghp}`,
  ];
  const s = setUp({
    extensions: [{
      name: "@example/widget",
      versions: [
        ...reasons.map((r, i) => ({
          version: `2026.01.0${i + 1}.1`,
          yankReason: r,
        })),
        { version: "2026.01.09.1" },
      ],
    }],
  });
  try {
    const body = await run({ extensions: "@example/widget" }, {});
    const stored = JSON.stringify(body);
    for (const leak of [ACCOUNT.username, "other@example.org", ghp]) {
      assertEquals(stored.includes(leak), false, leak);
    }
    assertEquals(
      body.items[0].versions.filter((v) => v.yanked === "yes").length,
      3,
    );
  } finally {
    s.restore();
  }
});

Deno.test("AC4: an email just after a \\u escape is hidden in stored replies", async () => {
  const s = setUp({
    extensions: [{
      ...WIDGET,
      description: "Contact:\u0001someone.else@example.org",
    }],
  });
  try {
    const body = await run({ extensions: "@example/widget@2026.01.03.1" }, {});
    assertEquals(JSON.stringify(body).includes("someone.else"), false);
  } finally {
    s.restore();
  }
});

Deno.test("a yank reason known only from swamp's pull is stored as text, not JSON", async () => {
  const s = setUp({
    extensions: [{
      name: "@example/widget",
      private: true,
      versions: [
        { version: "2026.01.01.1", yankReason: 'Use "v2"\nnow' },
        { version: "2026.01.02.1" },
      ],
    }],
  });
  try {
    const body = await run({ extensions: "@example/widget@2026.01.01.1" }, {});
    const v = body.items[0].versions[0];
    assertEquals(v.yanked, "yes");
    assertEquals(v.yankReason, 'Use "v2"\nnow');
  } finally {
    s.restore();
  }
});

Deno.test("AC4: a token after Bearer and a line break, and an email before a hyphen, are stored hidden", async () => {
  const ghp = "ghp_" + "A".repeat(36);
  const s = setUp({
    extensions: [{
      name: "@example/widget",
      versions: [
        {
          version: "2026.01.01.1",
          yankReason: `Leaked Authorization: Bearer\n${ghp}`,
        },
        {
          version: "2026.01.02.1",
          yankReason: "Ask other@example.org- thanks",
        },
        { version: "2026.01.03.1" },
      ],
    }],
  });
  try {
    const body = await run({ extensions: "@example/widget" }, {});
    const stored = JSON.stringify(body);
    for (const leak of [ghp, "other@example.org"]) {
      assertEquals(stored.includes(leak), false, leak);
    }
  } finally {
    s.restore();
  }
});

Deno.test("AC4: a typed name holding the account's name is kept as typed in every reply", async () => {
  for (
    const name of [
      "@acme-labs/widget",
      "@acme_labs/widget",
      "@example/acme-tools",
    ]
  ) {
    const s = setUp({
      account: { ...ACCOUNT, username: "acme" },
      extensions: [{ ...WIDGET, name }],
    });
    try {
      const body = await run({ extensions: `${name}@2026.01.03.1` }, {});
      const stored = JSON.stringify(body);
      assertEquals(
        /\(hidden: account\)[-_]|[-_]\(hidden: account\)/.test(stored),
        false,
        name,
      );
      assertStringIncludes(body.items[0].lookups[1].stdout ?? "", name);
    } finally {
      s.restore();
    }
  }
});

Deno.test("AC4: a Bearer token followed by a URL escape or an @ is stored hidden", async () => {
  const s = setUp({
    extensions: [{
      name: "@example/widget",
      versions: [
        {
          version: "2026.01.01.1",
          yankReason:
            "Bearer abcdefghijklmnopqrst%3D%3D and Bearer qrstuvwxyzabcdefghij@registry",
        },
        { version: "2026.01.02.1" },
      ],
    }],
  });
  try {
    const body = await run({ extensions: "@example/widget" }, {});
    const stored = JSON.stringify(body);
    for (const leak of ["abcdefghijklmnopqrst", "qrstuvwxyzabcdefghij"]) {
      assertEquals(stored.includes(leak), false, leak);
    }
  } finally {
    s.restore();
  }
});

Deno.test("AC4: a typed name that looks like a token or a home folder is kept as typed in replies", async () => {
  for (const name of ["@swamp_community/widget", "@example/home/widget"]) {
    const s = setUp({ extensions: [{ ...WIDGET, name }] });
    try {
      const body = await run({ extensions: `${name}@2026.01.03.1` }, {});
      for (const l of body.items[0].lookups) {
        for (const t of [l.stdout, l.stderr, l.body]) {
          if (t) {
            assertEquals(
              /\(hidden: (secret|home-folder)\)/.test(t),
              false,
              `${name}: ${l.asked}`,
            );
          }
        }
      }
      assertStringIncludes(body.items[0].lookups[1].stdout ?? "", name);
    } finally {
      s.restore();
    }
  }
});

Deno.test("AC2: a typed name is kept as typed in replies that name it with a full stop or a version", async () => {
  const name = "@example/home/widget";
  for (
    const opts of [
      { extensions: [] },
      { extensions: [{ ...WIDGET, name }] },
    ]
  ) {
    const s = setUp(opts);
    try {
      const body = await run({ extensions: `${name}@2026.09.09.1` }, {});
      for (const l of body.items[0].lookups) {
        for (const t of [l.stdout, l.stderr, l.body]) {
          if (t) {
            assertEquals(
              /\(hidden: (home-folder|secret|account)\)/.test(t),
              false,
              `${l.asked}: ${t}`,
            );
          }
        }
      }
    } finally {
      s.restore();
    }
  }
});

Deno.test("AC4: a home folder with any letters, and an account name made of typed words, are stored hidden", async () => {
  const homes = ["éric", "ann@corp.example.com", "%61nn"].map((u) =>
    ["", "home", u].join("/")
  );
  const reasons = [
    ...homes.map((h) => `Built in ${h}/dev`),
    `Yanked by ${ACCOUNT.name}`,
    `Yanked by ${ACCOUNT.username}`,
  ];
  const s = setUp({
    extensions: [{
      name: "@sample/user",
      versions: [
        ...reasons.map((r, i) => ({
          version: `2026.01.0${i + 1}.1`,
          yankReason: r,
        })),
        { version: "2026.01.09.1" },
      ],
    }],
  });
  try {
    const body = await run({ extensions: "@sample/user" }, {});
    const stored = JSON.stringify(body);
    for (
      const leak of [
        "éric",
        "corp.example.com",
        "%61nn",
        ACCOUNT.name,
        ACCOUNT.username,
      ]
    ) {
      assertEquals(stored.includes(leak), false, leak);
    }
    assertEquals(
      body.items[0].versions.filter((v) => v.yanked === "yes").length,
      reasons.length,
    );
    assertEquals(body.items[0].name, "@sample/user");
  } finally {
    s.restore();
  }
});

Deno.test("AC2: a typed name in a link or an address is kept as typed in replies", async () => {
  const name = "@example/home/widget";
  const reasons = [
    `see [${name}](https://example.com/x) instead`,
    `https://swamp-club.com/extensions/${name}#readme`,
    `${name}?tab=files`,
  ];
  const s = setUp({
    extensions: [{
      name,
      versions: [
        ...reasons.map((r, i) => ({
          version: `2026.01.0${i + 1}.1`,
          yankReason: r,
        })),
        { version: "2026.01.09.1" },
      ],
    }],
  });
  try {
    const body = await run({ extensions: name }, {});
    const got = body.items[0].versions.map((v) => v.yankReason).filter(Boolean);
    assertEquals(got.sort(), [...reasons].sort());
    for (const l of body.items[0].lookups) {
      for (const t of [l.stdout, l.stderr, l.body]) {
        if (t) {
          assertEquals(
            /\(hidden: (home-folder|secret|account)\)/.test(t),
            false,
            `${l.asked}: ${t}`,
          );
        }
      }
    }
  } finally {
    s.restore();
  }
});

Deno.test("AC4: a typed name that starts a longer name hides the account and host in the rest", async () => {
  const s = setUp({
    extensions: [
      {
        name: "@example/sample",
        versions: [
          {
            version: "2026.01.01.1",
            yankReason: `Moved to @example/${ACCOUNT.username}`,
          },
          { version: "2026.01.09.1" },
        ],
      },
      {
        name: `@example/${ACCOUNT.username}-tools`,
        versions: [{ version: "2026.01.09.1" }],
      },
      { name: "@example/sample-mac", versions: [{ version: "2026.01.09.1" }] },
    ],
  });
  try {
    const body = await run({ extensions: "@example/sample" }, {});
    const stored = JSON.stringify(body);
    for (const leak of [ACCOUNT.username, "sample-mac"]) {
      assertEquals(stored.includes(leak), false, leak);
    }
    assertEquals(body.items[0].name, "@example/sample");
  } finally {
    s.restore();
  }
});
