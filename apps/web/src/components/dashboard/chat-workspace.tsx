"use client";

import { Files } from "pixelarticons/react/Files.js";
import { GitPullRequest } from "pixelarticons/react/GitPullRequest.js";
import { ClipboardNote } from "pixelarticons/react/ClipboardNote.js";
import { Message } from "pixelarticons/react/Message.js";
import { Monitor } from "pixelarticons/react/Monitor.js";
import { Activity, type ReactNode, useState } from "react";
import { iconSize } from "@/components/ui/icon-button";
import { Tooltip } from "@/components/ui/tooltip";

const tabs = [
	{ id: "chat", label: "Chat", icon: Message },
	{ id: "browser", label: "Browser", icon: Monitor },
	{ id: "changes", label: "Changes", icon: GitPullRequest },
	{ id: "files", label: "Files", icon: Files },
	{ id: "notes", label: "Plan and project notes", icon: ClipboardNote },
] as const;

type Tab = (typeof tabs)[number]["id"];

type Props = {
	thread: ReactNode;
	composer: ReactNode;
	browser: ReactNode;
	changes: ReactNode;
	files: ReactNode;
	notes: ReactNode;
};

function Tabs({
	shown,
	active,
	onSelect,
	className,
}: {
	shown: readonly (typeof tabs)[number][];
	active: Tab;
	onSelect: (tab: Tab) => void;
	className: string;
}) {
	return (
		<div className={`shrink-0 gap-2 border-b border-border ${className}`}>
			{shown.map((tab) => (
				<Tooltip key={tab.id} hint={tab.label} align="start" below>
					<button
						type="button"
						aria-label={tab.label}
						aria-pressed={active === tab.id}
						onClick={() => onSelect(tab.id)}
						className="flex w-9 cursor-pointer justify-center border-b-2 border-transparent py-2.5 text-muted hover:text-foreground aria-pressed:border-ink aria-pressed:text-foreground"
					>
						<tab.icon aria-hidden="true" shapeRendering="crispEdges" className={iconSize} />
					</button>
				</Tooltip>
			))}
		</div>
	);
}

// Side by side on wide screens, one at a time with tabs on narrow ones. Each side
// scrolls on its own and the composer stays at the bottom.
export function ChatWorkspace({ thread, composer, browser, changes, files, notes }: Props) {
	const [active, setActive] = useState<Tab>("chat");
	// Files are only loaded once someone asks for them.
	const [openedFiles, setOpenedFiles] = useState(false);
	const select = (tab: Tab) => {
		setActive(tab);
		if (tab === "files") setOpenedFiles(true);
	};
	// On wide screens the chat is always there, and the right side shows one of the other panels.
	const side =
		active === "browser"
			? "browser"
			: active === "files"
				? "files"
				: active === "notes"
					? "notes"
					: "changes";

	return (
		<div className="flex min-h-0 flex-1 flex-col xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-rows-1">
			<Tabs shown={tabs} active={active} onSelect={select} className="flex md:px-5 xl:hidden" />
			<div
				className={`${active === "chat" ? "flex" : "hidden"} min-h-0 min-w-0 flex-1 flex-col xl:flex`}
			>
				{thread}
				<div className="sticky bottom-0 shrink-0 bg-background pt-1 pb-3 md:static">
					<div className="mx-auto w-full max-w-3xl px-1 md:px-5">{composer}</div>
				</div>
			</div>
			<div
				className={`${active === "chat" ? "hidden" : "flex"} min-h-0 min-w-0 flex-1 flex-col xl:flex xl:border-l xl:border-border`}
			>
				<Tabs shown={tabs.slice(1)} active={side} onSelect={select} className="hidden px-4 xl:flex" />
				{side === "browser" && (
					<div className="flex min-h-0 flex-1 flex-col">{browser}</div>
				)}
				<div className={`${side === "changes" ? "flex" : "hidden"} min-h-0 flex-1 flex-col`}>
					{changes}
				</div>
				<div className={`${side === "notes" ? "block" : "hidden"} min-h-0 flex-1 overflow-y-auto overscroll-contain`}>
					{notes}
				</div>
				{openedFiles && (
					// Keeps the open folders and file while hidden, and stops loading until shown again.
					<Activity mode={active === "files" ? "visible" : "hidden"}>
						<div className="flex min-h-0 flex-1 flex-col">{files}</div>
					</Activity>
				)}
			</div>
		</div>
	);
}
