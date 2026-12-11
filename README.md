# TAG Archive

Archive of artefacts from the Temperance Alley Garden (TAG). Built with
SvelteKit, Drizzle, and Turso (libsql), managed in [Conductor](https://conductor.build).

## Quickstart (no Conductor)

Prerequisites: Node + [pnpm](https://pnpm.io), the [Turso CLI](https://docs.turso.tech)
(`brew install tursodatabase/tap/turso`), and — for scan and photograph uploads —
Docker running.

```sh
cp .env.example .env   # defaults are fine for local dev
pnpm install
pnpm db:setup:local    # create + seed local.db (once)
pnpm dev:local         # DB + RustFS storage + Drizzle Studio + site, wired together
```

Open <http://localhost:5173>. `pnpm dev:local` runs the database, the RustFS S3
store (dev stand-in for Cloudflare R2), [Drizzle Studio](https://local.drizzle.studio)
for inspecting the DB, and the site together; Ctrl-C stops all. No Docker? It still
starts the DB + site — only uploads are disabled.

Safe to re-run anytime: on boot the script force-frees its ports (`8081`, `4983`)
and removes any stale RustFS container, and on exit a trap removes the container —
so a dirty Ctrl-C never blocks the next launch.

On boot it also seeds a few sample scan images into the bucket and attaches them to
the first artefacts (`scripts/seed-images.mjs`). The store is ephemeral, so this
re-runs each boot; re-attach by hand with `pnpm db:seed:images`. If a scan upload
ever 404s with `NoSuchBucket` (e.g. the storage container restarted alone), the
upload path recreates the bucket and retries — no restart needed.

It then seeds six demo image sets (`scripts/seed-photographs.mjs`): painted
photographs uploaded through the app's own finalize and image-set code, so they
carry real EXIF capture dates and land like any upload. Four are published on
`/images` (several photographs at an event, a single photograph, a set with no
event, an undated set); two wait in the review queue (one from the test
contributor, one anonymous). Each run replaces the last
run's sets (their photographs are named `demo-…`); re-seed by hand with
`pnpm db:seed:photographs`.

More detail (individual services, Drizzle Studio, prod storage) is below.

## Data model

The schema is `src/lib/server/db/schema.ts` (migrations in `drizzle/`); column
names below are as SQLite and Drizzle Studio show them. Every archive table
carries audit columns (`created_at` / `updated_at`, `created_by` / `updated_by`);
only the bookkeeping tables `rate_limit`, `nfc_tag` and `remote_key` don't. `artefact`,
`event`, `series`, `image_set` and `album` also carry `proposed_addition`: true on a row
anyone but an admin created, until an admin vets it in the review queue. A
proposed artefact, image set or album is kept off the public site until then. A
proposed event is public all the same, on `/events` and in every form's event
field: its text is the source page's own, and the flag only asks a keeper to
check it.

**Artefacts** are the archive's scanned items, one row each in `artefact`:

| Column         | Notes                                                         |
| -------------- | ------------------------------------------------------------- |
| `id`           | Integer PK, never reused (ids are written on the objects)     |
| `artefact`     | Title                                                         |
| `event_id`     | Event it came from (`event`); nullable                        |
| `date`         | ISO `YYYY`, `YYYY-MM`, or `YYYY-MM-DD`; NULL when undated     |
| `program_area` | TAG program tags — JSON `string[]`                            |
| `description`  | Nullable                                                      |
| `file_urls`    | Public URLs of the attached scans, in order — JSON `string[]` |
| `location`     | Physical storage, e.g. `Binder` / `Bin`                       |

Provenance (who an artefact came from) is `person` rows linked through
`artefact_provenance`; events (grouped into a `series` when they recur) list
their hosts in `event_host`.

**Image sets** are photographs uploaded together (see [Photographs](#photographs)).
A set has no title, location or program areas; its label is derived
(`src/lib/images/label.ts`: the event's title, else the description's first
line, else "N photographs"). Three tables:

`image_set` — one row per set:

| Column        | Notes                                                                      |
| ------------- | -------------------------------------------------------------------------- |
| `id`          | Integer PK                                                                 |
| `description` | Nullable                                                                   |
| `event_id`    | Event the photographs were taken at (`event`); nullable                    |
| `date`        | Partial ISO date like `artefact.date`; by default the earliest capture day |
| `date_auto`   | True while `date` follows the photographs; false once an admin set it      |

`image` — one row per photograph, two stored objects each:

| Column                            | Notes                                                                                   |
| --------------------------------- | --------------------------------------------------------------------------------------- |
| `id`                              | Integer PK; what a form submits to attach the photograph                                |
| `set_id`                          | Its set; NULL until a form attaches it (deleted with the set)                           |
| `position`                        | Display order within the set, from 0                                                    |
| `url`                             | Public URL of the WebP display copy                                                     |
| `original_url`                    | Public URL of the original, exactly as uploaded (unique)                                |
| `original_type` / `original_name` | The original's type as sniffed from its bytes; the device's file name                   |
| `original_bytes`                  | Size of the original                                                                    |
| `bytes` / `width` / `height`      | Size and pixel dimensions of the display copy                                           |
| `captured_at` / `captured_offset` | Wall-clock capture time (or just the day) and UTC offset, from the photo's own metadata |
| `metadata`                        | The original's parsed EXIF / GPS / XMP / IPTC, JSON; never published                    |

Image rows are written when an upload is _finalized_, before any set exists, so
**unattached rows** (`set_id` NULL) are normal: they belong to a form someone is
still filling in, until it attaches them on save. Ones left unattached for a day
are swept with their objects.

**Albums** are recorded music uploaded track by track (see [Music](#music)).
Two tables:

`album` — one row per album:

| Column        | Notes                                                                     |
| ------------- | ------------------------------------------------------------------------- |
| `id`          | Integer PK                                                                |
| `title`       | Required                                                                  |
| `artist`      | Free text, as the recording credits it (not linked to `person`); nullable |
| `description` | Nullable                                                                  |
| `event_id`    | Event it was recorded at or released for (`event`); nullable              |
| `date`        | Partial ISO date like `artefact.date`; NULL when deliberately undated     |

`track` — one row per audio file:

| Column          | Notes                                                                  |
| --------------- | ---------------------------------------------------------------------- |
| `id`            | Integer PK; what a form submits to attach the track                    |
| `album_id`      | Its album; NULL until a form attaches it (deleted with the album)      |
| `position`      | Play order within the album, from 0                                    |
| `title`         | As the keeper named it; first guessed from the file name               |
| `url`           | Public URL of the file, exactly as uploaded (unique)                   |
| `type`          | Sniffed from its bytes: MP3, M4A, AAC, FLAC, WAV or Ogg                |
| `bytes`         | Size, as the bucket reports it                                         |
| `duration`      | Seconds, as the uploader's browser measured it; display only, nullable |
| `original_name` | The device's file name                                                 |

As with photographs, track rows are written at finalize, before any album
exists, and ones left unattached for a day are swept with their files.

**Feature images.** An event can feature one image the archive already holds,
a photograph or one page of an artefact, chosen on the form that adds the event
or, by an admin, on its edit page. `event_feature_image` holds the choice, one row per event (no row, no
feature image):

| Column              | Notes                                                                 |
| ------------------- | --------------------------------------------------------------------- |
| `event_id`          | Integer PK, the event (deleted with it)                               |
| `image_id`          | The photograph (`image`); deleted with it, and so with its set        |
| `artefact_id`       | Or the artefact (`artefact`); deleted with it                         |
| `artefact_file_url` | The featured page: one of that artefact's `file_urls`, exactly stored |

A CHECK keeps each row to exactly one source. A page dropped from the artefact,
or a photograph let go of by its set, leaves the row behind, so readers resolve
it against its source every time and show nothing when it no longer resolves
(`src/lib/server/eventFeatures.ts`). The public dataset publishes an event's
feature image only while its source is vetted too, and only as the URL and size
that render it.

**Gazer access.** A gazer's account (the `listener` role) views only what an
admin chose for it (see [Access](#access)): artefacts, albums and the meditation walk.
`listener_artefact` holds the artefacts, one row per account and artefact:

| Column        | Notes                                                 |
| ------------- | ----------------------------------------------------- |
| `user_id`     | The account (`user`); deleted with it                 |
| `artefact_id` | An artefact it may view (`artefact`); deleted with it |

The pair is the primary key. Rows outlive a change of role, so an account made
a listener again finds its choices where they were. A chosen artefact still
awaiting review stays hidden from the listener until vetted.

`listener_album` holds the albums in the same shape (`user_id`, `album_id`, both
deleted with what they name) under the same rules. The walk is files of the
deployment, not a row to point at, so `listener_walk` holds just `user_id`, its
primary key: a row is the grant, deleted with the account.

**The Cloud Keeper's Code** is a document for admins only, at
`/keeper/settings/code`. It lives in the database rather than the repository,
because the repository is public: `keeper_code` holds a single row (a CHECK keeps
its `id` at 1), with the code as Markdown in `markdown` and the usual audit
columns. It starts empty, so an admin writes it on its page. The server renders
it (`src/lib/server/keeperCode.ts`), shows any raw HTML as text, and keeps a
link only when it points to a web address, an email address or a path on this
site. Seeding leaves it empty, so local dev starts without it.

Seed data lives in `src/lib/data/seed-data.json` (parsed from the original
exports): artefacts, events, series and people. Editing the archive's seed =
edit that file and re-seed.

## Local database (Turso)

Local dev runs [`turso dev`](https://docs.turso.tech/local-development) — a local
libsql server serving a `local.db` SQLite file. No auth token needed locally;
`src/lib/server/db/index.ts` requires a token only for remote (`libsql://` /
`https://`) URLs.

Build and seed the local DB from scratch:

```sh
pnpm db:setup:local
```

That runs `scripts/db-setup.sh`: it boots a throwaway `turso dev` and does the
following against its libsql URL (not `file:local.db`, so nothing double-writes the
SQLite file), then stops it:

1. `pnpm auth:schema` — generate Better Auth tables (`src/lib/server/db/auth.schema.ts`)
2. `drizzle-kit push --force` — create tables (`--force` because Conductor's shell
   is non-interactive)
3. `pnpm db:seed` — insert rows from `src/lib/data/seed-data.json`, plus an
   admin, a contributor and a gazer test account

Tables after setup: the archive's (see [Data model](#data-model)) plus Better
Auth's `user`, `session`, `account`, `verification`.

Other DB scripts: `db:seed`, `db:seed:images`, `db:seed:photographs`, `db:push`, `db:generate`, `db:migrate`, `db:studio`.

## Importing new events from ustreetcommunity.org

Events are published on the U Street community site first. Three local steps
bring the ones the archive doesn't have yet into production (code in
`src/lib/server/events-import/`, working files in the gitignored
`temp/events-import/`):

```sh
pnpm events:fetch     # diff the site's sitemap against the seed, save each new page's JSON
pnpm events:curate    # copy title/description verbatim; Claude decides hosts/series/flag → events.json
# review temp/events-import/events.json (hosts, series and flags only)
DATABASE_URL='libsql://…' DATABASE_AUTH_TOKEN='…' pnpm events:import            # dry run
DATABASE_URL='libsql://…' DATABASE_AUTH_TOKEN='…' IMPORT_CONFIRM=1 \
  pnpm events:import --apply --as you@example.com --write-seed
```

**Titles and descriptions are the page's own words.** They are copied verbatim
and never summarized or rewritten. The import refuses any entry whose title or
description differs from its saved page. See
`.claude/skills/event-source-text/SKILL.md` for the full rule and its history.

- **Fetch** reads `?format=json` for each page and is resumable. Pass
  `--sitemap <file>` to use a saved copy of the sitemap, or `--all` to also save
  pages for events already archived (for `events:restore`). Pages the site no
  longer has are listed as `gone` in `fetch-report.json`.
- **Curate** copies title, description, date, time, location and URL from the
  page. It asks Claude (`ANTHROPIC_API_KEY` or an `ant auth login` profile) only
  for the fields that need judgment: hosts, series banner and review flag.
  Results are cached per page, and a re-run keeps your edits to `events.json`.
  `--no-llm` skips Claude and flags every entry for review.
- **Import** is insert-only and safe to re-run. It skips URLs the database
  already holds, events matching an existing title and date, and events dated
  after today (`--include-upcoming` keeps them). It writes everything in one
  transaction. The events are public as soon as they land, and they also wait
  in the keeper review queue (`/keeper/settings/review/events`) for an admin to
  check; `--publish` lands them already approved. Importing to a remote
  database purges the site cache afterwards, so it needs `VERCEL_TOKEN` and a
  `vercel link`ed checkout.
  `--write-seed` appends the entries to `src/lib/data/seed-data.json` so local dev
  matches.

### Restoring original text to archived events

The first catalog stored model-written summaries instead of the pages' text.
`events:restore` puts the originals back (dry run unless `--apply`; the full
before/after goes to `temp/events-import/restore-report.json`):

```sh
pnpm events:fetch --all                 # save every event's page (read-only)
pnpm events:restore --seed [--apply]    # src/lib/data/seed-data.json
DATABASE_URL='libsql://…' DATABASE_AUTH_TOKEN='…' pnpm events:restore --db   # dry run
DATABASE_URL='libsql://…' DATABASE_AUTH_TOKEN='…' IMPORT_CONFIRM=1 VERCEL_TOKEN='…' \
  pnpm events:restore --db --apply --as you@example.com
```

In the seed, retitled events keep their series and artefact links. In a
database, a field is restored only while it still holds what the original
import wrote, so keeper edits are never overwritten (they are listed in the
report instead).

## Attachments

Two sources feed an artefact's `file_urls`:

**Seed files (legacy).** The original export's files live under `static/artefacts/`
(served by SvelteKit at `/artefacts/...`). Each `fileUrls` entry in
`src/lib/data/seed-data.json` was rewritten to its local path, e.g.
`/artefacts/July 2021 Events Menu.webp`.

**Scanned uploads (new).** The contribution form at `/contribute` (the cloud
keeper button) has a page scanner: photograph pages with the device camera, crop
them client-side, and upload each as WebP to `POST /api/scans`
(`src/routes/api/scans/+server.ts`), which streams it to an S3-compatible bucket
via `src/lib/server/scans.ts`. The stored type is sniffed from the bytes, never
taken from the client.

Anyone in the garden can contribute; keepers sign in (at `/keeper`, deliberately
unlinked; see [Access](#access) for the roles). An admin's artefact lands vetted. Anyone else's lands as a proposed
addition, hidden from the public site until an admin approves it in the review
queue. Anonymous writes are guarded by:

- **The garden tag** (see [Access](#access)): a tap also issues a signed
  draft-session cookie (`src/lib/server/drafts.ts`), the visitor's identity for
  uploading; it writes for as long as their access pass is open. Uploads land in
  that draft's own `submissions/<draft>/` space; only it can delete from there, and
  a submission can only attach images from there. A re-tap renews the same draft,
  so a visitor whose pass ran out mid-form loses nothing. The space is read from
  a URL's bucket key, and only a plain key counts (`isPlainKey` in
  `src/lib/server/scans.ts`: letters, digits, `.`, `_` and `-`, no segment
  starting with a dot), since a bucket request would turn `%2e%2e`, a backslash
  and the like into a step up a folder. Every bucket request refuses any other key.
- **Rate limits** backed by the `rate_limit` table (`src/lib/server/rateLimit.ts`).
- **A daily sweep** (a Vercel Cron Job in `vercel.json` →
  `/api/cron/sweep-submissions`) that deletes abandoned uploads and stale counters
  (see [Sweeps](#sweeps)).

After submitting an artefact, a public contributor is shown its archive number
to write on the physical item (keepers see the same on the new artefact's page).
Nothing about who submitted is collected.

Photographs are the archive's other attachment: see [Photographs](#photographs).

### Storage (R2 in prod, RustFS in dev)

Scans and photographs share one bucket. `scans.ts` speaks the S3 API, so the
same code targets two backends via env:

| Env var                | Prod (R2)                         | Local dev (RustFS)                  |
| ---------------------- | --------------------------------- | ----------------------------------- |
| `R2_ACCESS_KEY_ID`     | R2 API token access key           | `rustfsadmin`                       |
| `R2_SECRET_ACCESS_KEY` | R2 API token secret               | `rustfsadmin`                       |
| `R2_BUCKET`            | bucket name                       | `tag-archive`                       |
| `R2_PUBLIC_URL`        | bucket public URL (`pub-…r2.dev`) | injected by the run script          |
| `S3_ENDPOINT`          | _(unset)_ → derived from account  | injected by the run script (RustFS) |
| `S3_REGION`            | _(unset)_ → `auto`                | `auto`                              |
| `R2_ACCOUNT_ID`        | Cloudflare account id             | _(unset)_                           |
| `S3_UPLOAD_PROXY`      | _(unset; ignored)_                | optional `1`: uploads via the app   |
| `R2_CORS_ORIGINS`      | only for `pnpm storage:cors`      | _(unset)_                           |

- **Prod:** no `S3_ENDPOINT`, so `scans.ts` derives the R2 host from `R2_ACCOUNT_ID`.
  Set all `R2_*` in Vercel → Project → Settings → Environment Variables
  (`.env.production` is **not** read by the deployed site). `R2_PUBLIC_URL` must be
  there for builds too: the build allows the image optimizer to fetch from it, and
  fails without it. Credentials are server-only
  (`$app/env/private`, declared in `src/env.ts`) — they never reach the browser.
- **Local:** the run script starts a [RustFS](https://github.com/rustfs/rustfs)
  container (a maintained, S3-compatible object store) and points `S3_ENDPOINT`
  / `R2_PUBLIC_URL` at it, so dev uploads never touch the prod bucket. See below.
- **CORS:** photographs are PUT from the browser straight to the bucket, so it
  needs a CORS rule for the site's origin(s): see [CORS](#cors).

### Photographs

An **image set** is one or several photographs uploaded together, with an
optional description and an optional event. Anyone with an open pass, and
signed-in keepers, add sets at `/contribute/images`: an admin's set lands vetted,
anyone else's waits in the review queue like an artefact
(`/keeper/settings/review/images`). Keepers browse sets at `/keeper/images`,
where admins also edit and delete them; the public page is `/images`.

**How an upload flows** (browser: `src/lib/images/upload.ts`; server:
`src/lib/server/imageUploads.ts`):

1. **Sniff.** The browser reads the file's first bytes and refuses anything but
   JPEG, PNG, WebP, GIF or HEIC before sending a byte.
2. **Upload URL.** `POST /api/images/upload-url` (`object: 'original'`) checks
   the uploader (keeper session, or pass + draft cookie, rate-limited like scans)
   and answers with the object keys, a presigned PUT for the original's exact
   type and byte size (up to 50 MB), and a ticket for step 4.
3. **Original PUT,** straight to the bucket, untouched. It starts at once.
4. **Display copy,** meanwhile: the browser decodes the photo (EXIF orientation
   applied), downscales it to 2560 px on its longest edge and encodes a WebP —
   with the canvas where it can, with a WebAssembly libwebp (`@jsquash/webp`) on
   Safari, whose canvas can't encode WebP. A HEIC file the browser can't decode
   (every browser but Safari) goes through libheif (`heic-to`) first. Both load
   only when needed, and photos are decoded one at a time so a phone's memory
   holds out. Once the WebP's size is known, a second `upload-url` call
   (`object: 'display'`, with the ticket proving the original was issued to this
   caller) gets its PUT URL, and it goes up.
5. **Finalize.** `POST /api/images/finalize` reads both objects back: the
   original must sniff as the type its key names; the display copy must be a WebP
   within 8 MB and 2560 px, carrying no EXIF or XMP. The server then parses the
   original's metadata and records an unattached `image` row. A bad upload is
   deleted; one that hasn't finished landing is kept for a retry. Calling it
   twice answers with the same row. (Each anonymous call re-reads the original
   until it is recorded, so drafts get a daily finalize allowance of their own.)
6. **Save.** The form submits the image ids, and `src/lib/server/imageSets.ts`
   attaches them to the set in one atomic batch.

Why this shape:

- **Vercel caps a function's request body at 4.5 MB**, and phone photos run past
  it. (Scans, which do go through a function, are capped at 4 MB:
  `src/lib/scanner/limits.ts`.) So the bytes never pass through a function: the server only issues URLs
  and checks what landed.
- **Declared types are never trusted.** What the browser declares only picks
  which URL to ask for; finalize sniffs the stored bytes, as `/api/scans` does.
- **Exact-size signed PUTs.** Each URL signs `Content-Type` and `Content-Length`
  (`presignPut` in `src/lib/server/scans.ts`), so the bucket refuses a body of
  any other size or type: a URL issued for a 3 MB photo can't carry 5 GB, nor
  store HTML on the public host. That is why each photo asks twice — the display
  copy's size is only known once it is encoded. URLs lapse after 5 minutes.

**What is kept, and what is public:**

| Kept                                                    | Where                                   | Public                                                   |
| ------------------------------------------------------- | --------------------------------------- | -------------------------------------------------------- |
| The original, bit-for-bit (its metadata intact)         | `…images/<uuid>/original.<ext>`         | Not listed anywhere public; reachable by its URL (below) |
| A WebP display copy (≤ 2560 px, no metadata)            | `…images/<display id>/display.webp`     | Yes: what every page shows                               |
| Parsed metadata (EXIF, GPS, XMP, IPTC), as JSON ≤ 64 KB | `image.metadata`                        | Never                                                    |
| Capture time and UTC offset                             | `image.captured_at` / `captured_offset` | Only the day                                             |

`…` is empty for a keeper's upload and `submissions/<draft>/` for a
contributor's. `<display id>` is an HMAC of `<uuid>` under a key derived from
`BETTER_AUTH_SECRET` (`src/lib/server/imageKeys.ts`), written in a uuid's shape,
so the published display URL doesn't lead to the original's folder.
`/api/dataset` builds each photograph from an explicit field whitelist (`id`,
`url`, `width`, `height`, `capturedDate`), so originals and metadata never reach
it. But the bucket is public: an original stays reachable by its direct URL.
That URL is random, can't be worked out from the display URL without the
server's secret, and is only ever shown to keepers and to its own uploader (see
[Access](#access) for the limit this shares with scans).

**Metadata parsing** (`src/lib/server/imageMetadata.ts`) treats every original
as hostile, since anyone with a pass can upload one. exifr decodes the tags, but
several of exifr 7.1.3's own readers aren't safe on such input (its XMP parser
can write onto `Object.prototype`, its HEIF and ICC readers can spin forever,
its PNG reader inflates without limit). So the module walks the containers
(JPEG, PNG, WebP, HEIF) itself, with every length checked and every loop capped,
and hands exifr only bounded blocks. Parsing never throws: an unreadable file
just yields an undated photograph.

**Dates.** A set's `date` is the earliest day any of its photographs was taken —
the day the camera's clock showed, no time zone applied — recomputed whenever
its photographs change, or NULL when none records one. An admin can set it by
hand on the edit page (`date_auto` off), and switch back to following the
photographs.

**Edits.** The edit page posts the set's version (its `updated_at`) with every
save and delete, and either is refused once the set has changed since the page
was opened (another admin's save, an approval). Saving from an out-of-date page
would otherwise overwrite fields nobody re-read and delete photographs added in
the meantime.

### Music

The Music section holds **albums**. An **album** is recorded music: an ordered set of tracks with a title, an
optional artist, description and event, and a date (exact, month, year, or
"No date", as for an artefact). Only signed-in keepers upload albums, at
`/keeper/music/new`; there is no public submit. An admin's album lands vetted,
a contributor's waits in the review queue (`/keeper/settings/review/music`).
Keepers browse albums at `/keeper/music` (each album's page has a player and
its files), where admins also edit and delete them.

The public section is `/music`: a cloud of albums like the other sections,
searched across title, artist, event, description, date and **every track's
title**, so a search for a song finds its album. Opening one lists its tracks
and leads on to `/music/<id>`, the album's player. That player is
`src/lib/components/AlbumPlayer.svelte`, the garden meditation's player made
general: `/meditation-walk` still plays its static chapters through it.

**How a track uploads** (browser: `src/lib/albums/upload.ts`; server:
`src/lib/server/trackUploads.ts`):

1. **Sniff.** The browser reads the file's first bytes (and those after any ID3
   tag, which can run to megabytes with cover art) and refuses anything but
   MP3, AAC, M4A, FLAC, WAV or Ogg in that file's own row. AIFF is refused by
   name: only Safari plays it.
2. **Upload URL.** `POST /api/tracks/upload-url` (keepers only) answers with a
   key, `tracks/<uuid>.<ext>`, a presigned PUT for the file's exact type and
   size (up to 1 GB), and a ticket binding the key to this keeper.
3. **PUT,** straight to the bucket, untouched, two tracks at a time. The
   browser reads the track's length from the file meanwhile.
4. **Finalize.** `POST /api/tracks/finalize` checks the ticket, then reads back
   only the start of the stored file (ranged reads, never the whole file): it
   must sniff as the type its key names. The bucket's own count is its size. It
   records an unattached `track` row titled after the file name (`01 - Root.mp3`
   → "Root"). A bad upload is deleted; one still landing is kept for a retry.
5. **Save.** The form submits each uploaded track's id and title as two
   parallel lists, written row by row by the uploader so they always pair up,
   and `src/lib/server/albums.ts` attaches them in one atomic batch. Edits are
   version-checked like an image set's.

The bucket and its CORS rule are the photographs': nothing new to configure.
`/api/dataset` publishes each track as `id`, `title`, `url` and `duration`
only; who uploaded it and the device's file name stay with keepers.

The nav's Music button and the search field's mark are drawn, at
`static/drawing/icons/music.webp` and `static/drawing/text/music.webp`.

#### Sweeps

Removing a photograph from the uploader before saving deletes it at once
(`DELETE /api/images/[id]`); one dropped from a saved set goes when the set is
saved; deleting or rejecting a set deletes its photographs' objects. The rest is
the daily sweep's (`/api/cron/sweep-submissions`, `src/lib/server/uploads.ts`),
which touches only what is more than a day old:

- **Unattached rows** (`sweepUnattachedImages`): photographs finalized but never
  saved into a set — a form closed without submitting. Rows first, then their
  objects.
- **Abandoned submissions** (`sweepAbandonedSubmissions`): objects under
  `submissions/` that nothing uses — a contributor's scans and photographs from a
  form never submitted.
- **Orphan objects** (`sweepOrphanObjects`): keepers' photograph objects under
  `images/` that no row records — an upload that never reached finalize, or
  objects whose delete failed.
- **Album tracks** work the same way (`sweepUnattachedTracks`,
  `sweepOrphanTrackObjects`): tracks finalized but never saved into an album,
  and files under `tracks/` that no row records. A track removed in the uploader
  is deleted at once (`DELETE /api/tracks/[id]`); one dropped from a saved album
  goes when the album is saved; deleting or rejecting an album deletes its files.

"Used" means named by an artefact's `file_urls`, by any `image` row's `url` or
`original_url`, or by any `track` row's `url`, attached or not, matched by bucket
key rather than full URL (so a change of `R2_PUBLIC_URL` never makes the archive
look unused). Each sweep removes at most 500 rows or objects a run. The route
answers `{ images, unattachedImages, unattachedTracks, orphanObjects,
orphanTracks, counters, embeddings }` (`images` counts the abandoned
submissions, `embeddings` the photographs the catch-up below embedded); a step
that failed is `null`, and the answer a 500.

#### Content search

Searching `/images` finds sets by their own words (description, event, date),
which float as piles, and photographs by what they show ("flower", "fire",
"writing"), which float loose. A loose photograph opens as its whole set, with
that photograph leading (`/images?photo=ID`).

Each photograph is embedded by Google's EmbeddingGemma 2 on Cloudflare Workers
AI (`@cf/google/embeddinggemma-2`), a model that puts images and text in one
vector space, into the `image_embedding` table. A query is embedded the same way
by `GET /api/images/search?q=`, which scores every embedded photograph of a
vetted set and answers the ids that stand out (`MATCH_RULE` in
`src/lib/server/imageEmbeddings.ts`). Answers are cached under the `archive` tag
like the dataset.

A photograph is embedded in the background as its upload is finalized. The
daily sweep embeds anything missed, or made by an older model, for the rest of
its five minutes. `pnpm images:embeddings` does the same without a time limit,
for a backfill, and `--probe <query>` prints how a query scores across the
archive, for tuning `MATCH_RULE`.

| Env var                 | Prod                                                  | Local dev |
| ----------------------- | ----------------------------------------------------- | --------- |
| `CLOUDFLARE_AI_TOKEN`   | API token with the _Workers AI_ permission (Read)     | _(unset)_ |
| `CLOUDFLARE_ACCOUNT_ID` | _(unset)_ → `R2_ACCOUNT_ID`, the bucket's own account | _(unset)_ |

Unset, nothing is embedded and `/images` searches by words alone.

#### CORS

The browser PUTs to the bucket's own host, so the bucket must allow the page's
origin.

**Production (R2).** The rule lives in `scripts/r2-cors.mjs`: `PUT` and `GET`,
the `content-type` header, `ETag` exposed, preflights cached for an hour. Apply
it from your machine with wrangler (a devDependency):

```sh
pnpm exec wrangler login        # once, or set CLOUDFLARE_API_TOKEN
export R2_BUCKET=<bucket> R2_CORS_ORIGINS=https://archive.ustreetcommunity.org
pnpm storage:cors --dry-run     # print the rule as JSON, apply nothing
pnpm storage:cors               # apply it, then list what R2 now holds
```

`R2_CORS_ORIGINS` is comma-separated; list every origin pages are served from
(the custom domain, and the project's `*.vercel.app` domain if anyone uses it).
The script reads the shell's
environment only, never `.env` (whose `ORIGIN` and `R2_BUCKET` are the dev
site's). When `R2_CORS_ORIGINS` is unset, an exported `ORIGIN` stands in, unless
it is `.env`'s or a local address. The script replaces the bucket's whole CORS
configuration. **R2 can't wildcard subdomains**, so a preview deployment
(`https://tag-archive-<hash>-<team>.vercel.app`, a new one per deploy) can't
upload photographs unless its exact origin is added and the rule re-applied; the
rest of a preview works. Without the rule, every photograph fails with "The upload was
interrupted" and the browser console shows a CORS error.

**Local (RustFS).** `scripts/init-bucket.mjs` gives the dev bucket a wide-open
rule at boot, and the app re-applies it whenever it recreates a lost bucket. If
the store refuses it (init-bucket warns), or you're testing from a phone that
can't reach the store's `127.0.0.1`, set `S3_UPLOAD_PROXY=1` in `.env`: the
browser then PUTs to `/api/images/put` in the dev server, held to the same
signed terms. It only works under `vite dev` with a local store.

**Checking a deploy** (after changing the rule or the site's domain):

1. `pnpm exec wrangler r2 bucket cors list <bucket>` names the site's origin(s).
2. On the live site, add a photograph at `/contribute/images`. In DevTools →
   Network, the cross-origin `PUT`s to `<account>.r2.cloudflarestorage.com`
   and their `OPTIONS` preflights succeed, and `finalize` answers 200.
3. The display copy renders through the image optimizer: on the site, open
   `/_vercel/image?url=<the display.webp URL, percent-encoded>&w=480&q=75`. If
   that answers with an error rather than the image, check that the deploy was
   built with `R2_PUBLIC_URL` set to the bucket's public URL (`vite.config.ts`
   allows only that host), and that `w` is one of `CDN_WIDTHS`
   (`src/lib/images/cdnWidths.js`).
4. Once the set is vetted, `/api/dataset` lists it with only `id`, `url`,
   `width`, `height` and `capturedDate` per photograph.

## Access

The whole site opens only to people in the garden. An NXP **NTAG 424 DNA** tag
there rewrites its URL on every tap (Secure Dynamic Messaging): `e` carries the
tag's UID and tap counter, AES-encrypted, and `c` a MAC over them. `GET /t`
(`src/routes/t/+server.ts`) verifies the MAC (`src/lib/server/nfc/sdm.ts`), accepts
the tap only if its counter beats every one this tag has sent before (the `nfc_tag`
table, `src/lib/server/nfc/taps.ts` — so a copied URL can't be replayed), then sets
a signed **access pass** cookie (`src/lib/access/pass.ts`) and redirects to `/`.

The pass is good for 20 minutes and **slides while the site is on screen**: the
root layout beats `POST /api/presence` (`src/lib/access/presence.ts`,
`src/routes/api/presence/+server.ts`) every four minutes while the page is visible,
once more as it goes hidden (`sendBeacon`), and again the moment it is back; each
beat re-mints the pass for another 20 minutes. So the archive drifts shut 20 minutes
after it was last on the visitor's screen — screen lock, app switch and closing the
browser all count as away. The clock is the server's, inside the signed cookie: a
backgrounded mobile tab cannot be trusted to run one. The beat is the only place a
pass slides; nothing else sets the cookie on a response the CDN might cache.

The pass is checked twice, from one rule (`src/lib/access/gate.ts`):

- **In Vercel's Routing Middleware** (`middleware.ts`), in front of the CDN —
  the only layer that sees static scans and audio and cached responses like
  `/api/dataset`, none of which ever reach SvelteKit.
- **In `hooks.server.ts`**, for everything SvelteKit serves — and the only gate
  under `vite dev`, which doesn't run the middleware.

Without a pass, a page view lands on `/locked`; anything else gets a 401. Always
open: `/t`, `/locked`, `/unlock`, the sign-in pages (`/keeper` and `/gazer`), the sign-in
endpoints (`/api/auth/*`), the cron endpoint, and the app bundles and decor those
pages are drawn with.

**The door bypasses the tag.** Any page opens without a pass when its URL carries
`?listeningwith=thevoiceofthegarden` (case-insensitive value;
`src/lib/access/door.server.ts`, server-only, so the phrase never ships in the
browser bundle). Coming through the door counts as a tap: the visitor is handed a
pass and an upload draft, then redirected to the same URL without the phrase, so
the rest of the site opens behind it. The sign-in page at `/keeper` needs no door:
it is open to everyone, so a keeper can always reach it to sign in. A signed-in keeper who holds no pass is
handed one on their next page view, and the same beat keeps it sliding, so a keeper
is never locked out for being away. The signed-in area
(`/keeper/*`) stays open at the gate so a keeper whose pass has lapsed still
reaches SvelteKit, where their session renews it; anyone without a session is
sent back to `/keeper`.

**Every account opens it from anywhere; the role decides how much.** Roles live
in `src/lib/roles.ts`:

- **Admin**: a keeper with full access, accounts included.
- **Contributor**: a keeper whose entries land as proposed additions.
- **Gazer** (stored as the `listener` role, which the code keeps): signs in at
  Cloud Gazer (`/gazer`) to view the artefacts, albums and meditation walk an
  admin chose for the account, wherever they are, and nothing else of the
  archive (see below). A gazer is
  not a keeper: `hooks.server.ts` puts them on `locals.listener`, never
  `locals.user`, so every keeper check turns them away. `/keeper` sends them on
  to `/gazer`, whose hub links them to their pages and signs them out, and
  everything under `/keeper/*` refuses them. They get no upload draft either.

**Two unlisted sign-in pages.** Cloud Keeper (`/keeper`) and Cloud Gazer
(`/gazer`) are the same one-time-code sign-in (`src/lib/server/signIn.ts`,
`src/lib/components/SignInPage.svelte`), linked from nowhere on the site and
marked `noindex` in both the page and an `X-Robots-Tag` header. Each sends an
account that belongs at the other on to it, and the sign-in emails and the
account-created link name and point at the account's own door
(`src/lib/signInDoors.ts`).

**A gazer sees only what they were given.** Signing in is not being in the
garden, so a listener's pass (kind `l`) opens only their own pages, everything
under `/gazing`, which show what was chosen for their account (see
[Data model](#data-model)): `/gazing` draws their artefacts in the same cloud
as `/`, `/gazing/music` their albums as `/music` does, with a player at
`/gazing/music/<id>`, and `/gazing/meditation-walk` the walk. Their pages
carry a nav to whichever of these they were given, and `/gazing` sends a
listener with no artefacts on to what they do have. Admins choose all of it at
**Settings → Accounts**, from the listener's row. These pages used to live under
`/listening`: the gate leaves that path open, and the first hook in
`hooks.server.ts` sends an old link on to the same page under `/gazing` with a
308 (`movedPath` in `src/lib/access/gate.ts`).

The gate can't read the database, so it opens all of `/gazing` to the pass
and leaves the choosing to each page's load, which reads the session and shows
only what that account was given (`src/lib/server/listenerPage.ts`). That keeps
what a listener was given out of the pass itself, which keeps sliding for as
long as the site is on screen and would otherwise carry a grant an admin has
since taken away. The pass also opens the image optimizer (`/_vercel/image`),
which only ever fetches the bucket's already public URLs. Every other page view
sends them back to `/gazing`, and every other request (`/api/dataset`,
uploads, files) is refused, at the edge and in `hooks.server.ts` alike
(`passOpens` in `src/lib/access/gate.ts`). A
listener who taps the Cube, comes through the door or brings an unlock key is
handed that kind of pass instead, and the whole site opens for them as for anyone.

In SvelteKit a listener's pass rides on `locals.listenerPass`, never
`locals.pass`, so every check of `locals.pass` (the contribution forms, uploads)
still means a pass that opens the whole site. A signed-in account holding a pass
its session handed to the other kind of account (an admin made a listener, say)
is handed one of its own kind on its next page view or beat, so a role change
isn't outlasted by a pass that keeps sliding.

Scans shipped with the deployment (`static/artefacts/`) and the walk's audio
(`static/audio/meditation-walk/`) sit behind the edge gate, which can't read the
database to learn what is a listener's. So their pages sign each of those
files' URLs with a **file grant** (`src/lib/access/fileGrant.ts`,
`?grant=<expiry>.<HMAC>`, keyed from `BETTER_AUTH_SECRET` for its own purpose),
which the middleware checks: a grant opens one path under `/artefacts/` or
`/audio/meditation-walk/`, for reads only, for at least 12 hours (rounded up to
the hour so the browser's cache keeps serving the same URL). Bucket URLs, album
tracks among them, need no grant.

Admins set the role when creating an account (**Settings → New account**) and
change it later at **Settings → Accounts** (`/keeper/settings/accounts`), for
any account but their own, so the archive always keeps an admin. Someone already
signed in sees a new role within five minutes: better-auth's session cookie
cache (`cookieCache.maxAge` in `src/lib/server/auth.ts`) keeps serving the old
one until it lapses. The database holds `user.role` to these values with
`user_role_check` (migration `0011_listener_role`), so a new role needs a
migration as well as an entry in `src/lib/roles.ts`.

**Unlock keys open it from anywhere, for a while.** Any page also opens when its
URL carries `?whoislisteningwiththevoiceofthegarden=<key>` and `<key>` is a row
of the `remote_key` table that hasn't expired, so you can hand one person a link
like `https://<site>/?whoislisteningwiththevoiceofthegarden=tobyshorin` and have
it close by itself. Admins hand them out at **Settings → Unlock keys**
(`/keeper/settings/keys`): pick a key, and a date it stays open through (a week
from today unless you change it), and copy the link. The same page moves a key's
date, closes it now, or deletes it. A key can also be added by hand in Drizzle
Studio or any SQL shell:

```sql
INSERT INTO remote_key (unlock_key, expires_at) VALUES ('tobyshorin', '2026-12-31');
```

- `unlock_key` matches in any case (ASCII letters), so `TobyShorin` opens it too,
  and two keys differing only in case are refused.
- `expires_at` is an ISO date or date-time. A bare date (`2026-12-31`) keeps the
  key working through the end of that day, UTC; a date-time
  (`2026-12-31 18:00`, or `2026-12-31T18:00:00+01:00` with an offset) is the
  moment it stops, UTC unless it says otherwise. Anything SQLite can't read as a
  date is refused on insert, so a typo can't leave a key that never closes.
- To close a key early, delete its row or move `expires_at` into the past.

The middleware can't read the database, so it never lets a key through to the page:
it redirects the navigation to `/unlock?key=…&to=<page>`
(`src/routes/unlock/+server.ts`, `src/lib/access/key.server.ts`), which checks
the key (`src/lib/server/remoteKeys.ts`), hands out a pass and an upload draft as
a tap would, and goes on to the page without the key. An unknown key and an
expired one both land on `/locked` with the same message, and `/unlock` allows 20
tries per IP per hour, since keys made of names can be guessed. A pass a key
handed out slides like any other, so a visitor whose key expires keeps the site
until it has been off their screen for 20 minutes.

**Keys.** `NFC_SDM_META_KEY` and `NFC_SDM_FILE_KEY` (32 hex characters each) are
the AES-128 keys written onto the tag. They are their own env vars, not derived
from `BETTER_AUTH_SECRET`, so rotating the auth secret never bricks the tag.
Production refuses taps when they are unset or left at the all-zero factory
default. The pass itself is signed with a key derived from `BETTER_AUTH_SECRET`,
which the middleware also reads from the same project environment variables.

**Trying it locally.** `.env.example` ships NXP's all-zero test keys, which dev
accepts. With the site running, `pnpm nfc:tap` prints a valid tap URL for a fresh
random tag; open it to be let in. `pnpm nfc:tap --uid 04AABBCCDDEEFF --counter 7`
twice shows a replay refused. Add `--base https://<tunnel>` to test on a phone.

**Programming a tag** (e.g. the iPhone app "Secure NTAG 424 DNA", or NFC Ideas
on a Mac with an ACR1252U):

1. Generate three keys with `openssl rand -hex 16`: the meta key, the file key,
   and a new app master key. Keep all three in a password manager; set the first
   two in Vercel's environment variables.
2. Change **key 0 (the app master key)** from its default — otherwise anyone with
   the same app can rewrite the tag.
3. Write the NDEF URL
   `https://<site>/t?e=00000000000000000000000000000000&c=0000000000000000`.
4. Enable SDM: encrypted PICC data with UID and counter mirroring at the `e=`
   offset; SDMMAC at the `c=` offset, with the **MAC input offset equal to the MAC
   offset**; SDM meta-read → the meta key's slot; SDM file-read → the file key's
   slot; read counter on.
5. Set the NDEF file's **write access to key 0** (read stays free).
6. Tap it with a phone: you should land on `/` with an "Archive opened" note, and the
   URL should change with every tap.

Taps register their tag automatically (only a holder of the keys can produce a
valid one). To retire a lost tag, set its `revoked_at` in the `nfc_tag` table
(Drizzle Studio).

Known limits, accepted for now: scans and photographs uploaded to R2 (originals
included) stay reachable by their direct URL. Those URLs are random, and a
photograph's original can't be found from its published display URL (see
[Photographs](#photographs)), but anyone given one can read it. Search
engines see only `/locked`; and an iPhone opens the tapped link in a new Safari
tab — a `/locked` tab left open moves on by itself when the visitor returns to
it.

## Archive Stream (installation)

An event mode: a projector shows the whole public archive as a field on water,
and a frosted iPad is the only control. One finger moves the water under a fixed
lens, and whatever drifts into it blooms. Two fingers pinch the field closer or
farther. Zoomed out, the lens rests, the event cards go, and the pictures thin
out evenly rather than shrinking to specks. The pages are `/installation` (the
projector) and `/installation/pad` (the iPad), joined by a small Cloudflare
Worker relay. Setup, deployment and the night's checklist are in
[relay/README.md](relay/README.md).

## Conductor

`.conductor/settings.toml` defines the workspace lifecycle:

- **Setup** (on workspace create): `pnpm install && pnpm db:setup:local`
- **Run** (`dev`, the default 🚀 button): starts DB + RustFS + Studio + site
  together via `concurrently`
  - `db` → `turso dev` serving `local.db` on `CONDUCTOR_PORT+1`
  - `rustfs` → RustFS S3 store on `CONDUCTOR_PORT+2` (dev stand-in for R2);
    `scripts/init-bucket.mjs` creates the bucket + public-read policy + CORS rule
    on boot.
    Data is ephemeral (no volume) — the bucket is recreated each boot
  - `studio` → `drizzle-kit studio` backend on `CONDUCTOR_PORT+3` (UI at
    <https://local.drizzle.studio>)
  - `web` → `vite dev` on `CONDUCTOR_PORT`, with `DATABASE_URL`, `S3_ENDPOINT`,
    and `R2_PUBLIC_URL` injected to point at the local DB + RustFS
  - On startup the run frees ports `CONDUCTOR_PORT+1` / `+3` and removes any stale
    RustFS container; an exit trap removes the container — so relaunches stay clean
- **`run_mode = "concurrent"`** — each workspace is its own git worktree with its
  own `local.db` and port range, so multiple workspaces run at once safely.

`.env` (gitignored) is copied into each new workspace via `file_include_globs`,
along with `.env.production`. The run script overrides `DATABASE_URL`, `S3_ENDPOINT`,
and `R2_PUBLIC_URL`; `.env` supplies the RustFS credentials, `BETTER_AUTH_SECRET`,
and `ORIGIN`. See `.env.example`.

Requires:

- Turso CLI: `brew install tursodatabase/tap/turso`
- Docker (for the local RustFS container) — Docker Desktop running before you hit Run.

## Developing without Conductor

One command brings up the database, RustFS, Drizzle Studio, and the site, wired
together (mirrors the Conductor `dev` run on fixed ports — web `5173`, DB `8081`,
Studio `4983`, RustFS `9000`). Needs the Turso CLI; Docker is optional (see below):

```sh
pnpm install
pnpm db:setup:local   # once — boots a throwaway sqld and seeds local.db over its URL
pnpm dev:local        # db + rustfs + studio + site, all wired
```

`pnpm dev:local` runs `scripts/dev-local.sh` (via `concurrently`): starts `turso dev`,
a RustFS container, `drizzle-kit studio`, runs `scripts/init-bucket.mjs`, then
`vite dev` with `DATABASE_URL`, `S3_ENDPOINT`, and `R2_PUBLIC_URL` injected. Ctrl-C
stops all. **Docker not running?** It degrades to DB + Studio + site only (scan
and photograph uploads disabled) instead of failing.

**Safe relaunch:** the script force-frees ports `8081` + `4983` and force-removes any
leftover RustFS container on startup, and an exit trap removes the container on
teardown. So even a dirty Ctrl-C (Docker or `drizzle-kit studio` surviving `SIGTERM`)
never leaves a held port or orphaned container to block the next `pnpm dev:local`.

The DB is always reached over its libsql **URL** (`http://127.0.0.1:8081`, served by
`turso dev`) — never `file:local.db` directly — so nothing double-writes the SQLite
file. `db:setup:local` even spins up its own ephemeral sqld to seed over that URL.

Prefer separate terminals, or only need some pieces? Each part has its own script:

```sh
pnpm dev:db            # turso dev serving local.db on :8081
pnpm dev:storage       # RustFS S3 store on :9000
pnpm dev:storage:init  # create the bucket + public-read policy + CORS (once RustFS is up)
DATABASE_URL=http://127.0.0.1:8081 \
  S3_ENDPOINT=http://127.0.0.1:9000 \
  R2_PUBLIC_URL=http://127.0.0.1:9000/tag-archive pnpm dev   # the site
```

Not exercising uploads? Run `pnpm dev:db` + `DATABASE_URL=http://127.0.0.1:8081 pnpm dev`.

Inspect the local DB with Drizzle Studio (opens at <https://local.drizzle.studio>).
`pnpm dev:local` already starts it on `:4983`. To run it standalone (e.g. alongside
`pnpm dev:db` only), start the DB first, then point Studio at its URL:

```sh
DATABASE_URL=http://127.0.0.1:8081 pnpm db:studio
```

## Testing on a phone (ngrok)

Bare minimum — dev server already running on `:5173`:

If not already done, run `ngrok config add-authtoken <token>` to connect your system to your free ngrok domain. Then put that domain in as a flag to host against:

```sh
ngrok http 5173 --url=nervous-balmy-crispy.ngrok-free.dev
```

Use the **HTTPS** URL, not your Mac's LAN IP. The scanner calls
`navigator.mediaDevices.getUserMedia`, which only exists in a secure context —
over plain `http://192.168.x.x:5173` the camera is silently unavailable and
`PageScanner` falls back to its no-camera path.

`vite.config.ts` allowlists the `ngrok-free.dev` / `ngrok-free.app` / `ngrok.dev` /
`ngrok.app` wildcards so Vite's DNS-rebinding guard doesn't reject the tunnel's
`Host` header.

Login on the phone also needs `ORIGIN` in `.env` to match the tunnel URL
(better-auth uses it as `baseURL`):

```sh
# .env → ORIGIN="https://nervous-balmy-crispy.ngrok-free.dev"
```

The `--url=` domain is a free reserved dev domain, so it stays the same across
runs and `ORIGIN` only has to be set once. It's tied to one ngrok account.

The tunnel exposes the dev server and `local.db` to anyone with the URL. Ctrl-C
when done.

## Building

```sh
pnpm build      # production build
pnpm preview    # preview it
```

## Deploying

The site runs on Vercel (`@sveltejs/adapter-vercel`, configured in
`vite.config.ts`; platform settings in `vercel.json`).

- **Production only.** Vercel builds `main` and nothing else from git
  (`git.deploymentEnabled`). For a preview of a pull request, comment `/deploy`
  on it (`.github/workflows/deploy-command.yml`); previews are behind Vercel
  Authentication. A preview signs keepers in at its own URL, not `ORIGIN`
  (`src/lib/server/origin.ts`). Photograph uploads fail there unless its exact
  origin is added to the bucket's CORS rule (see [CORS](#cors)).
- **Environment variables** go in Vercel → Project → Settings → Environment
  Variables, for Production (and Preview, for `/deploy`). The server reads only
  the variables `src/env.ts` declares, so a new one goes there too. Use
  `.env.example` as the checklist, plus `CRON_SECRET`: a random string of at least 16 characters,
  which Vercel sends as the daily sweep's bearer. Without it the sweep refuses to
  run.
- **Node 24 or later**, set as a floor by `engines.node` (`>=24`) in
  `package.json`. Vercel resolves that range to the newest major it offers (26.x
  today) and moves up on its own when it adds one; the range overrides the
  project's Node.js setting. The adapter gives the functions the same version it
  built with, and the GitHub workflows install the newest LTS to match. Locally,
  `engine-strict` in `.npmrc` makes `pnpm install` refuse anything below 24. To
  hold production on one major instead, set `engines.node` to that major (e.g.
  `26.x`).
- **pnpm 11**, pinned exactly by `packageManager` in `package.json`. Vercel
  installs with it (without it, Vercel picks a pnpm by the project's creation
  date, which meant pnpm 10), the GitHub workflows' `pnpm/action-setup` reads
  it, and a local pnpm switches to it. The lockfile, `allowBuilds` in
  `pnpm-workspace.yaml` and the one-day `minimumReleaseAge` that holds back
  brand-new releases are all pnpm 11's. To upgrade, change that one line.
- **The daily sweep** runs once a day, at some point in the hour after midnight
  UTC (the Hobby plan's cron precision). Run it by hand with
  `curl -H "Authorization: Bearer $CRON_SECRET" https://<site>/api/cron/sweep-submissions`.
- **Building locally with `vercel build`** needs nothing special: the gate uses the
  `middleware.ts` file convention, which every Vercel CLI picks up.
- **Image optimization** covers the bucket's images only, as WebP, at the widths in
  `src/lib/images/cdnWidths.js`. The Hobby plan includes 5,000 transformations a
  month; past that, `OptimizedImage` falls back to the original file.
- **Fluid compute** must stay on (the default for new projects): the daily sweep
  asks for 300 seconds, which Hobby allows only with it.
