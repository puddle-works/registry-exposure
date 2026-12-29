/**
 * Tests of the signed-out half's one way to the registry: GETs under the
 * registry's extensions API only, with no credential, cookie or redirect.
 *
 * @module
 */
import { assert, assertEquals } from "jsr:@std/assert@1.0.19";
import { stub } from "jsr:@std/testing@1.0.21/mock";
import { realFetch, urls } from "./_lib/signed_out.ts";

Deno.test("AC3: a web lookup is a plain GET with no credential", async () => {
  const seen: Array<{ url: string; init: RequestInit | undefined }> = [];
  using _f = stub(
    globalThis,
    "fetch",
    (input: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(input), init });
      return Promise.resolve(new Response('{"ok":1}', { status: 200 }));
    },
  );
  const saved = Deno.env.get("SWAMP_API_KEY");
  Deno.env.set("SWAMP_API_KEY", "sk-made-up-0123456789");
  try {
    const r = await realFetch(urls.extension("@example/widget"));
    assertEquals(r, { status: 200, body: '{"ok":1}' });
  } finally {
    if (saved === undefined) Deno.env.delete("SWAMP_API_KEY");
    else Deno.env.set("SWAMP_API_KEY", saved);
  }
  assertEquals(seen.length, 1);
  const { url, init } = seen[0];
  assertEquals(
    url,
    "https://swamp-club.com/api/v1/extensions/%40example%2Fwidget",
  );
  assertEquals(init?.method, "GET");
  assertEquals(init?.redirect, "manual");
  assertEquals(init?.credentials, "omit");
  assertEquals(init?.headers, { accept: "application/json" });
  assert(init?.signal instanceof AbortSignal);
  assert(!JSON.stringify(init).includes("sk-made-up"));
});

Deno.test("a URL outside the extensions API is never requested", async () => {
  let calls = 0;
  using _f = stub(globalThis, "fetch", () => {
    calls++;
    return Promise.resolve(new Response("", { status: 200 }));
  });
  for (
    const u of [
      "https://swamp-club.com/api/v1/other",
      "https://example.com/api/v1/extensions/x",
      "http://swamp-club.com/api/v1/extensions/x",
      "https://swamp-club.com/api/v1/extensions/%40example%2Fwidget@1.0.0/download",
    ]
  ) {
    assertEquals(await realFetch(u), { error: "failed" });
  }
  assertEquals(calls, 0);
});

Deno.test("a fetch that throws is unreachable", async () => {
  using _f = stub(
    globalThis,
    "fetch",
    () => Promise.reject(new TypeError("x")),
  );
  assertEquals(await realFetch(urls.extension("@example/widget")), {
    error: "unreachable",
  });
});

Deno.test("the URLs are the registry's, with the name encoded", () => {
  const n = "@swamp/aws/agentregistry";
  const b = "https://swamp-club.com/api/v1/extensions/";
  assertEquals(
    urls.search("agentregistry", "swamp", 2),
    `${b}search?q=agentregistry&collective=swamp&perPage=100&page=2`,
  );
  assertEquals(urls.extension(n), `${b}%40swamp%2Faws%2Fagentregistry`);
  assertEquals(
    urls.versions(n, 1),
    `${b}%40swamp%2Faws%2Fagentregistry/versions?perPage=100&page=1`,
  );
  assertEquals(
    urls.version(n, "1.0.0"),
    `${b}%40swamp%2Faws%2Fagentregistry@1.0.0`,
  );
  assertEquals(
    urls.checksum(n, "1.0.0"),
    `${b}%40swamp%2Faws%2Fagentregistry@1.0.0/checksum`,
  );
});
