"use client";

import type { ModelSource } from "@prefill/db";
import { useActionState, useRef } from "react";
import { chooseModelSource, type SourceState } from "@/actions/settings";
import { Busy } from "@/components/ui/loading";
import { SettingsTopic } from "./section";

const OPTIONS: { value: ModelSource; title: string; detail: string }[] = [
	{
		value: "credits",
		title: "Prefill credits",
		detail: "Our models: DeepSeek, served by Venice. Runs spend credits for the model and the machine.",
	},
	{
		value: "own",
		title: "My own keys",
		detail: "Any model on the keys you save below, billed by your provider. Runs spend credits for the machine only.",
	},
];

const idle: SourceState = { status: "idle" };

/** Two cards; picking one saves at once. */
export function ModelSourceSection({ source, hasOwnModels }: { source: ModelSource; hasOwnModels: boolean }) {
	const [state, formAction, pending] = useActionState(chooseModelSource, idle);
	const form = useRef<HTMLFormElement>(null);

	return (
		<SettingsTopic
			id="models"
			title="AI models"
			description="Where runs get their model. The chat only offers models from the one you pick."
		>
			<form ref={form} action={formAction} className="flex flex-col gap-3">
				<fieldset className="grid gap-3 sm:grid-cols-2">
					<legend className="sr-only">Where runs get their model</legend>
					{OPTIONS.map((option) => {
						const unavailable = option.value === "own" && !hasOwnModels;
						return (
							<label
								key={option.value}
								className={`group/source pixel-inset relative flex flex-col gap-1.5 bg-surface p-4 has-checked:bg-background has-checked:pixel-flat has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus has-focus-visible:outline-solid ${unavailable ? "opacity-60" : "cursor-pointer hover:bg-background"}`}
							>
								<input
									type="radio"
									name="source"
									value={option.value}
									defaultChecked={source === option.value}
									disabled={unavailable || pending}
									onChange={() => form.current?.requestSubmit()}
									className="peer sr-only"
								/>
								<span className="flex items-center justify-between gap-2">
									<span className="font-medium">{option.title}</span>
									<span
										aria-hidden="true"
										className="pixel-inset size-3.5 shrink-0 bg-surface-2 group-has-checked/source:bg-accent"
									/>
								</span>
								<span className="text-sm text-muted">
									{unavailable ? "Save a key below to use this." : option.detail}
								</span>
							</label>
						);
					})}
				</fieldset>
				<div aria-live="polite" className="min-h-5 text-sm">
					{pending && <Busy>Saving...</Busy>}
					{!pending && state.status === "success" && <output className="text-green">Saved.</output>}
					{!pending && state.status === "error" && <p role="alert" className="text-red">{state.message}</p>}
				</div>
			</form>
		</SettingsTopic>
	);
}
