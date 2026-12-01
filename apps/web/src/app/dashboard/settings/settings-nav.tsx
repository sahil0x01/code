"use client";

import { useEffect, useState } from "react";

export const SETTINGS_SECTIONS = [
	{ id: "profile", label: "Profile" },
	{ id: "notifications", label: "Notifications" },
	{ id: "models", label: "AI models" },
	{ id: "keys", label: "Your keys" },
	{ id: "data", label: "Your data" },
	{ id: "delete", label: "Delete account" },
] as const;

/** The page's topics, with the one being read marked. Only on wide screens. */
export function SettingsNav() {
	const [current, setCurrent] = useState<string>(SETTINGS_SECTIONS[0].id);

	useEffect(() => {
		const sections = SETTINGS_SECTIONS.map(({ id }) => document.getElementById(id)).filter(
			(section): section is HTMLElement => section !== null,
		);
		// The topic whose top has most recently passed the upper third of the screen.
		const observer = new IntersectionObserver(
			(entries) => {
				const visible = entries.filter((entry) => entry.isIntersecting);
				const top = visible.sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
				if (top) setCurrent(top.target.id);
			},
			{ rootMargin: "0px 0px -66% 0px" },
		);
		for (const section of sections) observer.observe(section);
		return () => observer.disconnect();
	}, []);

	return (
		<nav aria-label="Settings" className="sticky top-6 hidden w-44 shrink-0 self-start lg:block">
			<ul className="flex flex-col gap-0.5">
				{SETTINGS_SECTIONS.map((section) => {
					const active = section.id === current;
					return (
						<li key={section.id}>
							<a
								href={`#${section.id}`}
								aria-current={active ? "location" : undefined}
								className={`flex items-center gap-2 px-2 py-1.5 text-sm ${active ? "text-foreground" : "text-muted hover:text-foreground"} ${section.id === "delete" ? "hover:text-red" : ""}`}
							>
								<span aria-hidden="true" className={`size-1.5 shrink-0 ${active ? "bg-accent" : "bg-transparent"}`} />
								{section.label}
							</a>
						</li>
					);
				})}
			</ul>
		</nav>
	);
}
