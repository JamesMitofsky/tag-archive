import { relations, sql } from 'drizzle-orm';
import {
	check,
	customType,
	index,
	integer,
	primaryKey,
	real,
	sqliteTable,
	text,
	uniqueIndex
} from 'drizzle-orm/sqlite-core';
import type { AudioType } from '../../audioType';
import type { ImageType } from '../../imageType';
import { user } from './auth.schema';

/**
 * Audit columns every table carries: when the row was created/last updated and
 * which user did each. Returns fresh column builders per call so each table gets
 * its own instances. Timestamps mirror the auth tables' convention
 * (`created_at`/`updated_at`, ms epoch, SQL default + `$onUpdate`). The `*_by`
 * columns are nullable text FKs to `user.id`: null means no attributed actor
 * (seed import, migration, system write) rather than an unknown user.
 */
const auditColumns = () => ({
	createdAt: integer('created_at', { mode: 'timestamp_ms' })
		.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
		.notNull(),
	updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
		.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
		.$onUpdate(() => new Date())
		.notNull(),
	createdBy: text('created_by').references(() => user.id),
	updatedBy: text('updated_by').references(() => user.id)
});

/**
 * Surrogate primary key for every table that owns one: a plain SQLite
 * `INTEGER PRIMARY KEY AUTOINCREMENT`.
 *
 * Without `AUTOINCREMENT` the column is a rowid alias, and SQLite assigns
 * `max(rowid) + 1` — so deleting the highest row hands its number to the next
 * insert. Ids are written on the physical artefacts these rows describe, so a
 * reused id would point a real object at someone else's record. `AUTOINCREMENT`
 * keeps a high-water mark in `sqlite_sequence` and never reissues a number.
 *
 * Cost is a second table read/write per insert and ids that skip after a
 * delete — both irrelevant at this table size, and gaps are expected here
 * anyway. Only applies to single-column integer keys: the join tables use
 * composite keys and the auth tables text ids, neither of which SQLite allows
 * this on.
 */
const autoIncrementId = () => integer('id').primaryKey({ autoIncrement: true });

/**
 * Provenance flag every contributor-creatable entity carries. A contributor's
 * submission lands as a proposed addition — `proposed_addition` true — until a
 * keeper (admin) vets it; admin-authored rows are created already-vetted
 * (false). Named distinctly from any existing "needs review" concept. Set at
 * insert from the submitter's role (see `isProposedAddition` in ./proposals),
 * never inferred from the actor columns at read time.
 */
const proposalColumns = () => ({
	proposedAddition: integer('proposed_addition', { mode: 'boolean' }).notNull().default(false)
});

/**
 * A series: the banner that connects several events held under one recurring
 * name (e.g. weekly "Yoga in the Garden", monthly "Music in the Garden").
 * A series exists only when several events are connected — a one-off event has
 * no series. `name` is unique so the same banner resolves to one row; the events
 * it groups are derived from `event.seriesId`, never stored as a count/flag.
 */
export const series = sqliteTable('series', {
	id: autoIncrementId(),
	name: text('name').notNull().unique(),
	// Optional blurb describing the banner; null when the series has no description.
	description: text('description'),
	// Defaults inherited by events under this banner; all null when unset.
	// `defaultDayOfWeek` is a weekday name ("Friday"), `defaultTime` a free label
	// ("6:00 PM"), `frequency` a human recurrence ("4th Friday of every month").
	defaultDayOfWeek: text('default_day_of_week'),
	defaultTime: text('default_time'),
	frequency: text('frequency'),
	...proposalColumns(),
	...auditColumns()
});

/**
 * An event: a single real happening on one date. Its own date and description;
 * `seriesId` links it to a banner when it's one of several connected events,
 * and is null for a one-off. Source: the U Street community export
 * (src/lib/data/seed-data.json).
 */
export const event = sqliteTable(
	'event',
	{
		id: autoIncrementId(),
		// This event's own title, e.g. "Music in the Garden ft. Yaddiya". Often shared
		// across a series, but may vary per event — series membership is `seriesId`,
		// not an exact title match (curated via the export's `series` field at seed).
		title: text('title').notNull(),
		// The series this event belongs to; null for a one-off (unconnected) event.
		seriesId: integer('series_id').references(() => series.id),
		// ISO date (YYYY-MM-DD) the event took place.
		date: text('date').notNull(),
		// Free-text time span as published, e.g. "11:00 AM – 11:30 AM". Not parsed.
		time: text('time'),
		location: text('location'),
		// Description specific to this event — distinct events in one series routinely
		// carry different text.
		description: text('description'),
		// Canonical source URL for this event.
		url: text('url'),
		// Data-quality flags from the export: the event may be a mislabelled series
		// boundary / one-off. Kept for manual review, never drives logic.
		mayHaveException: integer('may_have_exception', { mode: 'boolean' }).notNull().default(false),
		possibleExceptionDescription: text('possible_exception_description'),
		...proposalColumns(),
		...auditColumns()
	},
	(t) => [
		// Covers the series list's per-banner aggregation: grouping by series_id with
		// count / min(date) / max(date) is served entirely from this index, no table
		// scan. Ordered (series_id, date) so each group's date span is an index range.
		index('event_series_date_idx').on(t.seriesId, t.date),
		// Serves the events list's `ORDER BY date DESC, id DESC` slice without sorting
		// the whole table: the leading (series_id, date) index can't answer a pure
		// date order, so the top-of-list page needs its own (date, id) index.
		index('event_date_id_idx').on(t.date, t.id),
		// Accelerates title searches and joins
		index('event_title_idx').on(t.title)
	]
);

/**
 * A person. One canonical row per name, reused across roles: the same person can
 * be the provenance (contributor/source) of an artefact and the host of an
 * event. Roles live on the join tables (`artefactProvenance`, `eventHost`), so a
 * person is normalised once and searchable everywhere. `name` is unique —
 * find-or-create by name keeps it canonical.
 */
export const person = sqliteTable(
	'person',
	{
		id: autoIncrementId(),
		name: text('name').notNull().unique(),
		...auditColumns()
	},
	(t) => [
		// Explicit index on person name for search matching and join acceleration
		index('person_name_idx').on(t.name)
	]
);

/**
 * Many-to-many link between events and their hosts. An event may have several
 * hosts; a person hosts many events.
 */
export const eventHost = sqliteTable(
	'event_host',
	{
		eventId: integer('event_id')
			.notNull()
			.references(() => event.id, { onDelete: 'cascade' }),
		personId: integer('person_id')
			.notNull()
			.references(() => person.id),
		...auditColumns()
	},
	(t) => [
		primaryKey({ columns: [t.eventId, t.personId] }),
		index('event_host_person_id_idx').on(t.personId)
	]
);

/**
 * Temperance Alley Garden (TAG) archive artefact.
 * Shape mirrors the source airtable export (the `artefacts` array in
 * src/lib/data/seed-data.json), except `event`
 * and `provenance`, which are normalised into their own tables (see `eventId`
 * and the `artefactProvenance` join).
 */
export const artefact = sqliteTable(
	'artefact',
	{
		id: autoIncrementId(),
		// Title of the archived object, e.g. "Symphonic Steep Program".
		artefact: text('artefact').notNull(),
		// The specific event this artefact came from; nullable — some artefacts have
		// no matching event, or reference a series without pinning to one date.
		// A series is reachable transitively via the linked event's `seriesId`.
		eventId: integer('event_id').references(() => event.id),
		// ISO date at whatever precision is actually known: `YYYY-MM-DD` for an
		// exact day, `YYYY-MM` when only the month is, `YYYY` when only the year
		// is. Truncating the string rather than storing a separate precision flag
		// keeps value and precision from ever disagreeing, and leaves
		// lexicographic order equal to chronological order — so the
		// `(date, id)` index below and every `ORDER BY date` still hold.
		// NULL when the artefact is deliberately undated: SQLite sorts NULL
		// lowest, so `ORDER BY date DESC` lists undated artefacts last.
		// See #lib/partialDate for the parsers, formatters, and the reasoning.
		date: text('date'),
		// TAG program area tags. Multi-value → JSON string array.
		programArea: text('program_area', { mode: 'json' }).$type<string[]>().notNull().default([]),
		description: text('description'),
		// Public URLs of the attached scan images, in display order.
		// Multi-value → JSON string array; empty when nothing is attached.
		fileUrls: text('file_urls', { mode: 'json' }).$type<string[]>().notNull().default([]),
		// Physical storage location, e.g. "Binder" / "Bin".
		location: text('location'),
		// When a keeper vetted this proposed addition into the public archive (see
		// `approveProposed`). Null for a row created already vetted, and for one
		// approved before this column existed, whose approval time was never kept.
		// So the moment an artefact went public is `coalesce(approved_at,
		// created_at)`: what /keeper/live orders its arrivals by.
		approvedAt: integer('approved_at', { mode: 'timestamp_ms' }),
		...proposalColumns(),
		...auditColumns()
	},
	(t) => [
		// Serves the artefact list's `ORDER BY date DESC, id DESC`: walk the index in
		// order instead of a temp b-tree sort. Cheap now, matters once the table grows
		// to ~1k rows. Mirrors event's (date, id) index.
		index('artefact_date_id_idx').on(t.date, t.id),
		// FK index for event joins
		index('artefact_event_id_idx').on(t.eventId),
		// Accelerates title searches
		index('artefact_title_idx').on(t.artefact)
	]
);

/**
 * Many-to-many link between artefacts and their provenance people. An artefact
 * has several contributors; a person is the provenance of many artefacts.
 */
export const artefactProvenance = sqliteTable(
	'artefact_provenance',
	{
		artefactId: integer('artefact_id')
			.notNull()
			.references(() => artefact.id, { onDelete: 'cascade' }),
		personId: integer('person_id')
			.notNull()
			.references(() => person.id),
		...auditColumns()
	},
	(t) => [
		primaryKey({ columns: [t.artefactId, t.personId] }),
		index('artefact_prov_person_id_idx').on(t.personId)
	]
);

/**
 * A set of photographs uploaded together: one or several images, with an
 * optional description and an optional event. Unlike an artefact it has no
 * title, location or program areas; its display label is derived (see
 * #lib/images/label). Contributor-creatable, so it carries the proposal flag
 * and waits in the review queue like an artefact.
 */
export const imageSet = sqliteTable(
	'image_set',
	{
		id: autoIncrementId(),
		description: text('description'),
		// The event the photographs were taken at; nullable, no cascade (like artefact).
		eventId: integer('event_id').references(() => event.id),
		// A partial date (see #lib/partialDate), NULL when undated. Derived from the
		// photographs' own capture dates — the earliest day among them — unless an
		// admin overrode it on the edit page (`dateAuto` false).
		date: text('date'),
		// True while `date` follows the photographs; false once an admin set it by hand.
		dateAuto: integer('date_auto', { mode: 'boolean' }).notNull().default(true),
		...proposalColumns(),
		...auditColumns()
	},
	(t) => [
		// Serves the list order `ORDER BY date DESC, id DESC`, as on artefact and event.
		index('image_set_date_id_idx').on(t.date, t.id),
		// FK index for event joins.
		index('image_set_event_id_idx').on(t.eventId)
	]
);

/** One parsed metadata segment (tag → JSON-safe value). */
export type MetadataSegment = Record<string, unknown>;

/**
 * A photograph's parsed metadata, as stored per image (see
 * #lib/server/imageMetadata). Each segment is exifr's translated output for it,
 * binary values removed. Never published: it can carry GPS and device details.
 */
export type ImageMetadata = {
	ifd0?: MetadataSegment;
	exif?: MetadataSegment;
	gps?: MetadataSegment;
	xmp?: MetadataSegment;
	iptc?: MetadataSegment;
	/** A summary of the embedded color profile, not the profile itself. */
	icc?: MetadataSegment;
	/**
	 * Segments that lost data to the size cap, in the order they were cut: a
	 * segment named here and absent was left out whole; one still present was
	 * cut to its essential fields.
	 */
	omitted?: string[];
};

/**
 * One photograph. Two stored objects per row: the original exactly as uploaded
 * (`original_url`, bit-for-bit, metadata intact) and a WebP display copy
 * (`url`, at most 2560px on its longest edge, no metadata) that can always be
 * regenerated from the original. Rows are created by the upload's finalize step
 * before any set exists, so `set_id` is NULL until a form attaches the image;
 * unattached rows older than a day are swept (see #lib/server/uploads).
 */
export const image = sqliteTable(
	'image',
	{
		id: autoIncrementId(),
		setId: integer('set_id').references(() => imageSet.id, { onDelete: 'cascade' }),
		// Display order within the set, 0-based.
		position: integer('position').notNull().default(0),
		// Public URL of the WebP display copy.
		url: text('url').notNull(),
		// Public URL of the original upload. Unique: finalize is idempotent on it.
		originalUrl: text('original_url').notNull(),
		// The original's type as sniffed from its bytes, never as the client declared it.
		originalType: text('original_type').$type<ImageType>().notNull(),
		// The file name the uploader's device gave the original, if any.
		originalName: text('original_name'),
		originalBytes: integer('original_bytes').notNull(),
		// Size and pixel dimensions of the WebP display copy.
		bytes: integer('bytes').notNull(),
		width: integer('width').notNull(),
		height: integer('height').notNull(),
		// The photograph's ThumbHash, base64 (see #lib/images/placeholder): the
		// blur a print shows while its pixels load. NULL when the uploader's
		// browser couldn't make one, or for a row not yet backfilled
		// (scripts/backfill-placeholders.ts).
		placeholder: text('placeholder'),
		// Wall-clock capture time `YYYY-MM-DDTHH:MM:SS` (or `YYYY-MM-DD` when the
		// photo only records a day, as some XMP dates do) from the photo's own
		// metadata, as the camera recorded it (no time zone applied), or NULL.
		capturedAt: text('captured_at'),
		// The camera's UTC offset at capture (`+02:00`), when it recorded one.
		capturedOffset: text('captured_offset'),
		metadata: text('metadata', { mode: 'json' }).$type<ImageMetadata | null>(),
		...auditColumns()
	},
	(t) => [
		uniqueIndex('image_original_url_idx').on(t.originalUrl),
		// A set's images in display order.
		index('image_set_position_idx').on(t.setId, t.position),
		// The unattached-image sweep scans by age.
		index('image_created_at_idx').on(t.createdAt)
	]
);

/**
 * The dimension of every stored photograph embedding (see
 * #lib/server/imageEmbeddings). Part of the column's declared type, so a model
 * of another size needs a migration as well as a re-embed.
 */
export const EMBEDDING_DIMENSIONS = 768;

/**
 * A libSQL vector column: little-endian float32s, which `vector_distance_cos`
 * reads as they are. The declared length isn't enforced by libSQL, so writers
 * check it (see `vectorBytes`).
 */
const f32Vector = customType<{ data: Uint8Array; driverData: Uint8Array }>({
	dataType: () => `F32_BLOB(${EMBEDDING_DIMENSIONS})`
});

/**
 * Where a photograph sits in the space its text queries are embedded into, so
 * /images can find it by what it shows ("flower", "painting"), not only by the
 * words its set was given (see #lib/server/imageEmbeddings). Derived from the
 * display copy, and never published: search runs on the server and answers
 * with image ids only.
 *
 * A table of its own rather than columns on `image`, so every read of an image
 * row doesn't haul a 3 KB vector along, and a photograph that goes takes its
 * vector with it (the cascade). `model` names what made the vector: one made by
 * any other model than the current one is stale, is never compared with a
 * query, and is replaced by the next catch-up.
 */
export const imageEmbedding = sqliteTable('image_embedding', {
	imageId: integer('image_id')
		.primaryKey()
		.references(() => image.id, { onDelete: 'cascade' }),
	model: text('model').notNull(),
	vector: f32Vector('vector').notNull(),
	createdAt: integer('created_at', { mode: 'timestamp_ms' })
		.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
		.notNull()
});

/**
 * An album: recorded music uploaded as an ordered set of tracks, with a title,
 * an optional artist, description and event, and a partial date. Its own kind
 * of entry beside artefacts and image sets, with its own public section
 * (/music). Keepers upload albums (see #lib/server/albums); a contributor's
 * lands as a proposed addition and waits in the review queue like the rest.
 *
 * `artist` is free text ("The Garden Choir", "Yaddiya & friends") rather than
 * a link to `person`: who performed is credited as written on the recording,
 * and is searched as text.
 */
export const album = sqliteTable(
	'album',
	{
		id: autoIncrementId(),
		title: text('title').notNull(),
		artist: text('artist'),
		description: text('description'),
		// The event it was recorded at, or released for; nullable, no cascade (like artefact).
		eventId: integer('event_id').references(() => event.id),
		// A partial date (see #lib/partialDate), NULL when deliberately undated.
		date: text('date'),
		...proposalColumns(),
		...auditColumns()
	},
	(t) => [
		// Serves the list order `ORDER BY date DESC, id DESC`, as on artefact and image_set.
		index('album_date_id_idx').on(t.date, t.id),
		index('album_event_id_idx').on(t.eventId)
	]
);

/**
 * One track of an album: a single audio file, stored exactly as uploaded.
 * Like a photograph (see `image`), a row is created by the upload's finalize
 * step before any album exists, so `album_id` is NULL until a form attaches
 * it; unattached rows older than a day are swept (see #lib/server/uploads).
 */
export const track = sqliteTable(
	'track',
	{
		id: autoIncrementId(),
		albumId: integer('album_id').references(() => album.id, { onDelete: 'cascade' }),
		// Play order within the album, 0-based.
		position: integer('position').notNull().default(0),
		title: text('title').notNull(),
		// Public URL of the audio file. Unique: finalize is idempotent on it.
		url: text('url').notNull(),
		// The type as sniffed from the file's bytes, never as the client declared it.
		type: text('type').$type<AudioType>().notNull(),
		bytes: integer('bytes').notNull(),
		// Length in seconds, as the uploader's browser measured it, or NULL when it
		// couldn't. Shown in track lists, never relied on: the player reads the
		// file's own length once it loads.
		duration: real('duration'),
		// The file name the uploader's device gave it, if any.
		originalName: text('original_name'),
		...auditColumns()
	},
	(t) => [
		uniqueIndex('track_url_idx').on(t.url),
		// An album's tracks in play order.
		index('track_album_position_idx').on(t.albumId, t.position),
		// The unattached-track sweep scans by age.
		index('track_created_at_idx').on(t.createdAt)
	]
);

/**
 * The one image an event features (see #lib/server/eventFeatures): either a
 * photograph (`image_id`) or one page of an artefact's scans (`artefact_id`
 * plus the page's URL, since an artefact's pages are URLs in its `file_urls`
 * rather than rows). One row per event; no row means no feature image.
 *
 * A row of its own rather than columns on `event` so every way the source can
 * go away takes the choice with it: deleting the event, the photograph (or the
 * set it belongs to) or the artefact cascades here. What a cascade can't see is
 * an artefact page dropped from `file_urls`, or a photograph detached from its
 * set, so readers resolve the row against its source every time and treat a
 * page or photograph that is no longer there as no feature image.
 *
 * The CHECK keeps the row to exactly one source, so it can never name both a
 * photograph and a page, or a page without its artefact.
 */
export const eventFeatureImage = sqliteTable(
	'event_feature_image',
	{
		eventId: integer('event_id')
			.primaryKey()
			.references(() => event.id, { onDelete: 'cascade' }),
		imageId: integer('image_id').references(() => image.id, { onDelete: 'cascade' }),
		artefactId: integer('artefact_id').references(() => artefact.id, { onDelete: 'cascade' }),
		// The featured page: one of the artefact's `file_urls`, exactly as stored there.
		artefactFileUrl: text('artefact_file_url'),
		...auditColumns()
	},
	(t) => [
		// A cascade from `image` or `artefact` looks rows up by these columns.
		index('event_feature_image_image_id_idx').on(t.imageId),
		index('event_feature_image_artefact_id_idx').on(t.artefactId),
		check(
			'event_feature_image_source_check',
			sql`(${t.imageId} IS NOT NULL AND ${t.artefactId} IS NULL AND ${t.artefactFileUrl} IS NULL) OR (${t.imageId} IS NULL AND ${t.artefactId} IS NOT NULL AND ${t.artefactFileUrl} IS NOT NULL)`
		)
	]
);

/**
 * Fixed-window request counters for anonymous writes (see
 * #lib/server/rateLimit). `key` is `<bucket>:<hashed subject>` — the subject is
 * an IP address or draft id, hashed so no raw address is stored. Each key holds
 * only its current window; the daily sweep deletes stale rows.
 */
export const rateLimit = sqliteTable('rate_limit', {
	key: text('key').primaryKey(),
	windowStart: integer('window_start').notNull(),
	count: integer('count').notNull()
});

/**
 * The NFC tags (NTAG 424 DNA) whose taps open the site (see
 * #lib/server/nfc/taps). `uid` is the tag's 7-byte hardware id as uppercase
 * hex. `last_counter` is the highest tap counter accepted so far: a tap must
 * beat it, so a copied tap URL can never be replayed. A tag registers itself on
 * its first genuine tap — only a holder of the SDM keys can produce one — and a
 * lost tag is disabled by setting `revoked_at`.
 */
export const nfcTag = sqliteTable('nfc_tag', {
	uid: text('uid').primaryKey(),
	lastCounter: integer('last_counter').notNull(),
	label: text('label'),
	revokedAt: integer('revoked_at', { mode: 'timestamp_ms' }),
	firstSeenAt: integer('first_seen_at', { mode: 'timestamp_ms' }).notNull(),
	lastSeenAt: integer('last_seen_at', { mode: 'timestamp_ms' }).notNull()
});

/**
 * Unlock keys: hand-entered values that open the archive from anywhere through
 * `?whoislisteningwiththevoiceofthegarden=<unlock_key>` (see
 * #lib/access/key.server and src/routes/unlock). A keeper adds a row to hand
 * one out; it stops working once `expires_at` passes, and deleting the row (or
 * moving `expires_at` into the past) closes it early.
 *
 * Both columns are text so they can be typed by hand in Drizzle Studio or a SQL
 * shell. `unlock_key` matches case-insensitively (ASCII letters only, as SQLite's
 * `lower()` folds), so two keys differing only in case are refused by the
 * unique index. `expires_at` is an ISO 8601 date or date-time: a bare date
 * (`2026-12-31`) keeps the key working through the end of that day, UTC; a
 * date-time (`2026-12-31 18:00`, `2026-12-31T18:00:00+01:00`) is the exact
 * moment it stops, UTC unless it carries an offset. The CHECK refuses anything
 * SQLite can't read as a date, so a typo can't leave a key that never opens, or
 * never closes.
 */
export const remoteKey = sqliteTable(
	'remote_key',
	{
		unlockKey: text('unlock_key').primaryKey(),
		expiresAt: text('expires_at').notNull()
	},
	(t) => [
		uniqueIndex('remote_key_unlock_key_lower_idx').on(sql`lower(${t.unlockKey})`),
		// The visitor's value is trimmed before it is looked up, so a stored key
		// with stray spaces could never match: refuse it here instead.
		check(
			'remote_key_unlock_key_check',
			sql`${t.unlockKey} <> '' AND ${t.unlockKey} = trim(${t.unlockKey})`
		),
		check(
			'remote_key_expires_at_check',
			sql`${t.expiresAt} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*' AND julianday(${t.expiresAt}) IS NOT NULL`
		)
	]
);

/**
 * The artefacts a listener's account may view (see #lib/roles): one row per
 * account and artefact, chosen by an admin at Admin → Accounts. A listener
 * who never tapped the Cube sees these and nothing else, on /gazing; a row
 * whose artefact is still a proposed addition stays hidden there until vetted.
 * Rows outlive a change of role, so an account made a listener again finds its
 * choices where they were, and go with the account or the artefact.
 */
export const listenerArtefact = sqliteTable(
	'listener_artefact',
	{
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		artefactId: integer('artefact_id')
			.notNull()
			.references(() => artefact.id, { onDelete: 'cascade' }),
		...auditColumns()
	},
	(t) => [
		primaryKey({ columns: [t.userId, t.artefactId] }),
		index('listener_artefact_artefact_id_idx').on(t.artefactId)
	]
);

/**
 * The albums a listener's account may hear, one row per account and album,
 * chosen beside its artefacts at Admin → Accounts (see `listenerArtefact`,
 * whose rules these follow: a row for an album still awaiting review stays
 * hidden until vetted, and rows go with the account or the album).
 */
export const listenerAlbum = sqliteTable(
	'listener_album',
	{
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		albumId: integer('album_id')
			.notNull()
			.references(() => album.id, { onDelete: 'cascade' }),
		...auditColumns()
	},
	(t) => [
		primaryKey({ columns: [t.userId, t.albumId] }),
		index('listener_album_album_id_idx').on(t.albumId)
	]
);

/**
 * The listener accounts given the garden meditation walk, one row each. The
 * walk is files of the deployment, not a row of the archive, so there is
 * nothing to point at: the row is the grant. Kept off better-auth's `user`
 * table, which this app does not own the shape of, and gone with the account.
 */
export const listenerWalk = sqliteTable('listener_walk', {
	userId: text('user_id')
		.primaryKey()
		.references(() => user.id, { onDelete: 'cascade' }),
	...auditColumns()
});

/**
 * The Cloud Keeper's Code (/keeper/settings/code): the one document for admins
 * alone, as Markdown, written and revised on its page. It is kept here rather
 * than in the repository because the repository is public, and the code is
 * not. One row only, which the CHECK holds to `id` 1; `updated_at` and
 * `updated_by` say who last changed it.
 */
export const keeperCode = sqliteTable(
	'keeper_code',
	{
		id: integer('id').primaryKey(),
		markdown: text('markdown').notNull(),
		...auditColumns()
	},
	(t) => [check('keeper_code_single_row_check', sql`${t.id} = 1`)]
);

// Relations power `db.query` relational loads.
export const seriesRelations = relations(series, ({ many }) => ({
	events: many(event)
}));
export const eventRelations = relations(event, ({ one, many }) => ({
	series: one(series, { fields: [event.seriesId], references: [series.id] }),
	hosts: many(eventHost),
	artefacts: many(artefact),
	imageSets: many(imageSet),
	albums: many(album),
	featureImage: one(eventFeatureImage, {
		fields: [event.id],
		references: [eventFeatureImage.eventId]
	})
}));
export const personRelations = relations(person, ({ many }) => ({
	artefacts: many(artefactProvenance),
	events: many(eventHost)
}));
export const eventHostRelations = relations(eventHost, ({ one }) => ({
	event: one(event, { fields: [eventHost.eventId], references: [event.id] }),
	person: one(person, { fields: [eventHost.personId], references: [person.id] })
}));
export const artefactRelations = relations(artefact, ({ one, many }) => ({
	event: one(event, { fields: [artefact.eventId], references: [event.id] }),
	provenance: many(artefactProvenance)
}));
export const artefactProvenanceRelations = relations(artefactProvenance, ({ one }) => ({
	artefact: one(artefact, {
		fields: [artefactProvenance.artefactId],
		references: [artefact.id]
	}),
	person: one(person, {
		fields: [artefactProvenance.personId],
		references: [person.id]
	})
}));

export const imageSetRelations = relations(imageSet, ({ one, many }) => ({
	event: one(event, { fields: [imageSet.eventId], references: [event.id] }),
	images: many(image)
}));
export const imageRelations = relations(image, ({ one }) => ({
	set: one(imageSet, { fields: [image.setId], references: [imageSet.id] })
}));

export const albumRelations = relations(album, ({ one, many }) => ({
	event: one(event, { fields: [album.eventId], references: [event.id] }),
	tracks: many(track)
}));
export const trackRelations = relations(track, ({ one }) => ({
	album: one(album, { fields: [track.albumId], references: [album.id] })
}));

export type Series = typeof series.$inferSelect;
export type NewSeries = typeof series.$inferInsert;
export type Event = typeof event.$inferSelect;
export type NewEvent = typeof event.$inferInsert;
export type Person = typeof person.$inferSelect;
export type NewPerson = typeof person.$inferInsert;
export type Artefact = typeof artefact.$inferSelect;
export type NewArtefact = typeof artefact.$inferInsert;
/**
 * Artefact as the UI reads it: linked event title flattened in (null when
 * unlinked) and provenance re-expanded to a plain name array from the join table.
 */
export type ArtefactWithEvent = Artefact & { event: string | null; provenance: string[] };
/**
 * Event as the keeper list reads it: series name flattened in (null for a
 * one-off) and hosts re-expanded to a plain name array from the join table.
 */
export type EventWithMeta = Event & { series: string | null; hosts: string[] };
export type ImageSet = typeof imageSet.$inferSelect;
export type NewImageSet = typeof imageSet.$inferInsert;
export type Image = typeof image.$inferSelect;
export type NewImage = typeof image.$inferInsert;
export type EventFeatureImage = typeof eventFeatureImage.$inferSelect;
/**
 * Image set as the keeper views read it: linked event title flattened in (null
 * when unlinked) and its images in display order.
 */
export type ImageSetWithMeta = ImageSet & { event: string | null; images: Image[] };

export type Album = typeof album.$inferSelect;
export type NewAlbum = typeof album.$inferInsert;
export type Track = typeof track.$inferSelect;
export type NewTrack = typeof track.$inferInsert;
/**
 * Album as the keeper views read it: linked event title flattened in (null
 * when unlinked) and its tracks in play order.
 */
export type AlbumWithMeta = Album & { event: string | null; tracks: Track[] };

export * from './auth.schema';
