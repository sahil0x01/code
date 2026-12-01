"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { buttonClass, field } from "@/components/ui/styles";
import { authClient } from "@/lib/auth-client";

export function DeleteAccount({ email }: { email: string }) {
	const router = useRouter();
	const confirmId = useId();
	const [confirm, setConfirm] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [needsReauth, setNeedsReauth] = useState(false);
	// The confirmation only appears once asked for, so the page does not open on a red form.
	const [asked, setAsked] = useState(false);

	async function onDelete() {
		setError(null);
		const { error } = await authClient.deleteUser();
		if (!error) {
			router.push("/");
			router.refresh();
			return;
		}
		if (error.code === "SESSION_EXPIRED") {
			setNeedsReauth(true);
			return;
		}
		setError("Could not delete your account. Try again.");
	}

	if (needsReauth) {
		return (
			<div className="flex flex-col gap-3">
				<p className="text-sm">
					For your safety, sign in again before deleting your account.
				</p>
				<button
					type="button"
					className={`${buttonClass("secondary")} w-fit`}
					onClick={() =>
						authClient.signIn.social({
							provider: "github",
							callbackURL: "/dashboard/settings",
						})
					}
				>
					Continue with GitHub
				</button>
			</div>
		);
	}

	if (!asked) {
		return (
			<button type="button" onClick={() => setAsked(true)} className={`${buttonClass("secondary", "sm")} w-fit hover:text-red`}>
				Delete account...
			</button>
		);
	}

	return (
		<div className="pixel-inset flex flex-col gap-3 bg-background p-4">
			<label htmlFor={confirmId} className="text-sm">
				Type <span className="font-mono">{email}</span> to confirm
			</label>
			<input
				id={confirmId}
				value={confirm}
				onChange={(e) => setConfirm(e.target.value)}
				autoComplete="off"
				spellCheck={false}
				autoFocus
				className={`${field} max-w-sm font-mono`}
			/>
			<div className="flex flex-wrap gap-2">
				<button
					type="button"
					className={`${buttonClass("danger", "sm")} w-fit`}
					disabled={confirm !== email}
					onClick={onDelete}
				>
					Delete my account
				</button>
				<button
					type="button"
					className={`${buttonClass("secondary", "sm")} w-fit`}
					onClick={() => {
						setAsked(false);
						setConfirm("");
					}}
				>
					Cancel
				</button>
			</div>
			{error && (
				<p role="alert" className="text-sm text-red">
					{error}
				</p>
			)}
		</div>
	);
}
