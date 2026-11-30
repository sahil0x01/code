"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Busy } from "@/components/ui/loading";
import { authClient } from "@/lib/auth-client";

export function SignOutButton() {
	const router = useRouter();
	const [leaving, setLeaving] = useState(false);

	return (
		<button
			type="button"
			disabled={leaving}
			className="pixel pressable h-7 bg-surface-2 px-3 text-xs"
			onClick={async () => {
				setLeaving(true);
				try {
					await authClient.signOut();
				} catch {
					setLeaving(false);
					return;
				}
				router.push("/");
				router.refresh();
			}}
		>
			{leaving ? <Busy>Signing out...</Busy> : "Sign out"}
		</button>
	);
}
