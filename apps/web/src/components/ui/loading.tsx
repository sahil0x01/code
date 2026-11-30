import type { ReactNode } from "react";

// The squares around the spinner, clockwise from the top.
const ring = [
	[5, 0],
	[8.5, 1.5],
	[10, 5],
	[8.5, 8.5],
	[5, 10],
	[1.5, 8.5],
	[0, 5],
	[1.5, 1.5],
] as const;

/** A small turning ring of pixels, for a control that is working. Say what it does in text. */
export function Spinner({ className = "size-3.5" }: { className?: string }) {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 12 12"
			shapeRendering="crispEdges"
			fill="currentColor"
			className={`shrink-0 ${className}`}
		>
			{ring.map(([x, y], index) => (
				<rect
					key={index}
					x={x}
					y={y}
					width={2}
					height={2}
					className="chase"
					style={{ animationDelay: `${(index - ring.length) * 100}ms` }}
				/>
			))}
		</svg>
	);
}

/** The words on a button while it works, with the spinner in front. */
export function Busy({ children }: { children: ReactNode }) {
	return (
		<span className="inline-flex items-center justify-center gap-2">
			<Spinner />
			{children}
		</span>
	);
}

/** Three hopping blocks and what is being waited for, for a panel with nothing to show yet. */
export function PixelLoader({ label, className = "" }: { label: string; className?: string }) {
	return (
		<div role="status" className={`flex items-center gap-3 text-muted ${className}`}>
			<span aria-hidden="true" className="flex h-4 items-end gap-1">
				{[0, 1, 2].map((block) => (
					<span key={block} className="hop size-2 bg-accent" style={{ animationDelay: `${block * 150}ms` }} />
				))}
			</span>
			<span className="font-mono text-xs">{label}</span>
		</div>
	);
}

/** A placeholder where content will appear. Give it a size. */
export function Skeleton({ className }: { className: string }) {
	return <div aria-hidden="true" className={`shimmer ${className}`} />;
}

// Widths that differ from card to card, so a list does not look like a grid of bars.
const titles = ["w-1/2", "w-2/5", "w-3/5", "w-1/3"];

/** A placeholder for a card: a thin outline with two fine lines inside. */
export function CardSkeleton({ index = 0 }: { index?: number }) {
	return (
		<div aria-hidden="true" className="flex flex-col gap-2.5 border border-border px-4 py-3">
			<Skeleton className={`h-2 ${titles[index % titles.length]}`} />
			<Skeleton className="h-1.5 w-1/4" />
		</div>
	);
}
