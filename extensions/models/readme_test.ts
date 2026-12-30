/**
 * The README explains in plain words what the package is for and how to use
 * it, its limits and what it never does; the ADRs have the four parts the spec
 * asks for.
 *
 * @module
 */
import { assertEquals } from "jsr:@std/assert@1.0.19";
import { parseExtensions } from "./_lib/names.ts";

const README = Deno.readTextFileSync(
  new URL("../../README.md", import.meta.url),
);
/** The README with every run of spaces and new lines as one space. */
const FLAT = README.replace(/\s+/g, " ");

Deno.test("the README says what it is for, how it asks and what it never does", () => {
  for (
    const text of [
      "## What it is for",
      "## How it asks",
      "## What it never does",
      "the sign-in already on this computer",
      "uses no credential at all",
      "adds 1 to that version's pull count",
      "never asks for a download",
      "`unknown`",
      "(other name)",
      "No reply text is kept",
      "swamp needs a sign-in to run anything, this workflow included",
    ]
  ) {
    assertEquals(FLAT.includes(text), true, text);
  }
});

Deno.test("the README names both limits and what a refused run stores", () => {
  for (
    const text of [
      "At most **20 extensions**",
      "At most **50 versions**",
      "counted after a bare name is expanded",
      "A refused run stores nothing",
      "swamp itself records the signed-in username in its own run records",
      "If the throwaway folder can't be deleted, the run's log says so",
    ]
  ) {
    assertEquals(FLAT.includes(text), true, text);
  }
});

Deno.test("the README's example input is a valid input", () => {
  const m = README.match(/--input extensions='\\(@[^']+)'/);
  assertEquals(m !== null, true, "an example run");
  assertEquals(parseExtensions(m![1]).length >= 1, true);
});

Deno.test("each ADR has a Status, Context, Decision and Consequences", async () => {
  const dir = new URL("../../docs/adr/", import.meta.url);
  let n = 0;
  for await (const e of Deno.readDir(dir)) {
    if (!e.name.endsWith(".md")) continue;
    n++;
    assertEquals(/^\d{4}-[a-z0-9-]+\.md$/.test(e.name), true, e.name);
    const text = await Deno.readTextFile(new URL(e.name, dir));
    for (
      const h of ["## Status", "## Context", "## Decision", "## Consequences"]
    ) {
      assertEquals(text.includes(h), true, `${e.name}: ${h}`);
    }
  }
  assertEquals(n >= 4, true);
});
