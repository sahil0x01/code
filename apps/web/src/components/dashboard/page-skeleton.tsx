import type { ReactNode } from "react";
import { CardSkeleton, PixelLoader, Skeleton } from "@/components/ui/loading";
import { PageHeader } from "./page-header";

// What each page shows while it is being read. Titles that never change are shown at once.

type Header = Parameters<typeof PageHeader>[0];

function Rows({ count }: { count: number }) {
	return (
		<div className="flex flex-col gap-2">
			{Array.from({ length: count }, (_, index) => (
				<CardSkeleton key={index} index={index} />
			))}
		</div>
	);
}

function Page({ header, children }: { header?: Header; children: ReactNode }) {
	return (
		<div className="flex flex-col gap-6">
			{header ? <PageHeader {...header} /> : <Skeleton className="h-3 w-48" />}
			<PixelLoader label="Loading" />
			{children}
		</div>
	);
}

/** A page that is a list. */
export function PageSkeleton({ header, rows = 3 }: { header?: Header; rows?: number }) {
	return (
		<Page header={header}>
			<Rows count={rows} />
		</Page>
	);
}

/** A page of fields to fill in. */
export function FormSkeleton({ header, fields = 3 }: { header?: Header; fields?: number }) {
	return (
		<Page header={header}>
			<div className="flex max-w-xl flex-col gap-5">
				{Array.from({ length: fields }, (_, index) => (
					<div key={index} className="flex flex-col gap-2">
						<Skeleton className="h-1.5 w-24" />
						<div aria-hidden="true" className="flex h-10 items-center border border-border px-3">
							<Skeleton className="h-1.5 w-2/5" />
						</div>
					</div>
				))}
			</div>
		</Page>
	);
}

export function StatTiles() {
	return (
		<div className="grid grid-cols-2 gap-3 md:grid-cols-4">
			{Array.from({ length: 8 }, (_, index) => (
				<div key={index} aria-hidden="true" className="flex flex-col gap-3 border border-border p-4">
					<Skeleton className="h-1.5 w-1/2" />
					<Skeleton className="h-3 w-2/3" />
					<Skeleton className="h-1.5 w-3/4" />
				</div>
			))}
		</div>
	);
}

export function StatsPageSkeleton({ header }: { header: Header }) {
	return (
		<Page header={header}>
			<StatTiles />
		</Page>
	);
}

// Line lengths that look like code.
const lines = ["w-2/3", "w-1/2", "w-5/6", "w-1/3", "w-3/4", "w-2/5", "w-3/5", "w-1/4"];

/** Placeholder lines for text or code. */
export function LinesSkeleton({ count = 8 }: { count?: number }) {
	return (
		<div className="flex flex-col gap-3.5">
			{Array.from({ length: count }, (_, index) => (
				<Skeleton key={index} className={`h-1.5 ${lines[index % lines.length]}`} />
			))}
		</div>
	);
}

/** A screen split in two beside the sidebar, as the chat and the code pages are. */
function Split({ left, right }: { left: ReactNode; right: ReactNode }) {
	return (
		<div className="flex min-h-[70dvh] flex-col bg-background md:fixed md:inset-y-0 md:right-0 md:left-64 md:min-h-0">
			<div className="flex shrink-0 flex-col gap-2 border-b border-border pb-3 md:px-5 md:py-3">
				<Skeleton className="h-2 w-64 max-w-full" />
				<Skeleton className="h-1.5 w-40" />
			</div>
			<div className="flex min-h-0 flex-1">
				{left}
				{right}
			</div>
		</div>
	);
}

export function ChatSkeleton() {
	return (
		<Split
			left={
				<div className="flex min-w-0 flex-1 flex-col gap-6 py-5 md:px-5">
					<div aria-hidden="true" className="ml-auto flex w-3/4 flex-col gap-2.5 border border-border px-4 py-3">
						<Skeleton className="h-1.5 w-full" />
						<Skeleton className="h-1.5 w-1/2" />
					</div>
					<PixelLoader label="Opening the chat" />
					<LinesSkeleton />
					<div aria-hidden="true" className="mt-auto flex h-20 border border-border p-3">
						<Skeleton className="h-1.5 w-1/3" />
					</div>
				</div>
			}
			right={
				<div className="hidden min-w-0 flex-1 flex-col gap-3 border-l border-border p-4 xl:flex">
					<Skeleton className="h-2 w-32" />
					<CardSkeleton />
					<CardSkeleton index={1} />
				</div>
			}
		/>
	);
}

export function FilesSkeleton() {
	return (
		<Split
			left={
				<div className="hidden w-60 shrink-0 border-r border-border p-3 md:block">
					<LinesSkeleton count={12} />
				</div>
			}
			right={
				<div className="flex min-w-0 flex-1 flex-col gap-4 py-4 md:px-4">
					<PixelLoader label="Opening the files" />
					<LinesSkeleton count={14} />
				</div>
			}
		/>
	);
}
