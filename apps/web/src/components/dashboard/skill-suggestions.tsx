"use client";

import type { SkillSuggestion } from "@prefill/agent/skill-format";
import { useActionState } from "react";
import { addSuggestedSkill, type SkillState } from "@/actions/project-skills";
import { Busy } from "@/components/ui/loading";
import { buttonClass } from "@/components/ui/styles";

const idle: SkillState = { status: "idle" };

function folderUrl({ repo, path, ref }: SkillSuggestion) {
	return `https://github.com/${repo}/tree/${ref ?? "HEAD"}${path ? `/${path}` : ""}`;
}

function SuggestionCard({
	projectId,
	chatId,
	suggestion,
	added,
}: {
	projectId: string;
	chatId: string;
	suggestion: SkillSuggestion;
	added: boolean;
}) {
	const [state, add, adding] = useActionState(addSuggestedSkill, idle);
	const done = added || state.status === "success";

	return (
		<li className="pixel-inset flex flex-col gap-2 bg-surface p-3">
			<div className="flex items-start justify-between gap-3">
				<div className="flex min-w-0 flex-col gap-1">
					<span className="font-mono text-xs uppercase text-subtle">Suggested skill</span>
					<span className="font-mono text-sm">/{suggestion.name}</span>
				</div>
				{done ? (
					<span className="shrink-0 text-sm text-green">Added</span>
				) : (
					<form action={add} className="shrink-0">
						<input type="hidden" name="projectId" value={projectId} />
						<input type="hidden" name="chatId" value={chatId} />
						<input type="hidden" name="repo" value={suggestion.repo} />
						<input type="hidden" name="path" value={suggestion.path} />
						{suggestion.ref && <input type="hidden" name="ref" value={suggestion.ref} />}
						<button type="submit" disabled={adding} className={buttonClass("primary", "sm")}>
							{adding ? <Busy>Adding...</Busy> : "Add to project"}
						</button>
					</form>
				)}
			</div>
			{suggestion.why && <p className="text-sm">{suggestion.why}</p>}
			{suggestion.description && <p className="line-clamp-3 text-sm text-muted">{suggestion.description}</p>}
			<a
				href={folderUrl(suggestion)}
				target="_blank"
				rel="noreferrer nofollow"
				className="w-fit truncate font-mono text-xs text-subtle underline"
			>
				{suggestion.repo}
				{suggestion.path ? `/${suggestion.path}` : ""} · {suggestion.files}{" "}
				{suggestion.files === 1 ? "file" : "files"}
			</a>
			{done ? (
				<p className="text-sm text-muted">
					Every run on this project can use it. Send a message to carry on, or start one with /{suggestion.name}.
				</p>
			) : (
				<p className="text-xs text-subtle">
					A stranger wrote this skill and the agent will follow it. Read it first if you are unsure.
				</p>
			)}
			{state.status === "error" && (
				<p role="alert" className="text-sm text-red">
					{state.message}
				</p>
			)}
		</li>
	);
}

/** The skills the agent offered in one run, each with a button to add it to the project. */
export function SkillSuggestions({
	projectId,
	chatId,
	suggestions,
	added,
}: {
	projectId: string;
	chatId: string;
	suggestions: SkillSuggestion[];
	/** Names of the skills the project already has. */
	added: string[];
}) {
	if (suggestions.length === 0) return null;
	return (
		<ul aria-label="Suggested skills" className="flex flex-col gap-2">
			{suggestions.map((suggestion) => (
				<SuggestionCard
					key={`${suggestion.repo}/${suggestion.path}`}
					projectId={projectId}
					chatId={chatId}
					suggestion={suggestion}
					added={added.includes(suggestion.name)}
				/>
			))}
		</ul>
	);
}
