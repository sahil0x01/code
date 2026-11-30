"use client";

import { useEffect, useState } from "react";
import type { FileResponse } from "@/lib/file-handler";
import type { Token } from "@/lib/highlight";
import { CodeTokens } from "./code-block";

const reasons: Record<Exclude<FileResponse["state"], "ok">, string> = {
	too_large: "This file is too large to show here.",
	binary: "This is not a text file, so there is nothing to read here.",
	missing: "This file is not on the branch. It may have been moved or deleted.",
	not_file: "This is a link to something else, not a file.",
};

function Source({ path, text, wrap }: { path: string; text: string; wrap: boolean }) {
	const code = text.replace(/\r?\n$/, "");
	const [done, setDone] = useState<{ path: string; code: string; lines: Token[][] }>();

	useEffect(() => {
		let current = true;
		import("@/lib/highlight")
			.then(({ highlightFile }) => highlightFile(path, code))
			.then((lines) => {
				if (current && lines) setDone({ path, code, lines });
			})
			.catch((error) => console.warn("highlighting failed", error));
		return () => {
			current = false;
		};
	}, [path, code]);

	const lines = code.split(/\r?\n/);
	const tokens = done?.path === path && done.code === code ? done.lines : undefined;
	const gutter = { width: `${String(lines.length).length}ch` };

	return (
		// One row for each line, so a number stays beside its line however often that wraps.
		<pre className={`py-2 font-mono text-xs leading-5 [tab-size:4] ${wrap ? "" : "w-max min-w-full"}`}>
			<code>
				{lines.map((line, row) => (
					<span key={row} className="flex">
						{/* Drawn by CSS, so selecting code does not copy the numbers. */}
						<span
							aria-hidden="true"
							data-line={row + 1}
							style={gutter}
							className="sticky left-0 box-content shrink-0 select-none border-r border-border bg-surface px-2 text-right text-subtle before:content-[attr(data-line)]"
						/>
						<span
							className={`px-3 ${wrap ? "min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre"}`}
						>
							{tokens?.[row] ? <CodeTokens tokens={tokens[row]} /> : line}
							{"\n"}
						</span>
					</span>
				))}
			</code>
		</pre>
	);
}

type Props = { path: string; file: FileResponse; wrap: boolean };

export function FileView({ path, file, wrap }: Props) {
	if (file.state === "ok") {
		return file.text ? (
			<Source path={path} text={file.text} wrap={wrap} />
		) : (
			<p className="p-3 text-sm text-muted">This file is empty.</p>
		);
	}
	return (
		<p className="p-3 text-sm text-muted">
			{reasons[file.state]}{" "}
			{file.state !== "missing" && (
				<a href={file.url} target="_blank" rel="noreferrer" className="underline hover:text-foreground">
					View on GitHub ↗
				</a>
			)}
		</p>
	);
}
