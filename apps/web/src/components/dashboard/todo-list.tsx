import type { ActivityTodo } from "@prefill/db";
import { Disclosure } from "@/components/ui/disclosure";

function Mark({ status }: { status: ActivityTodo["status"] }) {
	if (status === "completed") {
		return (
			<span aria-hidden="true" className="flex size-3.5 shrink-0 items-center justify-center bg-green">
				<span className="pixel-check size-2.5 bg-background" />
			</span>
		);
	}
	if (status === "in_progress") {
		return (
			<span aria-hidden="true" className="flex size-3.5 shrink-0 items-center justify-center border border-blue">
				<span className="blink size-1.5 bg-blue" />
			</span>
		);
	}
	return <span aria-hidden="true" className="size-3.5 shrink-0 border border-dashed border-subtle" />;
}

const label = { pending: "to do", in_progress: "in progress", completed: "done" } as const;

function Items({ items }: { items: ActivityTodo[] }) {
	return (
		<ul className="flex flex-col gap-1.5">
			{items.map((item, index) => (
				// The list is replaced whole each time, so the position is the identity.
				<li key={`${index}:${item.content}`} className="flex items-start gap-2.5 text-sm">
					<span className="flex h-[1lh] items-center">
						<Mark status={item.status} />
					</span>
					<span className="sr-only">{label[item.status]}: </span>
					<span
						className={
							item.status === "completed"
								? "text-subtle line-through"
								: item.status === "in_progress"
									? "text-foreground"
									: "text-muted"
						}
					>
						{item.content}
					</span>
				</li>
			))}
		</ul>
	);
}

/** The agent's checklist as it stands: open while the run works, folded once it is over. */
export function TodoList({ items, active }: { items: ActivityTodo[]; active: boolean }) {
	if (items.length === 0) return null;
	const done = items.filter((item) => item.status === "completed").length;
	const heading = (
		<span className="font-mono text-xs">
			Checklist · {done} of {items.length} done
		</span>
	);
	if (!active) {
		return (
			<Disclosure summary={heading} summaryClass="text-xs">
				<div className="mt-2 border border-border bg-surface p-3">
					<Items items={items} />
				</div>
			</Disclosure>
		);
	}
	return (
		<div className="flex flex-col gap-2 border border-border bg-surface p-3">
			<span className="font-mono text-xs text-subtle">
				Checklist · {done} of {items.length} done
			</span>
			<Items items={items} />
		</div>
	);
}
