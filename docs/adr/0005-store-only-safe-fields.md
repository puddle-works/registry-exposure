# 0005. Store only fields known to be safe

## Status

Accepted, 2026-12-30 (spec version 2; the owner's choices 793-12 A to D).
Supersedes [0003](0003-what-is-hidden.md).

## Context

Version 1 of the spec stored each reply as received, with secrets, emails,
paths, the computer's name and the account's and authors' names hidden (ADR
0003). Hiding free text proved unreliable: code check rounds 6 to 9 each found a
new case, three of them leaks made by the previous fix (a username inside a
longer extension name, a home folder with an accented letter, account words
split across typed names). The spec was revised to store only fields known to be
safe, and never reply text.

## Decision

- Each reply is read in memory into fixed fields and dropped. Nothing of its
  text is stored, shown, logged or thrown.
- Each lookup stores only `caller`, `kind`, `extension`, `version`, `exitCode`,
  `outcome` (found, not found, denied, yanked, deprecated, error) and `error`
  (not found, denied, network, timeout, other). The schema refuses any other
  key. The web lookups' HTTP status, visibility and the signed-out private flag
  are not stored (793-12 B), and the signed-in visibility lookup is no longer
  made.
- A name or version that doesn't match the registry's pattern
  (`@collective/name` and YYYY.MM.DD.MICRO) is stored as `(other name)`.
- Every value stored is a name or version of those patterns, a number, yes, no
  or unknown, a value from a fixed list, the person's own input (which the
  parser holds to those patterns before any lookup), the run's time, or a
  summary line made by one template from those values.
- `assertSafe` (`extensions/models/_lib/safe.ts`) walks the whole result and
  refuses any string that is none of these, before anything is logged, returned
  or written. Its message names only where the value was, never the value.
- Every thrown message is fixed text, or names an input item by position or a
  count.
- whoami is read only to know whether swamp is signed in: the account's names
  are no longer read, even in memory.

## Consequences

- No hiding rules to get wrong: there is no free text to hide.
- The result says less than version 1: no yank or deprecation reason, no author,
  no HTTP status. To see a reply, look it up by hand.
- A registry reply in a new shape gives `error`/`other` or `unknown`, never a
  wrong value and never its text.
- The guard is a backstop: a code change that let a reply's text into the result
  would fail every run with the guard's message, not store the text.
