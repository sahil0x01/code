"use client";

import { useActionState, useId, useState } from "react";
import { type AdminState, grantCreditsAction, inviteAction } from "@/actions/admin";
import { Busy } from "@/components/ui/loading";
import { SelectMenu } from "@/components/ui/select-menu";
import { buttonClass, field } from "@/components/ui/styles";

const idle: AdminState = { status: "idle" };

function Result({ state }: { state: AdminState }) {
	if (state.status === "success") return <output className="text-sm text-green">{state.message}</output>;
	if (state.status === "error")
		return (
			<p role="alert" className="text-sm text-red">
				{state.message}
			</p>
		);
	return null;
}

export function InviteForm() {
	const [state, action, pending] = useActionState(inviteAction, idle);
	const id = useId();
	return (
		<form action={action} className="flex flex-col gap-3">
			<label htmlFor={id} className="font-mono text-xs uppercase text-subtle">
				GitHub username or email
			</label>
			<div className="flex flex-wrap gap-3">
				<input
					id={id}
					name="who"
					required
					maxLength={254}
					placeholder="octocat or ada@example.com"
					autoComplete="off"
					spellCheck={false}
					className={`${field} min-w-60 flex-1`}
				/>
				<button type="submit" disabled={pending} className={buttonClass()}>
					{pending ? <Busy>Inviting...</Busy> : "Invite"}
				</button>
			</div>
			<Result state={state} />
		</form>
	);
}

export function GrantForm({ users }: { users: { id: string; label: string }[] }) {
	const [state, action, pending] = useActionState(grantCreditsAction, idle);
	const [chosen, setChosen] = useState(users[0]?.id ?? "");
	const userId = useId();
	const credits = useId();
	const note = useId();
	return (
		<form action={action} className="flex flex-col gap-3">
			<label htmlFor={userId} className="font-mono text-xs uppercase text-subtle">
				User
			</label>
			<SelectMenu
				id={userId}
				name="userId"
				required
				aria-label="User"
				value={chosen}
				onChange={setChosen}
				options={users.map((user) => ({ value: user.id, label: user.label }))}
			/>
			<label htmlFor={credits} className="font-mono text-xs uppercase text-subtle">
				Credits (1 credit = $0.01, negative takes away)
			</label>
			<input id={credits} name="credits" type="number" required step={1} className={field} />
			<label htmlFor={note} className="font-mono text-xs uppercase text-subtle">
				Note, shown to the user
			</label>
			<input id={note} name="note" maxLength={200} className={field} />
			<div className="flex items-center gap-3">
				<button type="submit" disabled={pending} className={buttonClass()}>
					{pending ? <Busy>Saving...</Busy> : "Add credits"}
				</button>
				<Result state={state} />
			</div>
		</form>
	);
}
