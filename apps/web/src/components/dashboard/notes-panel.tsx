"use client";

import Link from "next/link";
import { useState } from "react";
import { ContextSection } from "@/app/dashboard/projects/[id]/context-section";
import { buttonClass } from "@/components/ui/styles";
import { Markdown } from "./markdown";

type Props = {
	projectId: string;
	content: string;
	version: number;
	updatedBy: "user" | "agent";
	updatedAt: string | null;
	maxChars: number;
};

/** The project's shared notes beside the chat: what it is, what is done, what is planned. */
export function NotesPanel(props: Props) {
	const [editing, setEditing] = useState(false);
	const empty = props.content.trim() === "";

	return (
		<div className="flex flex-col gap-4 px-4 py-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<p className="font-mono text-xs text-subtle">
					Project notes · every chat on this project starts from them
					{props.updatedAt ? ` · saved by ${props.updatedBy === "agent" ? "an agent" : "you"}, ${props.updatedAt}` : ""}
				</p>
				<div className="flex gap-2">
					<Link href={`/dashboard/projects/${props.projectId}`} className={buttonClass("secondary", "sm")}>
						Project page
					</Link>
					<button type="button" onClick={() => setEditing(!editing)} className={buttonClass("secondary", "sm")}>
						{editing ? "Done" : "Edit"}
					</button>
				</div>
			</div>
			{editing ? (
				// Keyed by version so notes an agent saved meanwhile replace a form nobody changed.
				<ContextSection key={props.version} {...props} />
			) : empty ? (
				<p className="text-sm text-muted">
					Nothing yet. The agent writes these as it works: what the project is, what is done, what comes
					next. You can start them yourself with Edit.
				</p>
			) : (
				<Markdown text={props.content} />
			)}
		</div>
	);
}
