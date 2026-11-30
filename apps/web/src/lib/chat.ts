import { MAX_MESSAGE_LENGTH } from "@nullfuse/pulls/limits";
import { isOwnModelKey, ownModelKey, parseOwnModelKey } from "@nullfuse/models/providers";

export const MODELS = [
	{ id: "deepseek-flash", label: "DeepSeek Flash", hint: "Default" },
	{ id: "deepseek-v4-pro", label: "DeepSeek V4 Pro", hint: "Costs more" },
] as const;

export type ModelId = (typeof MODELS)[number]["id"] | `own:${string}`;

export const DEFAULT_MODEL_ID: ModelId = "deepseek-flash";

export type ModelSource = "credits" | "own";

/** The model to start with: the last one used if it still fits the source chosen in Settings. */
export function startingModel(source: ModelSource, ownModelIds: string[], last?: string): ModelId {
	const fits = (model: string) =>
		source === "own"
			? isOwnModelKey(model) && ownModelIds.some((id) => ownModelKey(id) === model)
			: !isOwnModelKey(model) && isModelId(model);
	if (last && fits(last)) return last as ModelId;
	const first = ownModelIds[0];
	return source === "own" && first ? (ownModelKey(first) as ModelId) : DEFAULT_MODEL_ID;
}

export function isModelId(value: string): value is ModelId {
	// Whether a user's own model is still theirs is checked when the message is saved.
	return MODELS.some((model) => model.id === value) || parseOwnModelKey(value) !== null;
}

export const REASONING_OPTIONS = [
	{ id: "off", label: "Thinking off" },
	{ id: "low", label: "Low thinking" },
	{ id: "high", label: "High thinking" },
	{ id: "max", label: "Max thinking" },
] as const;

export type ReasoningId = (typeof REASONING_OPTIONS)[number]["id"];

export const DEFAULT_REASONING: ReasoningId = "high";

export function isReasoningId(value: unknown): value is ReasoningId {
	return REASONING_OPTIONS.some((option) => option.id === value);
}

export { MAX_MESSAGE_LENGTH };
export const MAX_TITLE_LENGTH = 80;
