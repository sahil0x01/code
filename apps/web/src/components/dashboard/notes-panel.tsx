"use client";

import Link from "next/link";
import { useState } from "react";
import { ContextSection } from "@/app/dashboard/projects/[id]/context-section";
import { buttonClass } from "@/components/ui/styles";
import { Markdown } from "./markdown";

type Props = {
	/** This chat's plan, which the agent writes and keeps current. */
	plan: string;
	planUpdatedAt: string | null;
	projectId: string;
	content: string;
	version: number;
	updatedBy: "user" | "agent";
	updatedAt: string | null;
	maxChars: number;
};

/** The chat's plan, then the project's shared notes, beside the chat. */
export function NotesPanel(props: Props) {
	const [editing, setEditing] = useState(false);
	const empty = props.content.trim() === "";

	return (
		<div className="flex flex-col gap-4 px-4 py-4">
			<section className="flex flex-col gap-2">
				<p className="font-mono text-xs text-subtle">
					This chat&apos;s plan · the agent writes it and reads it again on every run of this chat
					{props.planUpdatedAt ? ` · updated ${props.planUpdatedAt}` : ""}
				</p>
				{props.plan.trim() === "" ? (
					<p className="text-sm text-muted">
						No plan yet. For work with several steps the agent writes one first: what you asked for, the
						approach and the steps, and ticks them off as it goes.
					</p>
				) : (
					<div className="pixel-inset bg-surface p-3">
						<Markdown text={props.plan} />
					</div>
				)}
			</section>
			<div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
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
