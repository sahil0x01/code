"use client";

import type { ProjectSkill } from "@prefill/db";
import { useActionState, useId, useState } from "react";
import { addSkill, removeSkill, type SkillState, updateSkill } from "@/actions/project-skills";
import { Busy } from "@/components/ui/loading";
import { buttonClass, field } from "@/components/ui/styles";
import { SubmitButton } from "@/components/ui/submit-button";

const idle: SkillState = { status: "idle" };

/** The skill's folder on GitHub, at the commit that was saved unless a branch was asked for. */
function sourceUrl(skill: ProjectSkill) {
	const ref = skill.ref ?? skill.commitSha;
	return skill.path === ""
		? `https://github.com/${skill.repo}/tree/${ref}`
		: `https://github.com/${skill.repo}/tree/${ref}/${skill.path}`;
}

function Result({ state }: { state: SkillState }) {
	if (state.status === "success") return <output className="text-sm text-green">{state.message}</output>;
	if (state.status === "error") {
		return (
			<p role="alert" className="text-sm text-red">
				{state.message}
			</p>
		);
	}
	return null;
}

function SkillRow({ projectId, skill }: { projectId: string; skill: ProjectSkill }) {
	const [state, update, updating] = useActionState(updateSkill, idle);
	return (
		<li className="pixel-inset flex flex-col gap-2 bg-surface p-3">
			<div className="flex items-start justify-between gap-3">
				<div className="flex min-w-0 flex-col gap-1">
					<span className="font-mono text-sm">/{skill.name}</span>
					<p className="text-sm text-muted">{skill.description}</p>
					<a
						href={sourceUrl(skill)}
						target="_blank"
						rel="noreferrer"
						className="w-fit truncate font-mono text-xs text-subtle underline"
					>
						{skill.repo}
						{skill.path ? `/${skill.path}` : ""} @ {skill.commitSha.slice(0, 7)}
					</a>
				</div>
				<div className="flex shrink-0 items-center gap-3">
					<form action={update}>
						<input type="hidden" name="projectId" value={projectId} />
						<input type="hidden" name="skillId" value={skill.id} />
						<button type="submit" disabled={updating} className="text-sm underline">
							{updating ? <Busy>Updating...</Busy> : "Update"}
						</button>
					</form>
					<form action={removeSkill}>
						<input type="hidden" name="projectId" value={projectId} />
						<input type="hidden" name="skillId" value={skill.id} />
						<SubmitButton className="text-sm underline" pending="Removing...">
							Remove
						</SubmitButton>
					</form>
				</div>
			</div>
			<Result state={state} />
		</li>
	);
}

export function SkillsSection({ projectId, skills }: { projectId: string; skills: ProjectSkill[] }) {
	// Kept after a failed try, so a typo is fixed rather than typed again.
	const [source, setSource] = useState("");
	const [state, add, adding] = useActionState(async (previous: SkillState, form: FormData) => {
		const result = await addSkill(previous, form);
		if (result.status === "success") setSource("");
		return result;
	}, idle);
	const sourceId = useId();

	return (
		<div className="flex max-w-xl flex-col gap-3">
			{skills.length > 0 ? (
				<ul className="flex flex-col gap-2">
					{skills.map((skill) => (
						<SkillRow key={skill.id} projectId={projectId} skill={skill} />
					))}
				</ul>
			) : (
				<p className="text-sm text-subtle">No skills added yet.</p>
			)}

			<form action={add} className="flex flex-col gap-3">
				<input type="hidden" name="projectId" value={projectId} />
				<label htmlFor={sourceId} className="font-mono text-xs uppercase text-subtle">
					Skill
				</label>
				<input
					id={sourceId}
					name="source"
					value={source}
					onChange={(event) => setSource(event.target.value)}
					required
					maxLength={500}
					placeholder="https://skills.sh/owner/repo/skill"
					autoComplete="off"
					spellCheck={false}
					className={`${field} font-mono`}
				/>
				<div className="flex items-center gap-3">
					<button type="submit" disabled={adding} className={buttonClass()}>
						{adding ? <Busy>Adding...</Busy> : "Add skill"}
					</button>
					<Result state={state} />
				</div>
			</form>
		</div>
	);
}
