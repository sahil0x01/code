"use client";

import type { ModelSource } from "@nullfuse/db";
import { useActionState } from "react";
import { chooseModelSource, type SourceState } from "@/actions/settings";
import { Busy } from "@/components/ui/loading";
import { buttonClass } from "@/components/ui/styles";
import { SettingsSection } from "./section";

const OPTIONS: { value: ModelSource; title: string; detail: string }[] = [
	{
		value: "credits",
		title: "Prefill AI credits",
		detail: "Our models (DeepSeek, served by Venice). Each run spends credits for the model and its machine time.",
	},
	{
		value: "own",
		title: "My own API keys",
		detail: "Only the models you add below, billed by your provider. Runs still spend credits for machine time.",
	},
];

const idle: SourceState = { status: "idle" };

export function ModelSourceSection({ source, hasOwnModels }: { source: ModelSource; hasOwnModels: boolean }) {
	const [state, formAction, pending] = useActionState(chooseModelSource, idle);

	return (
		<SettingsSection
			title="AI models"
			description="Runs use one or the other, never both. The model picker shows only the models of the option you choose."
		>
			<form action={formAction} className="flex flex-col gap-3">
				<fieldset className="flex flex-col gap-2">
					<legend className="sr-only">Where runs get their AI model</legend>
					{OPTIONS.map((option) => {
						const unavailable = option.value === "own" && !hasOwnModels;
						return (
							<label
								key={option.value}
								className={`pixel-inset flex gap-3 bg-background p-3 ${unavailable ? "opacity-60" : "cursor-pointer"}`}
							>
								<input
									type="radio"
									name="source"
									value={option.value}
									defaultChecked={source === option.value}
									disabled={unavailable}
									className="mt-1 accent-accent"
								/>
								<span className="flex flex-col gap-0.5">
									<span className="text-sm font-medium">{option.title}</span>
									<span className="text-sm text-muted">
										{unavailable ? "Add a model with your own key below first." : option.detail}
									</span>
								</span>
							</label>
						);
					})}
				</fieldset>
				<div className="flex items-center gap-3">
					<button type="submit" disabled={pending} className={`${buttonClass("secondary", "sm")} w-fit`}>
						{pending ? <Busy>Saving...</Busy> : "Save"}
					</button>
					{state.status === "success" && <output className="text-sm text-green">Saved.</output>}
					{state.status === "error" && (
						<p role="alert" className="text-sm text-red">
							{state.message}
						</p>
					)}
				</div>
			</form>
		</SettingsSection>
	);
}
