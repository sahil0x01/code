import { Spinner } from "./loading";
import type { ComponentProps, ComponentType, SVGProps } from "react";
import { Tooltip } from "./tooltip";

const look =
	"inline-flex size-7 shrink-0 cursor-pointer items-center justify-center text-muted hover:bg-surface-2 hover:text-foreground aria-pressed:bg-surface-2 aria-pressed:text-foreground";

/** An icon from the pixelarticons pack. */
type Icon = ComponentType<SVGProps<SVGSVGElement>>;

// The pack draws on a grid of 12 blocks, so 18px keeps every block sharp on dense screens.
export const iconSize = "size-4.5 shrink-0";

type Hint = Pick<ComponentProps<typeof Tooltip>, "align" | "below">;

type Props = Omit<ComponentProps<"button">, "children" | "className"> &
	Hint & {
		icon: Icon;
		/** Read by screen readers, and shown as the hint. */
		label: string;
		/** Turns the icon into a spinner while the work it started is going. */
		busy?: boolean;
	};

/** A control that is only an icon. */
export function IconButton({ icon: Glyph, label, align, below, busy = false, ...button }: Props) {
	return (
		<Tooltip hint={label} align={align} below={below}>
			<button type="button" {...button} aria-label={label} aria-busy={busy} className={look}>
				{busy ? (
					<Spinner className={iconSize} />
				) : (
					<Glyph aria-hidden="true" shapeRendering="crispEdges" className={iconSize} />
				)}
			</button>
		</Tooltip>
	);
}

type LinkProps = Hint & { icon: Icon; label: string; href: string };

/** An icon that opens another site in a new tab. */
export function IconLink({ icon: Glyph, label, href, align, below }: LinkProps) {
	return (
		<Tooltip hint={label} align={align} below={below}>
			<a href={href} target="_blank" rel="noreferrer" aria-label={label} className={look}>
				<Glyph aria-hidden="true" shapeRendering="crispEdges" className={iconSize} />
			</a>
		</Tooltip>
	);
}
