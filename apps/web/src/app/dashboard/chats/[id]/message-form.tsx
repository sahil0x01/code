"use client";

import { useActionState, useRef, useState } from "react";
import { type ChatState, sendMessage, stopRun } from "@/actions/chats";
import {
	IconButton,
	levelsFor,
	ModelPicker,
	type OwnModelOption,
	ReasoningPicker,
} from "@/components/dashboard/composer-controls";
import { AttachButton, AttachmentList, DropHint, useAttachments } from "@/components/dashboard/attachments";
import { MessageBox } from "@/components/dashboard/message-box";
import { MAX_MESSAGE_LENGTH } from "@/lib/chat";

type Props = {
	chatId: string;
	defaultModel: string;
	defaultReasoning: string;
	/** The run working right now, which can be stopped from here. */
	running?: { id: string; stopping: boolean };
	ownModels: OwnModelOption[];
	source: "credits" | "own";
	projectId: string;
	/** The chat's branch, or the base branch until it has one. */
	branch: string;
	canMerge: boolean;
	/** The agent is waiting for an answer, so a new message cannot be sent yet. */
	blocked?: boolean;
};

const initialState: ChatState = { status: "idle" };
const STOP_FORM = "stop-run";

export function MessageForm({
	chatId,
	defaultModel,
	defaultReasoning,
	running,
	ownModels,
	source,
	projectId,
	branch,
	canMerge,
	blocked = false,
}: Props) {
	const [reasoning, setReasoning] = useState(defaultReasoning);
	const [content, setContent] = useState("");
	const [model, setModel] = useState(defaultModel);
	const attachments = useAttachments();
	const steerButton = useRef<HTMLButtonElement>(null);
	// A command changes how a run works, so it cannot join one that already started.
	const command = content.trimStart().startsWith("/");
	const canSteer = running !== undefined && !running.stopping && !command && !blocked;

	const [state, formAction, pending] = useActionState(
		async (previous: ChatState, formData: FormData) => {
			const result = await sendMessage(previous, attachments.attach(formData));
			if (result.status === "success") {
				setContent("");
				attachments.clear();
			}
			return result;
		},
		initialState,
	);

	return (
		<>
			{running && (
				<form id={STOP_FORM} action={stopRun}>
					<input type="hidden" name="runId" value={running.id} />
				</form>
			)}
			<form action={formAction} className="flex flex-col gap-2">
				<input type="hidden" name="chatId" value={chatId} />

				<div onPaste={attachments.onPaste} className="pixel-inset flex flex-col bg-surface focus-within:bg-background focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus focus-within:outline-solid">
					<MessageBox
						projectId={projectId}
						branch={branch}
						listPlacement="above"
						canMerge={canMerge}
						name="content"
						value={content}
						onChange={setContent}
						onKeyDown={(event) => {
							if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
							// On touch keyboards Enter makes a new line; the Send button sends.
							if (window.matchMedia("(pointer: coarse)").matches) return;
							event.preventDefault();
							if (pending || content.trim() === "") return;
							// Cmd or Ctrl + Enter steers the running agent; plain Enter queues.
							const steer = (event.metaKey || event.ctrlKey) && canSteer;
							event.currentTarget.form?.requestSubmit(steer ? steerButton.current : undefined);
						}}
						maxLength={MAX_MESSAGE_LENGTH}
						rows={1}
						disabled={blocked}
						aria-label="Message"
						placeholder={
							blocked
								? "Answer the agent's question above first."
								: running
									? "Queue a follow-up..."
									: "Reply to the agent... @ for files, / for commands"
						}
						className="field-sizing-content max-h-48 min-h-12 resize-none bg-transparent px-3 py-3 text-[15px] leading-relaxed outline-none placeholder:text-subtle"
					/>

					<DropHint attachments={attachments} />
				<AttachmentList attachments={attachments} />

					<div className="flex flex-wrap items-center gap-1 border-t border-border px-2 py-2">
						<AttachButton attachments={attachments} />
						<ModelPicker value={model} onChange={setModel} own={ownModels} source={source} />
						<ReasoningPicker value={reasoning} onChange={setReasoning} levels={levelsFor(model, ownModels)} />

						<span className="ml-auto flex gap-2">
							{running && (
								<IconButton
									type="submit"
									form={STOP_FORM}
									disabled={running.stopping}
									icon="stop"
									busy={running.stopping}
									tone="secondary"
									label={running.stopping ? "Stopping" : "Stop"}
									hint={running.stopping ? "Stopping..." : "Stop the run"}
								/>
							)}
							{running && (
								<IconButton
									ref={steerButton}
									type="submit"
									name="intent"
									value="steer"
									disabled={pending || content.trim() === "" || !canSteer}
									icon="steer"
									tone="secondary"
									label="Steer"
									hint={
										command
											? "Commands can't steer a running agent. Send to queue it."
											: "Steer: the agent reads this after its current step. Cmd/Ctrl + Enter"
									}
								/>
							)}
							<IconButton
								type="submit"
								disabled={pending || content.trim() === "" || blocked}
								icon="send"
								busy={pending}
								label={pending ? "Sending" : running ? "Queue" : "Send"}
								hint={
									running
										? "Queue: runs after this one. Enter. New line: Shift + Enter"
										: "Send: Enter. New line: Shift + Enter"
								}
							/>
						</span>
					</div>
				</div>

				{state.status === "error" && (
					<p role="alert" className="text-sm text-red">
						{state.message}
					</p>
				)}
			</form>
		</>
	);
}
