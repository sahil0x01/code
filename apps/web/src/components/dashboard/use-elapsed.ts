"use client";

import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

// One clock for every counter on the page, running only while something listens.
function subscribe(listener: () => void) {
	snapshot = Date.now();
	listeners.add(listener);
	timer ??= setInterval(() => {
		snapshot = Date.now();
		for (const notify of listeners) notify();
	}, 1000);
	return () => {
		listeners.delete(listener);
		if (listeners.size === 0 && timer) {
			clearInterval(timer);
			timer = undefined;
		}
	};
}

// Read once per tick, so every counter shows the same second and the snapshot is stable between ticks.
let snapshot = Date.now();
const now = () => snapshot;

/** Time since `since`, counted up every second while `running`. Null until the page has loaded. */
export function useElapsed(since: Date | string | null | undefined, running: boolean) {
	// The server has no clock to agree with, so it renders nothing and the browser fills it in.
	const current = useSyncExternalStore(
		running ? subscribe : () => () => {},
		now,
		() => null,
	);
	if (!since || current === null) return null;
	const seconds = Math.max(0, Math.round((current - new Date(since).getTime()) / 1000));
	if (seconds < 60) return `${seconds}s`;
	const minutes = Math.floor(seconds / 60);
	return minutes < 60 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
