"use client";

import Link from "next/link";
import { useActionState, useId, useState } from "react";
import { createProject, type CreateState } from "@/actions/projects";
import { Busy } from "@/components/ui/loading";
import { buttonClass, field } from "@/components/ui/styles";

type Props = { installationId: number; accountLogin: string };

const initialState: CreateState = { status: "idle" };
const label = "font-mono text-xs uppercase text-subtle";

export function CreateForm({ installationId, accountLogin }: Props) {
	const [state, formAction, pending] = useActionState(createProject, initialState);
	// Held here because React resets a form after its action, which would lose them on an error.
	const [name, setName] = useState("");
	const [description, setDescription] = useState("");
	const [visibility, setVisibility] = useState("private");
	const nameId = useId();
	const descriptionId = useId();

	if (state.status === "created") {
		return (
			<output className="flex max-w-xl flex-col gap-3">
				<p>
					<span className="font-medium">{state.fullName}</span> was created on GitHub,
					but it is not a project yet. Check that the app can access it, then add it.
				</p>
				<div className="flex flex-wrap items-center gap-3">
					<a href={state.settingsUrl} target="_blank" rel="noreferrer" className={buttonClass()}>
						Give access on GitHub
					</a>
					<Link
						href={`/dashboard/projects/new?installation=${installationId}`}
						className={buttonClass("secondary")}
					>
						Add it here
					</Link>
				</div>
			</output>
		);
	}

	return (
		<form action={formAction} className="flex max-w-xl flex-col gap-3">
			<input type="hidden" name="installationId" value={installationId} />

			<label htmlFor={nameId} className={label}>
				Name
			</label>
			<div className="flex items-center gap-2">
				<span className="shrink-0 font-mono text-sm text-muted">{accountLogin}/</span>
				<input
					id={nameId}
					name="name"
					value={name}
					onChange={(event) => setName(event.target.value)}
					required
					maxLength={100}
					pattern="[A-Za-z0-9._\-]+"
					title="Letters, digits, hyphens, underscores and dots"
					placeholder="my-app"
					autoComplete="off"
					autoCapitalize="none"
					spellCheck={false}
					className={`${field} min-w-0 flex-1 font-mono`}
				/>
			</div>

			<label htmlFor={descriptionId} className={label}>
				Description (optional)
			</label>
			<input
				id={descriptionId}
				name="description"
				value={description}
				onChange={(event) => setDescription(event.target.value)}
				maxLength={350}
				autoComplete="off"
				className={field}
			/>

			<fieldset className="flex flex-col gap-2">
				<legend className={`${label} mb-2`}>Visibility</legend>
				{[
					{ value: "private", title: "Private", note: "Only people you give access can see it." },
					{ value: "public", title: "Public", note: "Anyone on the internet can see it." },
				].map((option) => (
					<label key={option.value} className="flex cursor-pointer items-start gap-3">
						<input
							type="radio"
							name="visibility"
							value={option.value}
							checked={visibility === option.value}
							onChange={() => setVisibility(option.value)}
							className="mt-1 size-4"
						/>
						<span>
							<span className="block text-sm font-medium">{option.title}</span>
							<span className="block text-xs text-muted">{option.note}</span>
						</span>
					</label>
				))}
			</fieldset>

			<div className="flex flex-wrap items-center gap-3">
				<button type="submit" disabled={pending} className={buttonClass()}>
					{pending ? <Busy>Creating...</Busy> : "Create project"}
				</button>
				{state.status === "error" && (
					<p role="alert" className="text-sm text-red">
						{state.message}
					</p>
				)}
			</div>
		</form>
	);
}
