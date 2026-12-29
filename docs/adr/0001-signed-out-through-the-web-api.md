# 0001. Ask the registry's web API for the signed-out half

## Status

Accepted, 2026-12-29.

## Context

The request is to see what the registry lists, shows and lets someone pull, both
signed in and signed out. Tried with a scratch home and config folder and no
sign-in, every `swamp extension ...` command exits 1 with `auth_gate_blocked`
(`no_credential`): swamp refuses to run signed out at all. The registry's public
web API, `https://swamp-club.com/api/v1/extensions/`, answers with no
credential: the search, the extension, its version list, one version and one
version's checksum. By hand, the signed-out half was done with `curl` against
the same API.

## Decision

The signed-in half is swamp itself, with the sign-in already on the computer.
The signed-out half is plain GET requests to the web API, with no credential, no
cookie and no redirect followed, through one function that refuses any URL
outside the extensions API. Both halves ask swamp-club.com: `SWAMP_CLUB_URL` is
not passed to swamp.

## Consequences

- A signed-out run needs no credential (AC3), and nothing of the sign-in can
  reach a signed-out request.
- The two halves ask in different ways, so their replies differ in shape; the
  answers are read from each reply as its own lookup gives it.
- swamp has no command that lists versions or reads one version, so some
  signed-in answers are `unknown` (ADR 0004).
