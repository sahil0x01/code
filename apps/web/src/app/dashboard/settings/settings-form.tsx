"use client";

import { useActionState, useId } from "react";
import { saveSettings, type SettingsState } from "@/actions/settings";
import { Busy } from "@/components/ui/loading";
import { buttonClass, field } from "@/components/ui/styles";
import { Switch } from "@/components/ui/switch";
import { BrowserNotifications } from "./browser-notifications";
import { SettingsTopic } from "./section";

type Props = {
	name: string;
	email: string;
	notifyRunFinished: boolean;
	notifyRunFailed: boolean;
};

const initialState: SettingsState = { status: "idle" };

function Saved({ state, pending }: { state: SettingsState; pending: boolean }) {
	return (
		<div className="flex items-center gap-3">
			<button type="submit" disabled={pending} className={buttonClass("primary", "sm")}>
				{pending ? <Busy>Saving...</Busy> : "Save changes"}
			</button>
			{state.status === "success" && <output className="text-sm text-green">Saved.</output>}
			{state.status === "error" && (
				<p role="alert" className="text-sm text-red">
					{state.message}
				</p>
			)}
		</div>
	);
}

/** Profile and notifications save together, from the button under the notifications. */
export function SettingsForm(props: Props) {
	const [state, formAction, pending] = useActionState(saveSettings, initialState);
	const nameId = useId();

	return (
		<form action={formAction}>
			<SettingsTopic id="profile" title="Profile" description="Your email and picture come from GitHub.">
				<div className="flex flex-col gap-2">
					<label htmlFor={nameId} className="font-mono text-xs uppercase text-subtle">
						Name
					</label>
					<input
						id={nameId}
						name="name"
						defaultValue={props.name}
						required
						maxLength={60}
						autoComplete="name"
						className={`${field} max-w-sm`}
					/>
				</div>
				<div className="flex flex-col gap-1">
					<span className="font-mono text-xs uppercase text-subtle">Email</span>
					<span className="font-mono text-sm">{props.email}</span>
				</div>
			</SettingsTopic>

			<SettingsTopic
				id="notifications"
				title="Notifications"
				description="Shown in the app, and by your browser if you allow it."
			>
				<fieldset className="flex flex-col gap-4">
					<legend className="sr-only">When to notify you</legend>
					<Switch name="notifyRunFinished" defaultChecked={props.notifyRunFinished} label="When a run finishes" />
					<Switch name="notifyRunFailed" defaultChecked={props.notifyRunFailed} label="When a run fails" />
				</fieldset>
				<BrowserNotifications />
				<Saved state={state} pending={pending} />
			</SettingsTopic>
		</form>
	);
}
