import Link from "next/link";

export function Logo({
	href = "/",
	tagline = true,
	compact = false,
}: {
	href?: string;
	tagline?: boolean;
	/** Hides the tagline on very narrow screens. */
	compact?: boolean;
}) {
	return (
		<Link href={href} className="inline-flex shrink-0 items-center gap-2.5">
			<span
				aria-hidden="true"
				className="pixel-flat dither size-4.5 bg-background"
			/>
			<span className="text-[17px] font-bold tracking-tight">code</span>
			{tagline && (
				<span className={`font-mono text-xs text-muted ${compact ? "hidden min-[480px]:inline" : ""}`}>
					by prefill
				</span>
			)}
		</Link>
	);
}
