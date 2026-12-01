"use client";

import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { PixelChevron } from "./pixel-chevron";

export type MenuOption = {
	value: string;
	label: string;
	/** A heading the option is listed under, such as the key a model comes from. */
	group?: string;
	/** A short muted note after the label. */
	note?: string;
};

type Props = {
	value: string;
	onChange(value: string): void;
	options: MenuOption[];
	/** Sent with the form under this name, like a native select. */
	name?: string;
	"aria-label": string;
	/** "field" looks like a text field; "bare" sits inside a toolbar such as the composer's. */
	look?: "field" | "bare";
	/** Shown in front of the selected label (an icon). */
	prefix?: ReactNode;
	placeholder?: string;
	disabled?: boolean;
	required?: boolean;
	id?: string;
	/** Which edge the menu lines up with. */
	align?: "start" | "end";
};

const SEARCH_FROM = 10;
const MENU_HEIGHT = 320;

/**
 * A dropdown in the app's pixel style, in place of the system one. It is a button that opens a
 * listbox: arrows move, Enter picks, Escape closes, and typing searches once there are more
 * than ten options. It opens upwards when there is no room below.
 */
export function SelectMenu({
	value,
	onChange,
	options,
	name,
	look = "field",
	prefix,
	placeholder = "Choose",
	disabled = false,
	required = false,
	id,
	align = "start",
	...aria
}: Props) {
	const [open, setOpen] = useState(false);
	const [up, setUp] = useState(false);
	const [query, setQuery] = useState("");
	const [active, setActive] = useState(0);
	const root = useRef<HTMLDivElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const list = useRef<HTMLUListElement>(null);
	const search = useRef<HTMLInputElement>(null);
	const listId = useId();
	const searchable = options.length > SEARCH_FROM;

	const selected = options.find((option) => option.value === value);
	const shown = useMemo(() => {
		const words = query.trim().toLowerCase();
		return words
			? options.filter((option) => `${option.label} ${option.group ?? ""}`.toLowerCase().includes(words))
			: options;
	}, [options, query]);

	// Closes on a click anywhere else.
	useEffect(() => {
		if (!open) return;
		const away = (event: PointerEvent) => {
			if (!root.current?.contains(event.target as Node)) setOpen(false);
		};
		document.addEventListener("pointerdown", away);
		return () => document.removeEventListener("pointerdown", away);
	}, [open]);

	// Keeps the highlighted option in view.
	useEffect(() => {
		if (open) list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
	}, [open, active]);

	const show = () => {
		if (disabled) return;
		const box = button.current?.getBoundingClientRect();
		if (box) {
			const below = window.innerHeight - box.bottom;
			setUp(below < MENU_HEIGHT && box.top > below);
		}
		setQuery("");
		setActive(Math.max(0, options.findIndex((option) => option.value === value)));
		setOpen(true);
		// After the menu renders.
		requestAnimationFrame(() => (searchable ? search.current : list.current)?.focus());
	};

	const close = (focusButton = true) => {
		setOpen(false);
		if (focusButton) button.current?.focus();
	};

	const pick = (option: MenuOption | undefined) => {
		if (!option) return;
		onChange(option.value);
		close();
	};

	const onKey = (event: React.KeyboardEvent) => {
		const last = shown.length - 1;
		const moves: Record<string, () => number> = {
			ArrowDown: () => Math.min(last, active + 1),
			ArrowUp: () => Math.max(0, active - 1),
			Home: () => 0,
			End: () => last,
			PageDown: () => Math.min(last, active + 8),
			PageUp: () => Math.max(0, active - 8),
		};
		if (moves[event.key]) {
			event.preventDefault();
			setActive(moves[event.key]?.() ?? 0);
		} else if (event.key === "Enter") {
			event.preventDefault();
			pick(shown[active]);
		} else if (event.key === "Escape") {
			event.preventDefault();
			close();
		} else if (event.key === "Tab") {
			close(false);
		}
	};

	const trigger =
		look === "field"
			? "pixel-inset h-10.5 w-full bg-surface px-3 text-sm hover:bg-background"
			: "h-8 px-2 font-mono text-xs text-muted hover:bg-surface-2 hover:text-foreground";

	return (
		<div ref={root} className={`relative min-w-0 ${look === "field" ? "w-full" : ""}`}>
			{name && <input type="hidden" name={name} value={value} required={required} />}
			<button
				ref={button}
				id={id}
				type="button"
				role="combobox"
				aria-label={aria["aria-label"]}
				aria-haspopup="listbox"
				aria-expanded={open}
				aria-controls={open ? listId : undefined}
				disabled={disabled}
				onClick={() => (open ? close() : show())}
				onKeyDown={(event) => {
					if (!open && ["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
						event.preventDefault();
						show();
					}
				}}
				className={`flex min-w-0 cursor-pointer items-center gap-2 text-left outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-60 ${trigger} ${open && look === "bare" ? "bg-surface-2 text-foreground" : ""}`}
			>
				{prefix}
				<span className={`min-w-0 flex-1 truncate ${selected ? "" : "text-subtle"}`}>
					{selected?.label ?? placeholder}
				</span>
				<span className={`shrink-0 transition-transform ${open ? "-rotate-90" : "rotate-90"}`}>
					<PixelChevron open={false} />
				</span>
			</button>

			{open && (
				<div
					className={`pixel absolute z-50 flex w-max min-w-full max-w-[min(26rem,calc(100vw-2rem))] flex-col bg-surface ${up ? "bottom-full mb-2" : "top-full mt-2"} ${align === "end" ? "right-0" : "left-0"}`}
					onKeyDown={onKey}
				>
					{searchable && (
						<div className="border-b border-border p-1.5">
							<input
								ref={search}
								value={query}
								onChange={(event) => {
									setQuery(event.target.value);
									setActive(0);
								}}
								placeholder={`Search ${options.length}...`}
								aria-label="Search"
								aria-controls={listId}
								autoComplete="off"
								spellCheck={false}
								className="pixel-inset h-8 w-full bg-background px-2 font-mono text-xs outline-none"
							/>
						</div>
					)}
					<ul
						ref={list}
						id={listId}
						role="listbox"
						aria-label={aria["aria-label"]}
						tabIndex={-1}
						aria-activedescendant={shown[active] ? `${listId}-${active}` : undefined}
						className="max-h-72 overflow-y-auto py-1"
						// The highlighted option shows where focus is; the global dashed outline would frame the whole list.
						style={{ outline: "none" }}
					>
						{shown.length === 0 && <li className="px-3 py-2 font-mono text-xs text-subtle">Nothing matches.</li>}
						{shown.map((option, index) => {
							const heading = option.group && option.group !== shown[index - 1]?.group ? option.group : null;
							const isSelected = option.value === value;
							return (
								<li key={option.value} role="none">
									{heading && (
										<p
											aria-hidden="true"
											className="px-3 pt-2.5 pb-1 font-mono text-[10px] uppercase tracking-wide text-subtle"
										>
											{heading}
										</p>
									)}
									<div
										id={`${listId}-${index}`}
										data-index={index}
										role="option"
										aria-selected={isSelected}
										onPointerMove={() => setActive(index)}
										onClick={() => pick(option)}
										className={`flex cursor-pointer items-center gap-2 px-3 py-1.5 font-mono text-xs ${index === active ? "bg-accent text-accent-foreground" : "text-foreground"}`}
									>
										<span
											aria-hidden="true"
											className={`size-1.5 shrink-0 ${isSelected ? (index === active ? "bg-accent-foreground" : "bg-accent") : ""}`}
										/>
										<span className="min-w-0 truncate">{option.label}</span>
										{option.note && (
											<span className={`ml-auto shrink-0 pl-3 ${index === active ? "opacity-70" : "text-subtle"}`}>
												{option.note}
											</span>
										)}
									</div>
								</li>
							);
						})}
					</ul>
				</div>
			)}
		</div>
	);
}
