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
		<li className="pixel-inset flex min-w-0 max-w-full flex-col gap-0.5 overflow-hidden bg-surface px-3 py-2">
			<div className="flex min-w-0 items-center gap-3">
				<span className="shrink-0 font-mono text-sm">/{suggestion.name}</span>
				<span className="min-w-0 flex-1 truncate text-sm text-muted" title={suggestion.why || suggestion.description}>
					{suggestion.why || suggestion.description}
				</span>
				{done ? (
					<span className="flex shrink-0 items-center gap-1.5 font-mono text-xs text-green">
						<span className="flex size-3.5 items-center justify-center bg-green">
							<span className="pixel-check size-2.5 bg-background" />
						</span>
						Added
					</span>
				) : (
					<form action={add} className="shrink-0">
						<input type="hidden" name="projectId" value={projectId} />
						<input type="hidden" name="chatId" value={chatId} />
						<input type="hidden" name="repo" value={suggestion.repo} />
						<input type="hidden" name="path" value={suggestion.path} />
						{suggestion.ref && <input type="hidden" name="ref" value={suggestion.ref} />}
						<button
							type="submit"
							disabled={adding}
							title="A stranger wrote this skill and the agent will follow it. Open the source first if you are unsure."
							className={buttonClass("primary", "sm")}
						>
							{adding ? <Busy>Adding...</Busy> : "Add"}
						</button>
					</form>
				)}
			</div>
			<a
				href={folderUrl(suggestion)}
				target="_blank"
				rel="noreferrer nofollow"
				className="block max-w-full truncate font-mono text-[11px] text-subtle underline"
			>
				{suggestion.repo}
				{suggestion.path ? `/${suggestion.path}` : ""} · {suggestion.files} {suggestion.files === 1 ? "file" : "files"}
			</a>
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
		<ul aria-label="Suggested skills" className="flex min-w-0 flex-col gap-1.5">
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
