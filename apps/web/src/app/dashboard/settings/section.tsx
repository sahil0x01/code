import type { ReactNode } from "react";

/**
 * One settings topic: what it is on the left, its controls on the right (stacked when the
 * page column is narrow; it is sized by its container, not the window). Topics are separated by a rule, not boxed, so the page reads as one list.
 */
export function SettingsTopic({
	id,
	title,
	description,
	danger = false,
	children,
}: {
	id: string;
	title: string;
	description?: ReactNode;
	danger?: boolean;
	children: ReactNode;
}) {
	return (
		<section
			id={id}
			aria-labelledby={`${id}-title`}
			className="grid scroll-mt-6 gap-x-10 gap-y-4 border-t border-border py-8 first:border-t-0 first:pt-2 @2xl:grid-cols-[13rem_minmax(0,1fr)]"
		>
			<div className="flex flex-col gap-1.5">
				<h2 id={`${id}-title`} className={`font-semibold ${danger ? "text-red" : ""}`}>
					{title}
				</h2>
				{description && <p className="text-sm text-muted">{description}</p>}
			</div>
			<div className="flex min-w-0 flex-col gap-4">{children}</div>
		</section>
	);
}

/** A boxed section, for pages laid out as a stack of panels (Credits, Admin). */
export function SettingsSection({
	title,
	description,
	danger = false,
	children,
}: {
	title: string;
	description?: string;
	danger?: boolean;
	children: ReactNode;
}) {
	return (
		<section className="pixel-inset flex flex-col gap-4 bg-surface p-5">
			<div className="flex flex-col gap-1">
				<h2 className={`font-semibold ${danger ? "text-red" : ""}`}>{title}</h2>
				{description && <p className="text-sm text-muted">{description}</p>}
			</div>
			{children}
		</section>
	);
}
