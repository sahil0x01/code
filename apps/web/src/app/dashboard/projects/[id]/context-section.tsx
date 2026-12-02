"use client";

import { useActionState, useId, useState } from "react";
import { type ContextState, saveContext } from "@/actions/project-context";
import { Busy } from "@/components/ui/loading";
import { buttonClass, field } from "@/components/ui/styles";

type Props = {
	projectId: string;
	content: string;
	version: number;
	updatedBy: "user" | "agent";
	/** Already formatted on the server, so the page and the browser agree. */
	updatedAt: string | null;
	maxChars: number;
};

const idle: ContextState = { status: "idle" };

const STARTER = `## Overview

What the project is for and how it is laid out.

## Conventions

How to build, test and write code here. Decisions that were made.

## Current status

What works, what changed lately, where the work stands.

## Done

A short log of finished work, newest first.

## Plan

What comes next, in order.

## Open questions

Risks and things still to decide.
`;

export function ContextSection({ projectId, content, version, updatedBy, updatedAt, maxChars }: Props) {
	const [text, setText] = useState(content);
	const [base, setBase] = useState(version);
	const [state, save, saving] = useActionState(async (previous: ContextState, form: FormData) => {
		const result = await saveContext(previous, form);
		if (result.status === "success") setBase(result.version);
		return result;
	}, idle);
	const id = useId();

	return (
		<form action={save} className="flex max-w-2xl flex-col gap-3">
			<input type="hidden" name="projectId" value={projectId} />
			<input type="hidden" name="version" value={base} />
			<label htmlFor={id} className="sr-only">
				Project notes
			</label>
			<textarea
				id={id}
				name="content"
				value={text}
				onChange={(event) => setText(event.target.value)}
				rows={14}
				maxLength={maxChars}
				placeholder="Nothing yet. The agent starts these notes as it works, or you can."
				className={`${field} min-h-48 resize-y font-mono text-sm`}
			/>
			<div className="flex flex-wrap items-center gap-3">
				<button type="submit" disabled={saving} className={buttonClass()}>
					{saving ? <Busy>Saving...</Busy> : "Save notes"}
				</button>
				{text.trim() === "" && (
					<button type="button" onClick={() => setText(STARTER)} className="text-sm underline">
						Start from a template
					</button>
				)}
				<span className="font-mono text-xs text-subtle">
					{text.length.toLocaleString("en")} / {maxChars.toLocaleString("en")}
					{updatedAt ? ` · last saved by ${updatedBy === "agent" ? "an agent" : "you"}, ${updatedAt}` : ""}
				</span>
			</div>
			{state.status === "success" && <output className="text-sm text-green">Saved.</output>}
			{state.status === "error" && (
				<p role="alert" className="text-sm text-red">
					{state.message}
				</p>
			)}
			{state.status === "changed" && (
				<div role="alert" className="pixel-flat flex flex-col gap-2 bg-surface-2 p-3 text-sm">
					<p>
						These notes were saved {state.by === "agent" ? "by an agent" : "elsewhere"} while you were
						editing, so yours was not saved.
					</p>
					<div className="flex gap-3">
						<button
							type="button"
							className="underline"
							onClick={() => {
								setText(state.content);
								setBase(state.version);
							}}
						>
							Load the newer notes
						</button>
						<button type="button" className="underline" onClick={() => setBase(state.version)}>
							Keep mine and save again
						</button>
					</div>
				</div>
			)}
		</form>
	);
}
