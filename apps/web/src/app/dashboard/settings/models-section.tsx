"use client";

import {
	type ConnectionModel,
	PROVIDERS,
	type ProviderId,
	SMALL_CONTEXT_TOKENS,
	thinkingChoices,
} from "@prefill/models/providers";
import { Pencil } from "pixelarticons/react/Pencil.js";
import { useActionState, useId, useMemo, useState, useTransition } from "react";
import {
	addConnection,
	type ConnectionState,
	refreshConnection,
	removeConnection,
	renameConnection,
	testConnection,
} from "@/actions/connections";
import { Disclosure } from "@/components/ui/disclosure";
import { IconButton } from "@/components/ui/icon-button";
import { Busy } from "@/components/ui/loading";
import { SelectMenu } from "@/components/ui/select-menu";
import { buttonClass, field } from "@/components/ui/styles";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { relativeTime } from "@/lib/time";
import { SettingsTopic } from "./section";

export type SavedConnection = {
	id: string;
	provider: ProviderId;
	label: string;
	baseUrl: string | null;
	keyLast4: string;
	models: ConnectionModel[];
	modelsLoadedAt: Date;
	maxRunTokens: number | null;
};

const idle: ConnectionState = { status: "idle" };
const caption = "font-mono text-xs uppercase text-subtle";

function Message({ state }: { state: ConnectionState }) {
	if (state.status === "success") return <output className="text-sm text-green">{state.message}</output>;
	if (state.status !== "error") return null;
	return (
		<p role="alert" className="break-words text-sm text-red">
			{state.message}
		</p>
	);
}

/** The address without its scheme, which says nothing here. */
const shortAddress = (url: string) => url.replace(/^https?:\/\//, "");

/** The thinking values the chat offers for this model, by the model's own names. */
function ThinkingCells({ provider, model }: { provider: ProviderId; model: ConnectionModel }) {
	const choices = thinkingChoices(provider, model.thinking);
	if (choices.length === 0) {
		const why = model.thinking?.reasons === false ? "Does not think" : "Set by your provider";
		return (
			<Tooltip hint={`${why}: the chat hides the thinking picker for it.`} align="end">
				<span className="font-mono text-[10px] text-subtle">{model.thinking?.reasons === false ? "no thinking" : "provider sets"}</span>
			</Tooltip>
		);
	}
	return (
		<span className="flex flex-wrap gap-px" aria-label={`Thinking: ${choices.join(", ")}`}>
			{choices.map((choice) => (
				<span key={choice} className="bg-surface-2 px-1.5 py-px font-mono text-[10px] text-foreground">
					{choice}
				</span>
			))}
		</span>
	);
}

/** Small marks for what is not known about a model. */
function Flags({ model }: { model: ConnectionModel }) {
	const flags = [
		model.tools === null && { text: "tools?", hint: "Not confirmed to call tools. A run fails at its first step if it cannot." },
		!model.price && { text: "$?", hint: "Price unknown: runs show token counts, and the dollar limit does not apply." },
		model.contextTokens !== null &&
			model.contextTokens < SMALL_CONTEXT_TOKENS && { text: "small", hint: "Small context window: long chats may fail." },
	].filter((flag): flag is { text: string; hint: string } => Boolean(flag));
	return (
		<span className="flex gap-1">
			{flags.map((flag) => (
				<Tooltip key={flag.text} hint={flag.hint} align="end">
					<span className="pixel-flat px-1 font-mono text-[10px] text-muted">{flag.text}</span>
				</Tooltip>
			))}
		</span>
	);
}

function ModelList({ provider, models }: { provider: ProviderId; models: ConnectionModel[] }) {
	const [query, setQuery] = useState("");
	const shown = useMemo(() => {
		const words = query.trim().toLowerCase();
		return words ? models.filter((model) => model.id.toLowerCase().includes(words)) : models;
	}, [models, query]);

	return (
		<div className="flex flex-col gap-2 pt-2">
			{models.length > 8 && (
				<input
					value={query}
					onChange={(event) => setQuery(event.target.value)}
					placeholder={`Search ${models.length} models...`}
					aria-label="Search models"
					autoComplete="off"
					spellCheck={false}
					className={`${field} h-8 font-mono text-xs`}
				/>
			)}
			<ul className="pixel-inset max-h-80 overflow-y-auto bg-background">
				{shown.map((model) => (
					<li
						key={model.id}
						className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-3 py-2 last:border-b-0 hover:bg-surface"
					>
						<span className="min-w-0 flex-1 truncate font-mono text-xs">{model.id}</span>
						<Flags model={model} />
						<ThinkingCells provider={provider} model={model} />
					</li>
				))}
				{shown.length === 0 && <li className="px-3 py-2 font-mono text-xs text-subtle">No model matches.</li>}
			</ul>
		</div>
	);
}

/** The key's name, renamed in place: Enter saves, Escape cancels. */
function Name({ connection }: { connection: SavedConnection }) {
	const [editing, setEditing] = useState(false);
	const [name, setName] = useState(connection.label);
	const [error, setError] = useState<string | null>(null);
	const [pending, startTransition] = useTransition();

	if (!editing) {
		return (
			<div className="flex min-w-0 items-center gap-1">
				<h3 className="truncate font-medium">{connection.label}</h3>
				<IconButton
					icon={Pencil}
					label={`Rename ${connection.label}`}
					onClick={() => {
						setName(connection.label);
						setError(null);
						setEditing(true);
					}}
				/>
			</div>
		);
	}
	return (
		<form
			className="flex min-w-0 flex-col gap-1"
			onSubmit={(event) => {
				event.preventDefault();
				const data = new FormData(event.currentTarget);
				startTransition(async () => {
					const result = await renameConnection(idle, data);
					if (result.status === "error") setError(result.message);
					else setEditing(false);
				});
			}}
		>
			<input type="hidden" name="id" value={connection.id} />
			<input
				name="label"
				value={name}
				onChange={(event) => setName(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === "Escape") setEditing(false);
				}}
				onFocus={(event) => event.target.select()}
				onBlur={() => {
					if (!pending && name === connection.label) setEditing(false);
				}}
				autoFocus
				required
				readOnly={pending}
				maxLength={60}
				aria-label="Name"
				autoComplete="off"
				className="w-full min-w-0 bg-background px-1 py-0.5 font-medium outline-2 outline-focus outline-solid"
			/>
			<span className="font-mono text-[10px] text-subtle">{pending ? "Saving..." : "Enter to save, Escape to cancel"}</span>
			{error && (
				<p role="alert" className="text-xs text-red">
					{error}
				</p>
			)}
		</form>
	);
}

function Saved({ connection }: { connection: SavedConnection }) {
	const [tested, test, testing] = useActionState(testConnection, idle);
	const [refreshed, refresh, refreshing] = useActionState(refreshConnection, idle);
	// The long form ("... (own address)") is for the provider picker; the address is shown here.
	const provider = (PROVIDERS.find((p) => p.id === connection.provider)?.label ?? connection.provider).replace(/ \(.*\)$/, "");
	const { models } = connection;
	const confirmed = models.filter((model) => model.tools === true).length;
	const latest = [refreshed, tested].find((state) => state.status !== "idle") ?? idle;

	return (
		<li className="flex flex-col gap-3 p-4">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="min-w-40 flex-1">
					<Name connection={connection} />
				</div>
				<div className="flex flex-wrap gap-2">
					<form action={refresh}>
						<input type="hidden" name="id" value={connection.id} />
						<button type="submit" disabled={refreshing} className={buttonClass("secondary", "sm")}>
							{refreshing ? <Busy>Updating...</Busy> : "Update models"}
						</button>
					</form>
					<form action={test}>
						<input type="hidden" name="id" value={connection.id} />
						<button type="submit" disabled={testing} className={buttonClass("secondary", "sm")}>
							{testing ? <Busy>Testing...</Busy> : "Test"}
						</button>
					</form>
					<form
						action={removeConnection}
						onSubmit={(event) => {
							if (!window.confirm(`Remove ${connection.label} and its key?`)) event.preventDefault();
						}}
					>
						<input type="hidden" name="id" value={connection.id} />
						<button type="submit" className={`${buttonClass("secondary", "sm")} hover:text-red`}>
							Remove
						</button>
					</form>
				</div>
			</div>

			<p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs text-muted">
				<span className="whitespace-nowrap bg-surface-2 px-1.5 py-px text-foreground">{provider}</span>
				{connection.baseUrl && <span className="break-all">{shortAddress(connection.baseUrl)}</span>}
				<span className="whitespace-nowrap">key ····{connection.keyLast4}</span>
			</p>

			<Message state={latest} />

			<Disclosure
				summary={
					<span className="font-mono text-xs">
						<span className="text-foreground">
							{models.length} {models.length === 1 ? "model" : "models"}
						</span>
						<span className="text-subtle">
							{" "}
							· {confirmed} confirmed tools · listed {relativeTime(connection.modelsLoadedAt)}
							{connection.maxRunTokens !== null && ` · ${connection.maxRunTokens.toLocaleString("en")} tokens per run`}
						</span>
					</span>
				}
			>
				<ModelList provider={connection.provider} models={models} />
			</Disclosure>
		</li>
	);
}

function AddConnection({
	suggestions,
	onClose,
}: {
	suggestions: Partial<Record<ProviderId, string[]>>;
	onClose(): void;
}) {
	// Controlled, so a failed test does not clear what was typed.
	const empty = { label: "", apiKey: "", baseUrl: "", testModel: "", maxRunTokens: "" };
	const [provider, setProvider] = useState<ProviderId>("openai");
	const [values, setValues] = useState(empty);
	const [state, formAction, pending] = useActionState(async (previous: ConnectionState, formData: FormData) => {
		const result = await addConnection(previous, formData);
		if (result.status === "success") setValues(empty);
		return result;
	}, idle);
	const id = useId();
	const providerId = useId();

	const input = (name: keyof typeof empty, label: string, props: React.ComponentProps<"input">) => (
		<label className="flex flex-col gap-2">
			<span className={caption}>{label}</span>
			<input
				{...props}
				name={name}
				value={values[name]}
				onChange={(event) => setValues((current) => ({ ...current, [name]: event.target.value }))}
				autoComplete="off"
				spellCheck={false}
				className={`${field} font-mono`}
			/>
		</label>
	);

	return (
		<form action={formAction} className="pixel-inset flex flex-col gap-3 bg-surface p-4">
			<div className="flex items-center justify-between gap-3">
				<p className="font-medium">Add a key</p>
				<button type="button" onClick={onClose} className="font-mono text-xs text-muted hover:text-foreground">
					Cancel
				</button>
			</div>
			<div className="flex flex-col gap-2">
				<label htmlFor={providerId} className={caption}>
					Provider
				</label>
				<SelectMenu
					id={providerId}
					name="provider"
					aria-label="Provider"
					value={provider}
					onChange={(next) => setProvider(next as ProviderId)}
					options={PROVIDERS.map((option) => ({ value: option.id, label: option.label }))}
				/>
			</div>
			{provider === "openai-compatible" &&
				input("baseUrl", "Address", { type: "url", required: true, placeholder: "https://openrouter.ai/api/v1" })}
			{provider === "openai-compatible" && <Switch name="readsImages" label="Models at this address can read images" />}
			{input("apiKey", "API key", { type: "password", required: true, minLength: 8, maxLength: 500 })}
			{input("label", "Name (optional)", { maxLength: 60, placeholder: "Shown above its models in the chat" })}
			<Disclosure summary={<span className={caption}>More options</span>}>
				<div className="flex flex-col gap-3 pt-2">
					{input("testModel", "Model to test with", {
						maxLength: 200,
						list: id,
						placeholder: "The cheapest model on the key",
					})}
					<datalist id={id}>
						{suggestions[provider]?.map((name) => (
							<option key={name} value={name} />
						))}
					</datalist>
					{input("maxRunTokens", "Token limit per run", { type: "number", min: 10_000, step: 1 })}
				</div>
			</Disclosure>
			<div className="flex flex-wrap items-center gap-3">
				<button type="submit" disabled={pending} className={buttonClass("primary", "sm")}>
					{pending ? <Busy>Testing...</Busy> : "Test and save"}
				</button>
				<Message state={state} />
			</div>
		</form>
	);
}

export function ModelsSection({
	connections,
	suggestions,
}: {
	connections: SavedConnection[];
	suggestions: Partial<Record<ProviderId, string[]>>;
}) {
	const [adding, setAdding] = useState(false);
	return (
		<SettingsTopic
			id="keys"
			title="Your keys"
			description="Save a key once and every model on it shows up in the chat. Your provider bills you, and your code and messages go to it."
		>
			{connections.length > 0 ? (
				<ul className="pixel-inset divide-y divide-border bg-background">
					{connections.map((connection) => (
						<Saved key={connection.id} connection={connection} />
					))}
				</ul>
			) : (
				!adding && <p className="text-sm text-muted">No keys yet. Add one to use your own provider.</p>
			)}
			{adding ? (
				<AddConnection suggestions={suggestions} onClose={() => setAdding(false)} />
			) : (
				<button type="button" onClick={() => setAdding(true)} className={`${buttonClass("secondary", "sm")} w-fit`}>
					Add a key
				</button>
			)}
		</SettingsTopic>
	);
}
