/**
 * Tests of what is hidden in a stored reply (793-2 A): each kind replaced by
 * `(hidden: KIND)` and listed with its line, the rest of the reply unchanged.
 *
 * All values are made up.
 *
 * @module
 */
import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import { OTHER_HOME, SAMPLE_HOME } from "./testdata/fixture_registry.ts";
import { type HideConfig, makeHider } from "./_lib/hide.ts";

const CONFIG: HideConfig = {
  secrets: ["sk-made-up-0123456789abcdef"],
  accountWords: ["sample-user", "Sample User", "someone@example.com"],
  keepWords: ["example", "widget"],
  homes: [SAMPLE_HOME],
  tempDirs: ["/var/folders/xy/T/registry-exposure-abc"],
  hostnames: ["sample-mac.example", "sample-mac"],
};

Deno.test("a reply with nothing to hide is kept byte for byte", () => {
  const { hide } = makeHider(CONFIG);
  const reply = '{\n  "name": "@example/widget",\n  "x": "  spaces  "\n}\n';
  assertEquals(hide(reply), { text: reply, hidden: [] });
});

Deno.test("each kind is hidden and listed with its line", () => {
  const { hide } = makeHider(CONFIG);
  const reply = [
    '{"author": {"username": "pub-person", "displayName": "Pub Person"},', // 1
    ' "key": "sk-made-up-0123456789abcdef",', // 2
    ' "mail": "someone.else@example.org",', // 3
    ' "by": "sample-user did it, Sample User too",', // 4
    ` "path": "${SAMPLE_HOME}/dev/x and ${OTHER_HOME}/y",`, // 5
    ' "tmp": "/var/folders/xy/T/registry-exposure-abc/pull-1/a.ts",', // 6
    ' "tmp2": "/private/var/folders/zz/T/swamp_pull_1/b.ts",', // 7
    ' "host": "built on sample-mac today",', // 8
    ' "url": "https://store.example/a.tgz?X-Goog-Signature=abc123&ok=1",', // 9
    ' "tok": "Bearer abcdefghijklmnop"}', // 10
  ].join("\n");
  const { text, hidden } = hide(reply);
  const lines = text.split("\n");
  assertEquals(
    lines[0],
    '{"author": {"username": "(hidden: author)", "displayName": "(hidden: author)"},',
  );
  assertEquals(lines[1], ' "key": "(hidden: secret)",');
  assertEquals(lines[2], ' "mail": "(hidden: email)",');
  assertEquals(
    lines[3],
    ' "by": "(hidden: account) did it, (hidden: account) too",',
  );
  assertEquals(
    lines[4],
    ' "path": "(hidden: home-folder)/dev/x and (hidden: home-folder)/y",',
  );
  assertEquals(lines[5], ' "tmp": "(hidden: temporary-folder)/pull-1/a.ts",');
  assertEquals(lines[6], ' "tmp2": "(hidden: temporary-folder)",');
  assertEquals(lines[7], ' "host": "built on (hidden: computer-name) today",');
  assertEquals(
    lines[8],
    ' "url": "https://store.example/a.tgz?X-Goog-Signature=(hidden: signature)&ok=1",',
  );
  assertEquals(lines[9], ' "tok": "(hidden: secret)"}');
  assertEquals(
    hidden.map((h) => `${h.line}:${h.kind}`),
    [
      "1:author",
      "1:author",
      "2:secret",
      "3:email",
      "4:account",
      "4:account",
      "5:home-folder",
      "5:home-folder",
      "6:temporary-folder",
      "7:temporary-folder",
      "8:computer-name",
      "9:signature",
      "10:secret",
    ],
  );
});

Deno.test("account words are matched whole and case ignored", () => {
  const { hide } = makeHider(CONFIG);
  assertEquals(hide("SAMPLE-USER x").text, "(hidden: account) x");
  assertEquals(hide("notsample-userx").text, "notsample-userx");
});

Deno.test("an account word the person typed is left as typed", () => {
  const { hide } = makeHider({
    ...CONFIG,
    accountWords: ["example", "sample-user"],
  });
  assertEquals(
    hide('{"name": "@example/widget", "owner": "sample-user"}').text,
    '{"name": "@example/widget", "owner": "(hidden: account)"}',
  );
});

Deno.test("author fields stay hidden even when they are a typed word", () => {
  const { hide } = makeHider(CONFIG);
  assertEquals(
    hide('{"username": "example"}').text,
    '{"username": "(hidden: author)"}',
  );
});

Deno.test("a value shorter than 3 characters is never hidden", () => {
  const { hide } = makeHider({
    ...CONFIG,
    homes: ["/"],
    accountWords: ["ab"],
    secrets: ["x"],
    hostnames: ["h"],
    tempDirs: ["/"],
  });
  const reply = '{"a": "/b/c", "b": "ab x h"}';
  assertEquals(hide(reply).text, reply);
});

Deno.test("an email-looking extension and version is not an email", () => {
  const { hide } = makeHider(CONFIG);
  const reply =
    "[https://swamp-club.com/api/v1/extensions/%40example%2Fwidget@2026.01.01.1/checksum] @example/widget@2026.01.01.1";
  assertEquals(hide(reply).text, reply);
});

Deno.test("hideText hides a string without listing", () => {
  const { hideText } = makeHider(CONFIG);
  assertEquals(
    hideText("Superseded; ask someone@example.com or sample-user"),
    "Superseded; ask (hidden: email) or (hidden: account)",
  );
});

Deno.test("other token shapes are secrets", () => {
  const { hide } = makeHider(CONFIG);
  const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4eHh4eHgifQ.c2lnbmF0dXJlLXg";
  const ghp = "ghp_" + "A".repeat(36);
  const pat = "github_pat_" + "B".repeat(40);
  const swamp = "swamp_" + "c".repeat(24);
  const { text } = hide(`${jwt} ${ghp} ${pat} ${swamp}`);
  assertEquals(
    text,
    "(hidden: secret) (hidden: secret) (hidden: secret) (hidden: secret)",
  );
});

Deno.test("a value after a JSON-escaped line break or tab is still hidden, and the JSON stays valid", () => {
  const { hide } = makeHider(CONFIG);
  const ghp = "ghp_" + "A".repeat(36);
  const description = [
    "Notes",
    "sample-user wrote this",
    ghp,
    "\tswamp_abcdefghijkl",
    "Bearer abcdefghijklmnop",
    "built on sample-mac",
    "someone.else@example.org",
    "\tSample User",
  ].join("\n");
  const reply = JSON.stringify({ description });
  const out = hide(reply);
  for (
    const leak of [
      "sample-user",
      ghp,
      "swamp_abcdefghijkl",
      "abcdefghijklmnop",
      "sample-mac",
      "someone.else",
      "Sample User",
    ]
  ) {
    assertEquals(out.text.includes(leak), false, leak);
  }
  const back = JSON.parse(out.text).description as string;
  assertEquals(back.split("\n"), [
    "Notes",
    "(hidden: account) wrote this",
    "(hidden: secret)",
    "\t(hidden: secret)",
    "(hidden: secret)",
    "built on (hidden: computer-name)",
    "(hidden: email)",
    "\t(hidden: account)",
  ]);
});

Deno.test("an author field holding an email is hidden whole", () => {
  const { hide } = makeHider(CONFIG);
  const out = hide('{"displayName":"Pub Person pub@example.org"}');
  assertEquals(out.text, '{"displayName":"(hidden: author)"}');
  assertEquals(out.hidden, [{ line: 1, kind: "author" }]);
});

Deno.test("a value after an escaped backslash, slash or quote is still hidden", () => {
  const { hide } = makeHider(CONFIG);
  const reply = JSON.stringify({
    a: "C:\\sample-user\\x",
    b: '"someone.else@example.org"',
    c: "x\\Sample User",
  });
  const out = hide(reply);
  for (const leak of ["sample-user", "someone.else", "Sample User"]) {
    assertEquals(out.text.includes(leak), false, leak);
  }
  JSON.parse(out.text);
});

Deno.test("plain text: a value after a real backslash is hidden", () => {
  const { hideText } = makeHider(CONFIG);
  const ghp = "ghp_" + "A".repeat(36);
  const out = hideText(
    `Ask CORP\\sample-user, Ask \\other@example.org, Leaked \\${ghp}`,
  );
  for (const leak of ["sample-user", "other@example.org", ghp]) {
    assertEquals(out.includes(leak), false, leak);
  }
});

Deno.test("a reply: a value is hidden whatever JSON escape comes before it, and the JSON stays valid", () => {
  const { hide } = makeHider({ ...CONFIG, accountWords: ["testword"] });
  const raw = JSON.stringify({
    a: "CORP\\testword",
    b: "\ttestword",
    c: "\u0001someone.else@example.org",
    d: "\u0001testword",
  });
  assertEquals(raw.includes("\\u0001someone"), true);
  const out = hide(raw);
  for (const leak of ["testword", "someone.else"]) {
    assertEquals(out.text.includes(leak), false, leak);
  }
  assertEquals(JSON.parse(out.text), {
    a: "CORP\\(hidden: account)",
    b: "\t(hidden: account)",
    c: "\u0001(hidden: email)",
    d: "\u0001(hidden: account)",
  });
});

Deno.test("every value is hidden in every place it can stand, in a reply and in plain text", () => {
  const { hide, hideText } = makeHider(CONFIG);
  const ghp = "ghp_" + "A".repeat(36);
  const values = [
    "sample-user",
    "Sample User",
    "someone@example.com",
    "other.person@example.org",
    ghp,
    "swamp_abcdefghijkl",
    "sample-mac",
    "sk-made-up-0123456789abcdef",
  ];
  const before = [
    "",
    " ",
    "\n",
    "\t",
    "\\",
    "\u0001",
    "/",
    "(",
    "'",
    '"',
    "é",
    "\\n",
    "\\u0001",
    "_",
    "-",
    "Bearer\n",
  ];
  const after = ["", " ", "\n", ".", ",", "\\", '"', ")", "-", "_", "-x"];
  for (const v of values) {
    for (const b of before) {
      for (const a of after) {
        const text = `Note:${b}${v}${a} end`;
        const plain = hideText(text);
        assertEquals(plain.includes(v), false, `plain ${JSON.stringify(text)}`);
        const raw = JSON.stringify({ d: text });
        const out = hide(raw);
        assertEquals(out.text.includes(v), false, `reply ${raw}`);
        const back = JSON.parse(out.text).d as string;
        assertEquals(back.includes(v), false, `decoded ${raw}`);
        const rawPlain = hideText(raw);
        assertEquals(rawPlain.includes(v), false, `raw as plain ${raw}`);
      }
    }
  }
});

Deno.test("a token on the line after Bearer is hidden, in a reply and in plain text", () => {
  const { hide, hideText } = makeHider(CONFIG);
  const ghp = "ghp_" + "A".repeat(36);
  const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4eHh4eHgifQ.c2lnbmF0dXJlLXg";
  for (const t of [ghp, "swamp_abcdefghijkl", jwt]) {
    const text = `Leaked Authorization: Bearer\n${t} here`;
    assertEquals(hideText(text).includes(t), false, t);
    const out = hide(JSON.stringify({ d: text }));
    assertEquals(out.text.includes(t), false, t);
    JSON.parse(out.text);
  }
});

Deno.test("an account name split over a line or written with two spaces is hidden", () => {
  const { hide, hideText } = makeHider(CONFIG);
  for (
    const text of ["by Sample\nUser", "by Sample  User", "by sample\tuser"]
  ) {
    assertEquals(/Sample\s+User/i.test(hideText(text)), false, text);
    const out = hide(JSON.stringify({ d: text }));
    assertEquals(/Sample\s+User/i.test(JSON.parse(out.text).d), false, text);
  }
});

Deno.test("an account word inside a typed name is left as typed; elsewhere it is hidden", () => {
  const { hide, hideText } = makeHider({
    ...CONFIG,
    accountWords: ["acme"],
    hostnames: ["widget-mac"],
    keepWords: ["acme-labs", "acme_labs", "acme-tools", "widget-mac-tools"],
  });
  const raw = JSON.stringify({
    a: "@acme-labs/widget",
    b: "@ACME_LABS/widget",
    c: "@example/acme-tools",
    d: "@example/widget-mac-tools",
    e: "by acme on widget-mac",
  });
  assertEquals(JSON.parse(hide(raw).text), {
    a: "@acme-labs/widget",
    b: "@ACME_LABS/widget",
    c: "@example/acme-tools",
    d: "@example/widget-mac-tools",
    e: "by (hidden: account) on (hidden: computer-name)",
  });
  assertEquals(
    hideText("see @acme-labs/widget, by acme"),
    "see @acme-labs/widget, by (hidden: account)",
  );
});

Deno.test("percent-encoded values and an email after Bearer and a line break are hidden whole", () => {
  const { hide, hideText } = makeHider(CONFIG);
  for (
    const text of [
      "mail other%40example.org now",
      "https://x.example/u/%40sample-user/y",
      "Bearer\nother.person@example.org",
    ]
  ) {
    const plain = hideText(text);
    for (const leak of ["other", "example.org", "sample-user"]) {
      assertEquals(plain.includes(leak), false, `${text}: ${plain}`);
    }
    const out = JSON.parse(hide(JSON.stringify({ d: text })).text).d;
    for (const leak of ["other", "example.org", "sample-user"]) {
      assertEquals(out.includes(leak), false, `${text}: ${out}`);
    }
  }
});

Deno.test("a Bearer token is hidden whatever follows it", () => {
  const { hide, hideText } = makeHider(CONFIG);
  const token = "abcdefghijklmnopqrst";
  const after = [
    "",
    "%3D%3D",
    "%22",
    "@registry",
    "==",
    "-x",
    ".",
    ",",
    '"',
    "\\",
    "\n",
    " end",
  ];
  for (const sep of [" ", "\n", "\t"]) {
    for (const a of after) {
      const text = `Authorization: Bearer${sep}${token}${a}`;
      assertEquals(hideText(text).includes(token), false, JSON.stringify(text));
      const out = hide(JSON.stringify({ d: text }));
      assertEquals(out.text.includes(token), false, JSON.stringify(text));
      JSON.parse(out.text);
    }
  }
});

Deno.test("a typed name is left as typed even where it looks like a token or a home folder", () => {
  const { hide } = makeHider({
    ...CONFIG,
    keepWords: [
      "@swamp_community/widget",
      "swamp_community",
      "widget",
      "@example/home/widget",
      "example",
      "home",
    ],
  });
  const raw = JSON.stringify({
    a: "@swamp_community/widget",
    b: "@example/home/widget",
    c: `swamp_abcdefghijkl and ${OTHER_HOME}/x`,
  });
  assertEquals(JSON.parse(hide(raw).text), {
    a: "@swamp_community/widget",
    b: "@example/home/widget",
    c: "(hidden: secret) and (hidden: home-folder)/x",
  });
});

Deno.test("a typed name is left as typed whatever stands after it", () => {
  const names = [
    "@example/home/widget",
    "@swamp_community/widget",
    "@acme-labs/widget",
    "@example/home/swamp_community",
  ];
  const { hide, hideText } = makeHider({
    ...CONFIG,
    accountWords: ["acme"],
    keepWords: names.flatMap((n) => [n, ...n.slice(1).split("/")]),
  });
  const after = ["", ".", "@2026.01.01.1", ",", ":", ")", "/x", " ", "'", "-"];
  for (const name of names) {
    for (const a of after) {
      const text = `Extension ${name}${a} was not found`;
      assertStringIncludes(hideText(text), `${name}${a}`, text);
      const out = JSON.parse(hide(JSON.stringify({ d: text })).text).d;
      assertStringIncludes(out, `${name}${a}`, text);
    }
  }
});

Deno.test("a home folder is hidden whole whatever letters or signs its name has", () => {
  const { hide, hideText } = makeHider(CONFIG);
  const users = [
    "éric",
    "zoë",
    "李雷",
    "%61nn",
    "a$b",
    "ab%cd",
    "ann@corp.example.com",
  ];
  for (const base of ["Users", "home"]) {
    for (const user of users) {
      const text = `See ${["", base, user].join("/")}/dev here`;
      for (
        const out of [
          hideText(text),
          JSON.parse(hide(JSON.stringify({ d: text })).text).d,
        ]
      ) {
        assertEquals(out.includes(user), false, `${text} -> ${out}`);
        assertEquals(out.includes("corp.example"), false, `${text} -> ${out}`);
        assertEquals(out.endsWith("/dev here"), true, `${text} -> ${out}`);
      }
    }
  }
});

Deno.test("a value made of separately typed words is still hidden", () => {
  const { hide, hideText } = makeHider({
    ...CONFIG,
    accountWords: ["Sample User", "sample-user"],
    keepWords: ["@sample/user", "sample", "user"],
  });
  const values = [
    "Sample User",
    "sample-user",
    "sample.user@sample.example",
    ["", "home", "sample"].join("/"),
  ];
  for (const v of values) {
    const text = `Ask ${v} now`;
    for (
      const out of [
        hideText(text),
        JSON.parse(hide(JSON.stringify({ d: text })).text).d,
      ]
    ) {
      assertEquals(out.includes(v), false, `${text} -> ${out}`);
    }
  }
  assertEquals(hideText("See @sample/user now"), "See @sample/user now");
});

Deno.test("a whole typed name is set aside, whatever signs and letters follow it", () => {
  const name = "@example/home/widget";
  const { hide, hideText } = makeHider({
    ...CONFIG,
    keepWords: ["example", "home", "widget", name],
  });
  const after = [
    "](https://example.com/x) instead",
    "#readme",
    "?tab=files",
    ":run",
    "%402026.01.01.1",
    ",@other/x",
    ";next",
    "`",
    ">more",
    "@2026.01.01.1/x",
  ];
  for (const a of after) {
    const text = `see [${name}${a}`;
    assertEquals(hideText(text), text);
    assertEquals(
      hide(JSON.stringify({ d: text })).text,
      JSON.stringify({ d: text }),
    );
  }
  const after2 = `see ${name}${["", "home", "bob"].join("/")}/x`;
  assertEquals(hideText(after2), `see ${name}(hidden: home-folder)/x`);
});

Deno.test("a home folder's name ends at brackets, backticks and other signs", () => {
  const { hideText } = makeHider(CONFIG);
  const home = ["", "home", "node"].join("/");
  for (const sign of ["`", ")", "]", ">", ",", ";", ":", "#", "?"]) {
    assertEquals(
      hideText(`run ${home}${sign}x`),
      `run (hidden: home-folder)${sign}x`,
    );
  }
  for (
    const kept of [
      ["", "home", "$USER"].join("/"),
      `https://e.example${["", "home", ""].join("/")}?a=1`,
    ]
  ) {
    assertEquals(hideText(`see ${kept} now`), `see ${kept} now`);
  }
});

Deno.test("an email whose domain has letters of any alphabet is hidden", () => {
  const { hide, hideText } = makeHider(CONFIG);
  for (
    const mail of [
      "ann@bücher.example",
      "ann@例え.example",
      "zoë@exämple.de",
      "ann@exa\u0301mple.de",
      "ann@उदाहरण.भारत",
    ]
  ) {
    assertEquals(hideText(`Mail ${mail} now`), "Mail (hidden: email) now");
    assertEquals(
      JSON.parse(hide(JSON.stringify({ d: `Mail ${mail} now` })).text).d,
      "Mail (hidden: email) now",
    );
  }
});

Deno.test("a typed name is set aside only where it ends, not as the start of a longer name", () => {
  const { hide, hideText } = makeHider({
    ...CONFIG,
    accountWords: ["sample-user", "Sample User"],
    hostnames: ["sample-mac"],
    keepWords: ["example", "sample", "ann", "@example/sample", "@example/ann"],
  });
  const cases: Array<[string, string]> = [
    ["see @example/sample-user-tools now", "sample-user"],
    ["Moved to @example/sample-user", "sample-user"],
    ["Built on @example/sample-mac", "sample-mac"],
    ["Mail @example/ann@corp.example now", "ann@corp.example"],
    ["by @example/Sample User now", "Sample User"],
  ];
  for (const [text, leak] of cases) {
    for (
      const out of [
        hideText(text),
        JSON.parse(hide(JSON.stringify({ d: text })).text).d,
      ]
    ) {
      assertEquals(out.includes(leak), false, `${text} -> ${out}`);
    }
  }
  for (const a of ["", ".", "@2026.01.01.1", "/", " now", "#readme"]) {
    const text = `see @example/sample${a}`;
    assertEquals(hideText(text), text);
  }
});
