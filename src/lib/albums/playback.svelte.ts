/**
 * Playback for anything heard in order: an album's tracks, or the garden
 * meditation's chapters. One audio element plays every track in turn; this owns
 * it, along with resuming where the listener left off, the lock-screen and
 * headphone controls, and reading each track's length. Whatever draws the
 * controls (the full player, the record on an album's card) reads the state
 * here and calls the methods.
 *
 * The element's `src` is set imperatively (see `load`) rather than derived from
 * the current index. iOS Safari only lets `play()` start audio synchronously
 * inside the tap that asked for it, and a reactive `src` would not land until
 * after the next flush: too late, so the tap would play the PREVIOUS track or
 * nothing.
 */

/** One track as playback reads it. */
export type PlaybackTrack = {
	/** Stable across edits to the list, so a saved place follows its track. */
	key: string | number;
	/** As printed: 1-based, in play order. */
	number: number;
	title: string;
	url: string;
	/** Seconds, when already known; anything missing is read from the file. */
	duration?: number | null;
};

export type PlaybackOptions = {
	tracks: PlaybackTrack[];
	/** Where this tracklist's place is remembered, in this browser only. */
	storageKey: string;
	/** What is playing as a whole, for the lock screen. */
	title: string;
	artist?: string | null;
	/** What one track is called on the lock screen when there is no artist. */
	unitName?: string;
};

export const SKIP_SECONDS = 15;

/**
 * The slowest `setSpeed` plays. Browsers bound `playbackRate` differently, some
 * throwing and some muting outside their range; a quarter speed is inside all of
 * them, and already slow enough to sound like a record winding down.
 */
export const MIN_SPEED = 0.25;

export class Playback {
	readonly tracks: PlaybackTrack[];

	index = $state(0);
	currentTime = $state(0);
	duration = $state(0);
	paused = $state(true);
	loadError = $state(false);
	/**
	 * Per-track lengths for a list: those the archive already knows, the rest
	 * probed from each file's metadata.
	 */
	durations = $state<(number | null)[]>([]);

	readonly track = $derived.by(() => this.tracks[this.index]);

	/**
	 * Whether `setLevel` is heard. iOS keeps a page's audio at the device's own
	 * volume: `volume` is read-only there and always reads 1. Routing the
	 * element through Web Audio would get round that, but iOS suspends Web Audio
	 * when the screen locks (so the music would stop with it), and it would need
	 * CORS on every host a track is served from. So where it can't be set, it
	 * isn't faked.
	 */
	canSetLevel = $state(false);

	/**
	 * Whether `setSpeed` is used. Off wherever `canSetLevel` is, which is to say
	 * on iOS: there a rate changed every frame made the spin-up lag, and without
	 * a fade to go with it the bend is the music lurching rather than winding.
	 * Reading the volume back is the test because it is the one known way that
	 * WebKit on iOS and iPadOS tells itself apart (an iPad reports itself as a Mac).
	 */
	canSetSpeed = $state(false);

	#options: PlaybackOptions;
	#audio: HTMLAudioElement | null = null;
	// Restored position to apply once the restored track's metadata is in.
	#resumeAt: number | null = null;
	#lastSaved = 0;

	constructor(options: PlaybackOptions) {
		this.#options = options;
		this.tracks = options.tracks;
		this.durations = options.tracks.map((t) => t.duration ?? null);
	}

	/**
	 * Create the element, restore the saved place and register the lock-screen
	 * controls. Call from `onMount` (there is no audio on the server); the
	 * returned function stops playback and undoes all of it.
	 */
	start(): () => void {
		const audio = new Audio();
		audio.preload = 'metadata';
		this.#audio = audio;
		audio.volume = 0.5;
		this.canSetLevel = audio.volume === 0.5;
		audio.volume = 1;
		this.canSetSpeed = this.canSetLevel;
		if (this.canSetSpeed) {
			// A change of speed changes the pitch with it, as a record's does, rather
			// than being time-stretched to keep the key. Nothing else changes the speed.
			audio.preservesPitch = false;
			(audio as HTMLAudioElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = false;
		}

		const sync = () => {
			this.currentTime = audio.currentTime;
			this.duration = Number.isFinite(audio.duration) ? audio.duration : 0;
			this.paused = audio.paused;
		};
		const listeners: [string, () => void][] = [
			['loadedmetadata', () => (sync(), this.#onLoadedMetadata())],
			['durationchange', sync],
			['timeupdate', () => (sync(), this.#onTimeUpdate())],
			['seeked', sync],
			['play', sync],
			['pause', () => (sync(), this.#save())],
			['ended', () => (sync(), this.#onEnded())],
			['error', () => (this.loadError = true)]
		];
		for (const [type, fn] of listeners) audio.addEventListener(type, fn);

		const save = () => this.#save();
		let unregister: (() => void) | undefined;
		let stopProbing = () => {};
		if (this.tracks.length > 0) {
			const saved = this.#restore();
			this.load(saved?.index ?? 0, { at: saved?.time ?? 0 });
			unregister = this.#registerMediaSession();
			stopProbing = this.#probeDurations();
			window.addEventListener('pagehide', save);
		}

		return () => {
			this.#save();
			audio.pause();
			for (const [type, fn] of listeners) audio.removeEventListener(type, fn);
			// Release the connection; an idle element can keep its socket open.
			audio.removeAttribute('src');
			audio.load();
			unregister?.();
			stopProbing();
			window.removeEventListener('pagehide', save);
			this.#audio = null;
		};
	}

	/** Point the player at track `i`. `autoplay` must be called from a user
	 *  gesture (or from `ended`, once playback has already been unlocked). */
	load(i: number, { autoplay = false, at = 0 } = {}) {
		const audio = this.#audio;
		if (!audio || !this.tracks[i]) return;
		this.index = i;
		this.loadError = false;
		this.#resumeAt = at > 0 ? at : null;
		this.currentTime = at;
		audio.src = this.tracks[i].url;
		if (autoplay) this.play();
		this.#updateMediaSession();
		this.#save();
	}

	play() {
		// A rejected play() is either autoplay policy (nothing to do: the controls
		// still read "play") or a load failure, which `error` reports separately.
		this.#audio?.play().catch(() => {});
	}

	pause() {
		this.#audio?.pause();
	}

	/** Set how loud it plays, 0–1, where the browser allows (see `canSetLevel`). */
	setLevel(level: number) {
		const audio = this.#audio;
		if (!audio || !this.canSetLevel) return;
		const v = Math.min(1, Math.max(0, level));
		// Skip a no-op write: callers may set it on every animation frame.
		if (Math.abs(audio.volume - v) > 0.001) audio.volume = v;
	}

	/** Play at a fraction of normal speed, from `MIN_SPEED` up to 1; pitch moves
	 *  with it. Does nothing where `canSetSpeed` is off. */
	setSpeed(speed: number) {
		const audio = this.#audio;
		if (!audio || !this.canSetSpeed) return;
		const rate = Math.min(1, Math.max(MIN_SPEED, speed));
		if (Math.abs(audio.playbackRate - rate) < 0.002) return;
		try {
			// Loading a track resets the rate to the default, so set both: a track
			// started mid-spin-up must not burst out at full speed for a frame.
			audio.defaultPlaybackRate = rate;
			audio.playbackRate = rate;
		} catch {
			// Out of this browser's range after all: it plays on at the speed it had.
		}
	}

	toggle() {
		if (!this.#audio) return;
		if (this.#audio.paused) this.play();
		else this.#audio.pause();
	}

	seekTo(t: number) {
		const audio = this.#audio;
		if (!audio) return;
		if (!Number.isFinite(audio.duration)) {
			// Metadata not in yet (a seek right after a track change): land there
			// once it is, as a restored place does.
			this.#resumeAt = Math.max(0, t);
			return;
		}
		audio.currentTime = Math.min(Math.max(0, t), audio.duration);
		this.currentTime = audio.currentTime;
	}

	skip(delta: number) {
		if (this.#audio) this.seekTo(this.#audio.currentTime + delta);
	}

	previous() {
		const audio = this.#audio;
		if (!audio) return;
		// Standard player behavior: a few seconds in, "previous" restarts the
		// track; only right at the start does it step back a track.
		if (audio.currentTime > 3 || this.index === 0) this.seekTo(0);
		else this.load(this.index - 1, { autoplay: !audio.paused });
	}

	next() {
		const audio = this.#audio;
		if (audio && this.index < this.tracks.length - 1) {
			this.load(this.index + 1, { autoplay: !audio.paused });
		}
	}

	#onEnded() {
		if (this.index < this.tracks.length - 1) this.load(this.index + 1, { autoplay: true });
	}

	#onLoadedMetadata() {
		const audio = this.#audio!;
		// The file's own length beats a stored one: it is what a seek bar spans.
		if (Number.isFinite(audio.duration)) this.durations[this.index] = audio.duration;
		if (this.#resumeAt != null) {
			const at = this.#resumeAt;
			this.#resumeAt = null;
			this.seekTo(at);
		}
	}

	// --- Resume where the listener left off ------------------------------------

	#save() {
		try {
			localStorage.setItem(
				this.#options.storageKey,
				// Until a restored position has been applied, the element still reads 0;
				// saving that would throw the listener's place away.
				JSON.stringify({
					index: this.index,
					key: this.tracks[this.index]?.key,
					time: this.#resumeAt ?? this.#audio?.currentTime ?? 0
				})
			);
		} catch {
			// Private mode / storage blocked: resuming is a convenience, not a need.
		}
	}

	/**
	 * The saved place, if it still names a track here. Found by the track's key
	 * first, so a place saved before tracks were added, removed or reordered
	 * still lands on the same track; by bare index only when no key was saved.
	 */
	#restore(): { index: number; time: number } | null {
		try {
			const raw = localStorage.getItem(this.#options.storageKey);
			if (!raw) return null;
			const saved = JSON.parse(raw);
			if (!Number.isFinite(saved?.time)) return null;
			if (saved.key !== undefined) {
				const found = this.tracks.findIndex((t) => t.key === saved.key);
				return found >= 0 ? { index: found, time: saved.time } : null;
			}
			if (Number.isInteger(saved.index) && saved.index >= 0 && saved.index < this.tracks.length) {
				return { index: saved.index, time: saved.time };
			}
		} catch {
			// Unreadable or corrupt: start from the beginning.
		}
		return null;
	}

	#onTimeUpdate() {
		const now = Date.now();
		if (now - this.#lastSaved > 5000) {
			this.#lastSaved = now;
			this.#save();
		}
		this.#updatePositionState();
	}

	// --- Lock screen / headphone controls --------------------------------------

	#updateMediaSession() {
		if (!('mediaSession' in navigator)) return;
		const { title, artist, unitName = 'Track' } = this.#options;
		const track = this.tracks[this.index];
		navigator.mediaSession.metadata = new MediaMetadata({
			title: track.title,
			artist: artist || title,
			// With an artist, the album is the title; without, the title already
			// stands in as the artist, so say where in it this is.
			album: artist ? title : `${unitName} ${track.number} of ${this.tracks.length}`
		});
	}

	#updatePositionState() {
		const audio = this.#audio;
		if (!audio || !('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) {
			return;
		}
		if (!Number.isFinite(audio.duration)) return;
		try {
			navigator.mediaSession.setPositionState({
				duration: audio.duration,
				position: Math.min(audio.currentTime, audio.duration),
				playbackRate: audio.playbackRate
			});
		} catch {
			// Throws on transiently inconsistent values mid-seek; the next tick fixes it.
		}
	}

	#registerMediaSession() {
		if (!('mediaSession' in navigator)) return;
		const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
			['play', () => this.play()],
			['pause', () => this.pause()],
			['previoustrack', () => this.previous()],
			['nexttrack', () => this.next()],
			['seekbackward', (d) => this.skip(-(d.seekOffset ?? SKIP_SECONDS))],
			['seekforward', (d) => this.skip(d.seekOffset ?? SKIP_SECONDS)],
			['seekto', (d) => d.seekTime != null && this.seekTo(d.seekTime)]
		];
		for (const [action, handler] of handlers) {
			try {
				navigator.mediaSession.setActionHandler(action, handler);
			} catch {
				// Older browsers reject actions they do not know; skip those.
			}
		}
		return () => {
			for (const [action] of handlers) {
				try {
					navigator.mediaSession.setActionHandler(action, null);
				} catch {
					// Same as above.
				}
			}
		};
	}

	// --- Track lengths for a list ------------------------------------------------

	/** Read each unknown track's duration from its metadata (a small range
	 *  request per file, not the whole file), a few at a time so playback is not
	 *  starved. */
	#probeDurations() {
		let cancelled = false;
		const probes: HTMLAudioElement[] = [];
		const queue = this.tracks.map((_, i) => i).filter((i) => this.durations[i] == null);

		const worker = async () => {
			for (let i = queue.shift(); i != null && !cancelled; i = queue.shift()) {
				if (this.durations[i] != null) continue;
				const probe = new Audio();
				probes.push(probe);
				probe.preload = 'metadata';
				await new Promise<void>((resolve) => {
					probe.onloadedmetadata = () => {
						if (!cancelled && Number.isFinite(probe.duration)) this.durations[i] = probe.duration;
						resolve();
					};
					probe.onerror = () => resolve();
					probe.src = this.tracks[i].url;
				});
				probe.removeAttribute('src');
				probe.load();
			}
		};

		void Promise.all([worker(), worker(), worker()]);
		return () => {
			cancelled = true;
			for (const probe of probes) {
				probe.removeAttribute('src');
				probe.load();
			}
		};
	}
}
