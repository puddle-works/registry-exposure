# 0003. Keep each reply as received, but for what is hidden

## Status

Superseded by [0005](0005-store-only-safe-fields.md), 2026-12-30 (spec version
2). Accepted, 2026-12-29 (the owner's choice 793-2 A). Its text is kept as it
was.

## Context

AC2 wants each lookup's exact reply stored; the spec's constraints say records
hold no email address, home-folder path, host name, account name or secret
value. Real replies hold some of these: swamp's `info` names the author's
username and display name, an error can name a temporary path, a publisher's own
text can name anyone, and a download link carries a signature.

## Decision

Each reply is stored whole, never cut (one version's reply can be 845 KB). Only
these parts are replaced by `(hidden: KIND)`, each listed with where it was
(`stdout`, `stderr` or `body`, and its line): sign-in values and anything shaped
like a token (`secret`), a URL's signature values (`signature`), email
addresses, the signed-in account's username, name and email (`account`, read
from `swamp auth whoami` at the start and never stored), every `username` and
`displayName` field (`author`), home-folder paths, the throwaway and temporary
folders, and this computer's name. A value shorter than three characters is
never hidden. Replies are read for their answers as received, before hiding;
everything stored, logged or thrown is hidden the same way. Inside each quoted
JSON string the rules read the string's decoded text, and each match is mapped
back to the escapes it came from, so a value just after an escape such as `\n`
is found and the stored JSON stays valid; anywhere else a backslash, `_` or `-`
ends a word as a space does.

The person's own input is kept as typed: `args.extensions`, each extension's
name, the names in `asked`, the summary and log lines. A name, collective or
name part the person typed is left as typed wherever it stands, replies
included, even when it is or holds an account word or this computer's name
(`acme` inside a typed `@acme-labs/widget`), or looks like a token or a home
folder (`@swamp_community/widget`, `@example/home/widget`), so no marker stands
in for any part of a typed name and the record can't show which part is the
signed-in account. Only a sign-in value known to the run, and an author value,
are hidden inside one; author fields stay hidden whatever they hold. A value
made of separately typed words is not a typed name and is still hidden (the
account name `Sample User` when `@sample/user` was typed). Each whole typed name
is set aside before the other rules run, so nothing starting inside it is hidden
whatever sign follows it (a link, `#readme`, `?tab=files`, `@VERSION`). It is
set aside only where it ends: as the start of a longer name
(`@example/sample-user-tools` when `@example/sample` was typed) or of an address
it is not, so an account word, a computer name or an email in the rest is still
hidden, as is an account name that starts inside it and runs on past it. A home
folder is hidden whatever letters its name has; the name ends at a slash, space,
quote, backslash, backtick, bracket or one of `, ; : # ?`, and `/home/$USER` is
not a home folder. An email is hidden whatever alphabet it is written in,
accents included; text in a script written without spaces that touches an
address is hidden with it.

## Consequences

- Apart from the hidden parts, a stored reply is byte for byte what came back.
- If `swamp auth whoami` fails, the signed-in half doesn't run, so no signed-in
  reply is stored; the signed-out replies are still stored, with every rule but
  `account`, whose words are then unknown. A public description naming the
  account would then be kept.
- Publishers' own text (descriptions, release notes) is otherwise kept as the
  registry gives it.
