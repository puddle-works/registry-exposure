# Probe registry replies and exposure

For a list of swamp extensions, each optionally with versions, run read-only
registry lookups (search, info, version listing and a pull check) once as the
signed-in swamp user on this computer and once signed out with no credential,
store for each lookup only its kind, the caller, the extension and version asked
about, the exit code and an outcome from a fixed list, never reply text, and
report for each version whether each kind of caller can still list, read or pull
it; it yanks, publishes and changes nothing, and pull checks use a throwaway
folder that is always deleted.

## What it is for

After you yank a version, change an extension's visibility or publish a new
release, you want to know what the registry still shows, and to whom: can
someone still find the old version, read it, or pull it? Signed in, you see more
than a stranger does. This package asks the registry both ways, keeps what each
lookup found (never the reply itself), and gives one line per version:

```text
@puddleworks/repo-inventory 2026.12.22.1 yanked, not deprecated: signed in listed unknown, readable unknown, pullable no; signed out listed yes, readable yes, pullable no.
```

Each answer is `yes`, `no` or `unknown`. `unknown` means no lookup for that kind
of caller answers it, or the lookup failed (the result says which).

## How it asks

- **Signed in** is swamp itself, with the sign-in already on this computer
  (`swamp auth login`, or `SWAMP_API_KEY` with `SWAMP_SIGNIN_TOKEN`). It runs
  `swamp auth whoami` (only to know it is signed in), then for each extension
  `swamp extension search` and `swamp extension info` and, for each version,
  `swamp extension pull NAME@VERSION` into a throwaway folder of its own. The
  sign-in goes only to those swamp processes: the package never reads, shows or
  stores it.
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
answers are `unknown`, with the category in `signedIn.error`.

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

- `summary`: one line per version, as above; for an extension with no versions
  found, one line for the extension.
- `items[]`: per extension, `extension` (whether it is yanked or deprecated, and
  listed and readable signed in and signed out), `versions[]` (yanked,
  deprecated, and listed, readable and pullable for each kind of caller) and
  `lookups[]`: every lookup made.
- `signedIn`: whether the signed-in half ran, and if not, the error category.
- `counts` and `failures`: every lookup that failed, with its category.

**Each lookup** holds only `caller` (`signed-in` or `signed-out`), `kind`
(`search`, `info`, `versions`, `version` or `pull-check`), `extension` and
`version` (what was asked about), `exitCode` (swamp's; `null` for the web
lookups), `outcome` and `error`. No reply text is kept: each reply is read in
memory into these fields and dropped, so no email, path, account name, token or
any other text from the registry or from swamp can be stored or shown.

- `outcome` is one of `found`, `not found`, `denied`, `yanked`, `deprecated` or
  `error`.
- `error` is `null` unless the lookup failed. Then it is one of: `denied` (swamp
  isn't signed in, or the registry refused this caller with a 401 or 403),
  `timeout` (no answer in time), `network` (the registry could not be reached),
  `not found` (a 404 where an answer was due) or `other` (anything else: swamp
  not on the PATH, swamp unable to say who is signed in, the registry asking for
  fewer requests or answering with a server error, a reply that isn't an
  answer). A denied lookup's answers are `unknown`, never `no`.

**`(other name)`.** A version the registry lists, or names as the latest, that
isn't swamp's YYYY.MM.DD.MICRO form is stored as `(other name)`, one row for
each different one, and is never looked up (its text can't go into a command or
a link); it doesn't count to the 50 versions.

**Deprecation is the extension's.** The registry deprecates a whole extension,
not one version, so each version shows its extension's `deprecated`. A version
is yanked if it was yanked itself or its whole extension was.

## What it never does

- It never yanks, unyanks, deprecates, publishes, pushes or changes visibility.
- It never installs anything into a real swamp repo: each pull goes into a
  folder holding only a `.swamp.yaml`, inside a temporary folder that is deleted
  after every run, whatever happens. If the throwaway folder can't be deleted,
  the run's log says so in a warning with no path in it, and the folder is left
  in the system's temporary folder, named `registry-exposure-` and some letters,
  for you to delete. It never runs `swamp repo init`, so your list of workspaces
  is not touched.
- It never sends a credential to the registry's web API, never asks for a
  download, and never calls a model.
- It never shows or stores any text from a reply or an error: not the sign-in,
  an email address, a home-folder path, this computer's name, the signed-in
  account's names, or anything else the registry or swamp said.

One thing it can't change: swamp itself records the signed-in username in its
own run records (who started the run, in the run's record, its method report and
the stored result's metadata). Keep that in mind before you share this repo's
`.swamp` data folder.

## For the builder

Built by puddleworks-factory from the app spec `registry-exposure`. See
`CLAUDE.md` for the bounded purpose and what is out of scope, and `docs/adr/`
for the decisions.

Spec: version 2, hash
`941e7ba2d8194b298a85ad52f57ee1804e48e7526207d6118369eab693fba692`.

- Extension: `@puddleworks/registry-exposure` in
  `extensions/models/registry_exposure.ts`
- Entry point: workflow `@puddleworks/registry-exposure` in
  `workflows/workflow-registry-exposure.yaml`
- Delivery method: `packaged_script`

Test it:

```bash
DENO=$(swamp doctor extensions --json | jq -r '.denoPath')
$DENO check extensions/models/registry_exposure.ts
$DENO test --allow-read --allow-write --allow-run --allow-env --allow-net extensions/models/
```

One test asks the live registry about a yanked version (it counts nothing). It
needs the network and swamp signed in, and is skipped in CI and when swamp is
not signed in.

CI (`.github/workflows/ci.yml`) runs the tests and a publish dry run. The dry
run needs two repository secrets, `SWAMP_API_KEY` and `SWAMP_SIGNIN_TOKEN`:
`swamp auth token create` prints both.
