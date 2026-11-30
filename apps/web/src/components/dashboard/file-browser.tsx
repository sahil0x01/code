"use client";

import { PixelLoader } from "@/components/ui/loading";
import { ArrowLeft } from "pixelarticons/react/ArrowLeft.js";
import { Reload } from "pixelarticons/react/Reload.js";
import { TextWrap } from "pixelarticons/react/TextWrap.js";
import { useCallback, useEffect, useMemo, useState } from "react";
import { IconButton } from "@/components/ui/icon-button";
import { createFileCache } from "@/lib/file-cache";
import type { FileListResponse } from "@/lib/file-handler";
import { buildTree, filesToPrefetch } from "@/lib/file-tree";
import { FileTree } from "./file-tree";
import { FileView } from "./file-view";
import { LinesSkeleton } from "./page-skeleton";
import { useFile } from "./use-file";
import { useJson } from "./use-json";

const WRAP_KEY = "file-wrap";

type Props = {
	projectId: string;
	/** The branch to read. Null reads the default branch. */
	branch: string | null;
	/** Set in a chat, to say when its own branch is not the one shown. */
	chat?: boolean;
	/** Changes whenever the agent may have pushed new work. */
	refreshKey?: string;
};

// The tree stays beside the open file, except in a panel as narrow as a phone, where the two
// take turns. This follows the panel's own width, not the screen's.
export function FileBrowser({ projectId, branch, chat = false, refreshKey = "" }: Props) {
	const [reload, setReload] = useState(0);
	const [open, setOpen] = useState<ReadonlySet<string>>(new Set<string>());
	const [selected, setSelected] = useState<string | null>(null);
	// Remembered in this browser. No file is open while the server renders, so reading it is safe.
	const [wrap, setWrap] = useState(
		() => typeof window === "undefined" || window.localStorage.getItem(WRAP_KEY) !== "off",
	);
	const toggleWrap = () => {
		window.localStorage.setItem(WRAP_KEY, wrap ? "off" : "on");
		setWrap(!wrap);
	};
	const version = `${refreshKey}|${reload}`;
	const base = `/api/projects/${projectId}`;

	const list = useJson<FileListResponse>(
		`${base}/files${branch ? `?${new URLSearchParams({ branch })}` : ""}`,
		version,
	);
	const shown = list?.data;
	const tree = useMemo(() => buildTree(shown?.files ?? []), [shown?.files]);
	const [cache] = useState(() => createFileCache());

	const request = useCallback(
		(path: string) => {
			if (!shown) return null;
			const name = `${shown.branch}\n${path}`;
			// A path the list does not know is asked for again each time.
			const id = Object.hasOwn(shown.blobs, path) ? shown.blobs[path]?.[0] : version;
			return {
				name,
				key: `${name}\n${id}`,
				url: `${base}/file?${new URLSearchParams({ branch: shown.branch, path })}`,
			};
		},
		[shown, base, version],
	);
	const file = useFile(cache, selected === null ? null : request(selected), version);

	// Fetches what is on screen ahead of time, so opening it takes no waiting.
	useEffect(() => {
		if (!shown) return;
		const sizeOf = (path: string) => (Object.hasOwn(shown.blobs, path) ? shown.blobs[path]?.[1] : undefined);
		cache.prefetch(filesToPrefetch(tree, open, sizeOf).flatMap((path) => request(path) ?? []));
		return () => cache.prefetch([]);
	}, [cache, shown, tree, open, request]);

	// The highlighter is loaded early too, so the first file is not kept waiting for it.
	useEffect(() => {
		import("@/lib/highlight").catch(() => {});
	}, []);

	// A file the pointer is resting on is likely to be opened next.
	const warm = (path: string) => {
		const wanted = request(path);
		if (wanted) cache.open(wanted).catch(() => {});
	};

	const toggle = (path: string) => {
		const next = new Set(open);
		if (!next.delete(path)) next.add(path);
		setOpen(next);
	};

	return (
		<section aria-label="Files" className="@container flex min-h-0 flex-1 flex-col">
			<div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 px-1 py-2 md:px-3">
				<h2 className="font-semibold">Files</h2>
				{shown && <span className="min-w-0 break-all font-mono text-xs text-subtle">{shown.branch}</span>}
				<span className="ml-auto flex">
					<IconButton
						icon={Reload}
						label="Refresh files"
						align="end"
						below
						busy={list?.pending ?? true}
						onClick={() => setReload(reload + 1)}
					/>
				</span>
				{chat && shown && shown.branch !== branch && (
					<p className="w-full text-sm text-muted">
						This is the default branch. The chat has no branch of its own on GitHub, either because
						the agent has not saved work yet or because the branch was deleted.
					</p>
				)}
				{shown?.partial && (
					<p className="w-full text-sm text-muted">
						This repository is very large, so some files are missing from the list.
					</p>
				)}
				{list?.error && (
					<p role="alert" className="w-full text-sm text-red">
						{list.error}
					</p>
				)}
			</div>

			{!list && (
				<div className="flex flex-col gap-4 border-t border-border px-1 py-3 md:px-3">
					<PixelLoader label="Loading files" />
					<LinesSkeleton />
				</div>
			)}
			{shown && shown.files.length === 0 && (
				<p className="px-1 text-sm text-muted md:px-3">This repository has no files yet.</p>
			)}

			{shown && shown.files.length > 0 && (
				<div className="flex min-h-0 flex-1 flex-col border-t border-border @md:flex-row max-md:@md:h-[75dvh] max-md:@md:flex-none">
					<nav
						aria-label="File tree"
						className={`${selected === null ? "" : "hidden @md:block"} relative min-h-0 flex-1 overflow-y-auto py-1 @md:w-44 @md:flex-none @md:border-r @md:border-border @2xl:w-60`}
					>
						<FileTree
							nodes={tree}
							open={open}
							selected={selected}
							onToggle={toggle}
							onSelect={setSelected}
							onWarm={warm}
						/>
					</nav>

					<div
						className={`${selected === null ? "hidden @md:flex" : "flex"} min-h-0 min-w-0 flex-1 flex-col`}
					>
						{selected === null ? (
							<p className="p-3 text-sm text-muted">Choose a file to read it.</p>
						) : (
							<>
								<div className="flex shrink-0 items-center gap-3 border-b border-border bg-surface px-3 py-1 font-mono text-xs">
									<span className="flex @md:hidden">
										<IconButton
											icon={ArrowLeft}
											label="Back to the files"
											align="start"
											below
											onClick={() => setSelected(null)}
										/>
									</span>
									<h3 className="min-w-0 flex-1 break-all">{selected}</h3>
									<IconButton
										icon={TextWrap}
										label="Wrap lines"
										align="end"
										below
										aria-pressed={wrap}
										onClick={toggleWrap}
									/>
								</div>
								{file.error && (
									<p role="alert" className="shrink-0 p-3 text-sm text-red">
										{file.error}
									</p>
								)}
								{!file.data && !file.error && (
									<div className="flex flex-col gap-4 p-3">
										<PixelLoader label="Loading file" />
										<LinesSkeleton count={10} />
									</div>
								)}
								{file.data && (
									// Keyed so a newly opened file starts scrolled to its top.
									<div key={selected} className="relative min-h-0 flex-1 overflow-auto">
										<FileView path={selected} file={file.data} wrap={wrap} />
									</div>
								)}
							</>
						)}
					</div>
				</div>
			)}
		</section>
	);
}
