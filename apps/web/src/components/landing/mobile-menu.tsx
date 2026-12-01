"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { site } from "@/lib/site";
import { navLinks } from "./nav-links";

/** The page links, behind a button, on screens too narrow to show them in the header. */
export function MobileMenu() {
	const [open, setOpen] = useState(false);
	const panelId = useId();
	const root = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (!open) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") setOpen(false);
		};
		const onPointer = (event: PointerEvent) => {
			if (!root.current?.contains(event.target as Node)) setOpen(false);
		};
		document.addEventListener("keydown", onKey);
		document.addEventListener("pointerdown", onPointer);
		return () => {
			document.removeEventListener("keydown", onKey);
			document.removeEventListener("pointerdown", onPointer);
		};
	}, [open]);

	const close = () => setOpen(false);

	return (
		<div ref={root} className="lg:hidden">
			<button
				type="button"
				aria-expanded={open}
				aria-controls={panelId}
				aria-label={open ? "Close menu" : "Open menu"}
				onClick={() => setOpen((value) => !value)}
				className="pixel pressable inline-flex size-7 items-center justify-center bg-surface"
			>
				<svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" fill="currentColor" shapeRendering="crispEdges">
					{open ? (
						<path d="M3 3h2v2H3zM5 5h2v2H5zM7 7h2v2H7zM9 9h2v2H9zM11 11h2v2h-2zM11 3h2v2h-2zM9 5h2v2H9zM5 9h2v2H5zM3 11h2v2H3z" />
					) : (
						<path d="M2 3h12v2H2zM2 7h12v2H2zM2 11h12v2H2z" />
					)}
				</svg>
			</button>

			<nav
				id={panelId}
				aria-label="Page"
				hidden={!open}
				className="absolute inset-x-0 top-full z-50 border-b-2 border-ink bg-background px-4 py-3 sm:px-6 md:px-10"
			>
				<ul className="flex flex-col">
					{navLinks.map((link) => (
						<li key={link.href}>
							<Link
								href={link.href}
								onClick={close}
								className="block border-b border-border py-3 text-base hover:text-foreground"
							>
								{link.label}
							</Link>
						</li>
					))}
					<li className="sm:hidden">
						<a href={site.repoUrl} onClick={close} className="block py-3 text-base hover:text-foreground">
							Source code on GitHub
						</a>
					</li>
				</ul>
			</nav>
		</div>
	);
}
