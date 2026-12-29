# Probe registry replies and exposure

For a list of swamp extensions, each optionally with versions, run read-only
registry lookups (search, info, version listing and a pull check) once as the
signed-in swamp user on this computer and once signed out with no credential,
store each lookup's reply and exit code, and report for each version whether
each kind of caller can still list, read or pull it; it yanks, publishes and
changes nothing, and pull checks use a throwaway folder that is always deleted.

## What it is for

After you yank a version, change an extension's visibility or publish a new
release, you want to know what the registry still shows, and to whom: can
someone still find the old version, read it, or pull it? Signed in, you see more
than a stranger does. This package asks the registry both ways, keeps every
reply, and gives one line per version:

```text
@puddleworks/repo-inventory 2026.12.22.1 yanked: signed in listed unknown, readable unknown, pullable no; signed out listed yes, readable yes, pullable no.
```

Each answer is `yes`, `no` or `unknown`. `unknown` means no lookup for that kind
of caller answers it, or the lookup failed (the result says which).

## How it asks

- **Signed in** is swamp itself, with the sign-in already on this computer
  (`swamp auth login`, or `SWAMP_API_KEY` with `SWAMP_SIGNIN_TOKEN`). It runs
  `swamp auth whoami`, then for each extension `swamp extension search`,
  `swamp extension info`, `swamp extension visibility` (reading only) and, for
  each version, `swamp extension pull NAME@VERSION` into a throwaway folder of
  its own. The sign-in goes only to those swamp processes: the package reads a
  sign-in value only to hide it, and never shows or stores it.
- **Signed out** uses no credential at all. swamp refuses to run signed out, so
  the package asks the registry's public web API at
  `https://swamp-club.com/api/v1/extensions/` the way a stranger would: the
  search, the extension, its version list, each version and each version's
  checksum (what a pull asks first). It never asks for a download.
- swamp has no command that lists versions or reads one version, so signed in,
  an older version's `listed` and `readable` are `unknown`: swamp only speaks
  about the latest.

**A pull check adds to the pull count.** A signed-in pull of a version that can
be pulled adds 1 to that version's pull count on the registry, as pulling it by
hand does. A version that can't be pulled (yanked, say) adds nothing, and the
signed-out checksum lookup never counts. Nothing else on the registry changes.

## Run it

swamp needs a sign-in to run anything, this workflow included, so sign in first
(`swamp auth login`); signed out, `swamp workflow run` itself refuses. If the
swamp commands the package starts can't say who is signed in (a sign-in that ran
out during the run, say), the signed-out half still runs, and the signed-in
answers are `unknown`, with the reason in `signedIn.failure`.

Create the model instance the workflow runs, once:

```bash
swamp model create @puddleworks/registry-exposure registry-exposure-model
```

Then run it with the extensions to check, separated by commas, spaces or new
lines. A bare name checks every version the registry lists, and the latest;
`@collective/name@VERSION` checks only that version (repeat the name for more).
VERSION is swamp's form, YYYY.MM.DD.MICRO, such as `2026.12.22.1`:

```bash
swamp workflow run @puddleworks/registry-exposure \
  --input extensions='\@puddleworks/repo-inventory@2026.12.22.1, @puddleworks/repo-inventory@2026.12.11.1'
```

Start the value with `\@`, in single quotes: swamp reads an `--input` value that
starts with `@` as the name of a file to read it from.

### Limits

- At most **20 extensions** in one run.
- At most **50 versions** in one run, counted after a bare name is expanded to
  every version it has. Over that, the run is refused before any version is read
  or pulled, and says how many versions it found: name the versions to check, as
  `@collective/name@VERSION`, and run it again. A refused run stores nothing,
  not even the lookups it had already made.

## Read the result

```bash
swamp data query 'behavior("registry-exposure-model") && name == "result"' --select content --json | jq '.results[0].summary'
```

The result holds:

- `summary`: one line per version, as above.
- `items[]`: per extension, `extension` (listed, readable and visibility signed
  in; listed, readable and private signed out), `versions[]` (yanked, the yank
  reason, and listed, readable and pullable for each kind of caller) and
  `lookups[]`: every lookup made, with the caller, what was asked (`asked`), the
  exit code (swamp) or HTTP status (web), and the reply as the registry gave it
  (`stdout` and `stderr`, or `body`).
- `signedIn`: whether the signed-in half ran, and if not, why.
- `counts` and `failures`: every lookup that failed for a reason other than the
  answer itself (not signed in, the registry unreachable or asking for fewer
  requests, a time-out, a reply that isn't an answer).

**What `(hidden: …)` means.** Replies are kept whole, but these parts are
replaced by `(hidden: KIND)`, and each lookup's `hidden` list says where
(`stdout`, `stderr` or `body`, and the line): `secret` (a sign-in value or
anything shaped like a token), `signature` (a signed link's signature), `email`,
`account` (the signed-in account's own names), `author` (every author username
and display name), `home-folder`, `temporary-folder` and `computer-name`. Names
you typed in `extensions` are kept as you typed them, in the replies too, even
when one is or holds the signed-in account's name. If swamp can't say who it is
signed in as, the signed-in half doesn't run, and the account's names can't be
hidden in the signed-out replies (every other kind still is).

## What it never does

- It never yanks, unyanks, deprecates, publishes, pushes or changes visibility
  (`swamp extension visibility` is run without `--set`).
- It never installs anything into a real swamp repo: each pull goes into a
  folder holding only a `.swamp.yaml`, inside a temporary folder that is deleted
  after every run, whatever happens. It never runs `swamp repo init`, so your
  list of workspaces is not touched.
- It never sends a credential to the registry's web API, never asks for a
  download, and never calls a model.
- It never shows or stores the sign-in, an email address, a home-folder path,
  this computer's name or the signed-in account's names.

## For the builder

Built by puddleworks-factory from the app spec `registry-exposure`. See
`CLAUDE.md` for the bounded purpose and what is out of scope, and `docs/adr/`
for the decisions.

Spec: version 1, hash
`ef070f88b117c1d225bf1b29d048a430e4cf90df1c8bc8697ff279ac75b1bac0`.

- Extension: `@puddleworks/registry-exposure` in
  `extensions/models/registry_exposure.ts`
- Entry point: workflow `@puddleworks/registry-exposure` in
  `workflows/workflow-registry-exposure.yaml`
- Delivery method: `packaged_script`

Test it:

```bash
DENO=$(swamp doctor extensions --json | jq -r '.denoPath')
$DENO check extensions/models/registry_exposure.ts
$DENO test --allow-read --allow-write --allow-run --allow-env --allow-net --allow-sys=hostname extensions/models/
```

One test asks the live registry about a yanked version (it counts nothing). It
needs the network and swamp signed in, and is skipped in CI and when swamp is
not signed in.

CI (`.github/workflows/ci.yml`) runs the tests and a publish dry run. The dry
run needs two repository secrets, `SWAMP_API_KEY` and `SWAMP_SIGNIN_TOKEN`:
`swamp auth token create` prints both.
