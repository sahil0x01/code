import { choiceLabel, closestChoice, isOwnModelKey } from "@prefill/models/providers";
import type { ComponentProps } from "react";
import { Spinner } from "@/components/ui/loading";
import { PixelIcon, type IconName } from "@/components/ui/pixel-icon";
import { type MenuOption, SelectMenu } from "@/components/ui/select-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { MODELS, type OwnModelOption, REASONING_OPTIONS } from "@/lib/chat";

type Align = ComponentProps<typeof Tooltip>["align"];

const control = "flex h-8 min-w-0 items-center gap-1.5 text-muted hover:bg-surface-2 hover:text-foreground";

/** An on or off option: an icon that lights up, and names itself while on. */
export function Toggle({
	name,
	icon,
	label,
	hint,
	align,
}: {
	name: string;
	icon: IconName;
	label: string;
	hint: string;
	align?: Align;
}) {
	return (
		<Tooltip hint={hint} align={align}>
			<label
				className={`group/toggle ${control} cursor-pointer justify-center px-2 has-checked:pixel-flat has-checked:bg-accent has-checked:text-accent-foreground has-focus-visible:outline-2 has-focus-visible:outline-solid has-focus-visible:outline-focus active:scale-90`}
			>
				<input type="checkbox" name={name} aria-label={label} className="sr-only" />
				<PixelIcon name={icon} />
				<span aria-hidden="true" className="hidden font-mono text-xs group-has-checked/toggle:inline">
					{label}
				</span>
			</label>
		</Tooltip>
	);
}

/** A dropdown with an icon in front of it, for the composer's toolbar. */
export function Picker({
	icon,
	hint,
	align,
	...menu
}: Omit<ComponentProps<typeof SelectMenu>, "look" | "prefix"> & { icon: IconName; hint: string; align?: Align }) {
	return (
		<Tooltip hint={hint} align={align}>
			<SelectMenu {...menu} look="bare" align={align === "end" ? "end" : "start"} prefix={<PixelIcon name={icon} />} />
		</Tooltip>
	);
}

type Choice = { value: string; onChange(value: string): void };

export type { OwnModelOption };

/** The thinking values offered for the chosen model. Null means Prefill's own four. */
export function levelsFor(model: string, own: OwnModelOption[]): string[] | null {
	if (!isOwnModelKey(model)) return null;
	return own.find((option) => option.key === model)?.choices ?? null;
}

export function ModelPicker({
	value,
	onChange,
	own,
	source,
}: Choice & { own: OwnModelOption[]; source: "credits" | "own" }) {
	// A removed model stays selected, so a message is never moved to another one unnoticed.
	const removed = isOwnModelKey(value) && !own.some((option) => option.key === value);
	const options: MenuOption[] = [
		...(removed ? [{ value, label: "Removed model" }] : []),
		...(source === "credits"
			? MODELS.map((model) => ({ value: model.id, label: model.label, group: "Prefill credits" }))
			: own.map((option) => ({ value: option.key, label: option.label, group: option.group }))),
	];
	return (
		<Picker
			icon="model"
			hint="Model that does the work"
			align="start"
			name="model"
			aria-label="Model"
			value={value}
			onChange={onChange}
			options={options}
		/>
	);
}

/**
 * Only the values the model takes are offered, by their own names. A choice it does not take
 * shows as the nearest one it does. A model that takes none gets no picker; the choice is kept
 * for the next model.
 */
export function ReasoningPicker({ value, onChange, levels = null }: Choice & { levels?: string[] | null }) {
	if (levels && levels.length === 0) return <input type="hidden" name="reasoning" value={value} />;
	const options = levels ?? REASONING_OPTIONS.map((option) => option.id);
	const shown = closestChoice(value, options) ?? value;
	return (
		<Picker
			icon="think"
			hint="How hard it thinks. More costs more."
			name="reasoning"
			aria-label="Thinking"
			value={shown}
			onChange={onChange}
			options={options.map((option) => ({ value: option, label: choiceLabel(option) }))}
		/>
	);
}

export function RunToggles() {
	return (
		<span className="flex items-center gap-1">
			<Toggle name="planOnly" icon="plan" label="Plan" hint="Plan first: nothing changes until you approve" />
			<Toggle name="verify" icon="tests" label="Tests" hint="Run the tests afterwards" />
		</span>
	);
}

/** The square button that sends or stops. */
export function IconButton({
	icon,
	label,
	hint,
	tone = "primary",
	busy = false,
	...button
}: ComponentProps<"button"> & {
	icon: IconName;
	label: string;
	hint: string;
	/** "flat" sits with the pickers in the toolbar; the others are the bevelled send and stop. */
	tone?: "primary" | "secondary" | "flat";
	busy?: boolean;
}) {
	const look = {
		primary: "pixel pressable bg-accent text-accent-foreground disabled:bg-surface-2 disabled:text-subtle",
		secondary: "pixel pressable bg-surface-2 text-foreground disabled:text-subtle",
		flat: "text-muted hover:bg-surface-2 hover:text-foreground disabled:text-subtle",
	}[tone];
	return (
		<Tooltip hint={hint} align={tone === "flat" ? "start" : "end"}>
			<button
				{...button}
				aria-label={label}
				aria-busy={busy}
				className={`inline-flex size-8 shrink-0 items-center justify-center disabled:cursor-not-allowed ${look}`}
			>
				{busy ? <Spinner /> : <PixelIcon name={icon} />}
			</button>
		</Tooltip>
	);
}
