<!--
	The now-playing mark in a tracklist: four bars bouncing as if to the sound.
	Render it only while audio is actually playing.

	Bars animate `transform` rather than `height` so the bounce stays on the
	compositor and costs no layout per frame. Each bar gets its own period and
	phase; with a shared rhythm they would visibly march in lockstep and read as
	a loading spinner rather than sound.
-->
<span aria-hidden="true" class="eq">
	<span></span><span></span><span></span><span></span>
</span>

<style>
	.eq {
		display: inline-flex;
		align-items: flex-end;
		gap: 2px;
		height: 12px;
		vertical-align: middle;
	}
	.eq span {
		width: 2px;
		height: 100%;
		border-radius: 1px;
		/* Tailwind's gray-800, spelled out: theme variables are only emitted when a
		   utility uses them, and this scoped block is invisible to that scan. */
		background: oklch(27.8% 0.033 256.848);
		transform-origin: bottom;
		animation: eq-bounce 900ms var(--ease-in-out-sine) infinite alternate;
	}
	.eq span:nth-child(1) {
		animation-duration: 820ms;
		animation-delay: -400ms;
	}
	.eq span:nth-child(2) {
		animation-duration: 1040ms;
		animation-delay: -150ms;
	}
	.eq span:nth-child(3) {
		animation-duration: 700ms;
		animation-delay: -560ms;
	}
	.eq span:nth-child(4) {
		animation-duration: 960ms;
		animation-delay: -820ms;
	}
	@keyframes eq-bounce {
		from {
			transform: scaleY(0.2);
		}
		to {
			transform: scaleY(1);
		}
	}
	/* Reduced motion: hold a still, uneven skyline so the row still reads as
	   "playing" without anything moving. */
	@media (prefers-reduced-motion: reduce) {
		.eq span {
			animation: none;
		}
		.eq span:nth-child(1) {
			transform: scaleY(0.5);
		}
		.eq span:nth-child(2) {
			transform: scaleY(0.9);
		}
		.eq span:nth-child(3) {
			transform: scaleY(0.35);
		}
		.eq span:nth-child(4) {
			transform: scaleY(0.7);
		}
	}
</style>
