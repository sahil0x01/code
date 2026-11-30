"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Busy } from "./loading";

type Props = { className: string; /** Shown while the form's action runs. */ pending: string; children: ReactNode };

/** The button of a form whose action runs on the server. */
export function SubmitButton({ className, pending: working, children }: Props) {
	const { pending } = useFormStatus();
	return (
		<button type="submit" disabled={pending} className={className}>
			{pending ? <Busy>{working}</Busy> : children}
		</button>
	);
}
