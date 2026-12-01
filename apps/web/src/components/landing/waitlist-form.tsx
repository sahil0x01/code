"use client";

import Link from "next/link";
import { useActionState, useId } from "react";
import { joinWaitlist, type WaitlistState } from "@/actions/waitlist";
import { Busy } from "@/components/ui/loading";

const initialState: WaitlistState = { status: "idle" };

export function WaitlistForm() {
	const [state, formAction, pending] = useActionState(
		joinWaitlist,
		initialState,
	);
	const emailId = `${useId()}-email`;
	const hintId = `${emailId}-hint`;

	if (state.status === "success") {
		return (
			<output className="pixel-flat flex flex-col gap-1 bg-green px-4 py-3">
				<span className="font-medium">You are on the list.</span>
				<span className="text-sm">
					Your invite will arrive by email
					{state.email ? (
						<>
							{" "}
							at <span className="font-mono">{state.email}</span>
						</>
					) : null}
					. Sign in with the GitHub account that uses this email.
				</span>
			</output>
		);
	}

	return (
		<form action={formAction} className="flex flex-col gap-3">
			<label
				htmlFor={emailId}
				className="font-mono text-xs uppercase text-subtle"
			>
				Your GitHub email
			</label>
			<div className="flex flex-wrap gap-3">
				<input
					id={emailId}
					name="email"
					type="email"
					required
					autoComplete="email"
					placeholder="you@example.com"
					aria-describedby={hintId}
					className="pixel-inset h-10.5 min-w-0 flex-1 bg-surface px-3 text-sm focus:bg-background"
				/>
				<input
					type="text"
					name="website"
					tabIndex={-1}
					autoComplete="off"
					aria-hidden="true"
					className="sr-only"
				/>
				<button
					type="submit"
					disabled={pending}
					className="pixel pressable h-10.5 bg-accent px-5 text-sm font-medium text-accent-foreground disabled:opacity-60"
				>
					{pending ? <Busy>Joining...</Busy> : "Join the waitlist"}
				</button>
			</div>
			<p id={hintId} className="text-xs leading-relaxed text-muted">
				Invites go out by email.{" "}
				<strong className="font-semibold text-foreground">
					Use the email on your GitHub account: you sign in with GitHub.
				</strong>{" "}
				We use your email for nothing else.{" "}
				<Link href="/privacy" className="underline hover:text-foreground">
					Privacy Policy
				</Link>
			</p>
			{state.status === "error" && (
				<p role="alert" className="text-sm text-red">
					{state.message}
				</p>
			)}
		</form>
	);
}
