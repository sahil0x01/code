import type { ComponentProps, ReactNode } from "react";

/**
 * An on/off switch in the pixel style: a real checkbox underneath, so forms and keyboards
 * treat it as one. The label and an optional note sit to its right.
 */
export function Switch({
	label,
	note,
	...input
}: Omit<ComponentProps<"input">, "type" | "className"> & { label: ReactNode; note?: ReactNode }) {
	return (
		<label className="group/switch flex cursor-pointer items-start gap-3 has-disabled:cursor-not-allowed has-disabled:opacity-60">
			<input type="checkbox" {...input} className="peer sr-only" />
			<span
				aria-hidden="true"
				className="pixel-inset relative mt-0.5 h-5 w-9 shrink-0 bg-surface-2 transition-colors duration-150 peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus peer-focus-visible:outline-solid peer-checked:[&>span]:translate-x-4 peer-checked:[&>span]:bg-accent-foreground"
			>
				<span className="absolute top-[3px] left-[3px] size-3.5 bg-muted transition-transform duration-150 ease-[steps(4)]" />
			</span>
			<span className="flex flex-col gap-0.5">
				<span className="text-sm">{label}</span>
				{note && <span className="text-xs text-muted">{note}</span>}
			</span>
		</label>
	);
}
