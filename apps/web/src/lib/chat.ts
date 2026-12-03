import { MAX_MESSAGE_LENGTH } from "@prefill/pulls/limits";
import {
	type ConnectionModel,
	isFreeModel,
	isOwnModelKey,
	ownModelKey,
	type ProviderId,
	parseOwnModelKey,
	BASIC_LEVELS,
	choiceLabel,
	thinkingChoices,
} from "@prefill/models/providers";

export const MODELS = [
	{ id: "deepseek-flash", label: "DeepSeek Flash", hint: "Default" },
	{ id: "deepseek-v4-pro", label: "DeepSeek V4 Pro", hint: "Costs more" },
] as const;

export type ModelId = (typeof MODELS)[number]["id"] | `own:${string}`;

export const DEFAULT_MODEL_ID: ModelId = "deepseek-flash";

export type ModelSource = "credits" | "own";

/**
 * One model from a user's saved keys, as the chat offers it. `group` is the key's name;
 * `choices` the thinking values the model takes, as it names them (empty hides the picker).
 */
export type OwnModelOption = {
	key: string;
	label: string;
	group: string;
	choices: string[];
	/** The catalog lists it at no charge; free models have their own caps. */
	free: boolean;
};

/** Every model on the user's saved keys, grouped by key, in the order the keys were saved. */
export function ownModelOptions(
	connections: { id: string; label: string; provider: ProviderId; models: ConnectionModel[] }[],
): OwnModelOption[] {
	return connections.flatMap((connection) =>
		connection.models.map((model) => ({
			key: ownModelKey(connection.id, model.id),
			label: model.id,
			group: connection.label,
			choices: thinkingChoices(connection.provider, model.thinking),
			free: isFreeModel(model),
		})),
	);
}

/** The keys to start a new chat on: paid models first, free ones last. */
export function paidOwnKeys(models: OwnModelOption[]): string[] {
	return [...models].sort((a, b) => Number(a.free) - Number(b.free)).map((model) => model.key);
}

/** The model to test a key with: the one asked for, else the cheapest known tool-caller, paid before free. */
export function testModelOf(models: ConnectionModel[], wanted: string | null) {
	if (wanted) return models.find((model) => model.id === wanted)?.id ?? wanted;
	const cost = (model: ConnectionModel) =>
		(isFreeModel(model) ? 1e12 : 0) + (model.tools === true ? 0 : 1e9) + (model.price?.input ?? 1e6);
	return [...models].sort((a, b) => cost(a) - cost(b))[0]?.id ?? null;
}

/**
 * The model to start with: the last one used if it still fits the source chosen in Settings,
 * otherwise the first key in the given order. Callers pass `paidOwnKeys`, so a new chat starts
 * on a paid model rather than a free one.
 */
export function startingModel(source: ModelSource, ownKeys: string[], last?: string): ModelId {
	const fits = (model: string) =>
		source === "own" ? isOwnModelKey(model) && ownKeys.includes(model) : !isOwnModelKey(model) && isModelId(model);
	if (last && fits(last)) return last as ModelId;
	const first = ownKeys[0];
	return source === "own" && first ? (first as ModelId) : DEFAULT_MODEL_ID;
}

export function isModelId(value: string): value is ModelId {
	// Whether a user's own model is still theirs is checked when the message is saved.
	return MODELS.some((model) => model.id === value) || parseOwnModelKey(value) !== null;
}

/** Prefill's own models' levels. A user's own model offers its own (see `thinkingChoices`). */
export const REASONING_OPTIONS = BASIC_LEVELS.map((id) => ({ id, label: choiceLabel(id) }));

export type ReasoningId = string;

export const DEFAULT_REASONING: ReasoningId = "high";

/** A thinking value as providers name them. Whether a model takes it is settled when it runs. */
export function isReasoningId(value: unknown): value is ReasoningId {
	return typeof value === "string" && /^[a-z]{1,20}$/.test(value);
}

export { MAX_MESSAGE_LENGTH };
export const MAX_TITLE_LENGTH = 80;
