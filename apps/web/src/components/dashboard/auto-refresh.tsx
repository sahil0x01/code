"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

// Re-renders the page's server components every few seconds while a run is going. Client state
// (what you are typing, scroll position) is kept. The next refresh waits for the previous one to
// finish: a new refresh cancels one still loading, so on a slow database a fixed timer never lands.
export function AutoRefresh({ active, intervalMs = 2000 }: { active: boolean; intervalMs?: number }) {
	const router = useRouter();
	const [refreshing, startTransition] = useTransition();
	const [tick, setTick] = useState(0);

	useEffect(() => {
		if (!active || refreshing) return;
		const timer = setTimeout(() => {
			if (document.visibilityState === "visible") startTransition(() => router.refresh());
			// Hidden: try again later without loading anything.
			else setTick((n) => n + 1);
		}, intervalMs);
		return () => clearTimeout(timer);
	}, [active, refreshing, tick, intervalMs, router]);

	return null;
}
