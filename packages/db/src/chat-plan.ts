import { eq } from "drizzle-orm";
import type { Db } from "./index";
import { chat } from "./schema";

/** What a chat's plan can hold. It is read at the start of every run, so it is kept short. */
export const MAX_PLAN_CHARS = 12_000;

export type SavePlanResult = { ok: true } | { ok: false; reason: "too_long" | "not_found" };

/** The agent's rewrite of the chat's whole plan. An empty text clears it. */
export async function saveChatPlan(db: Db, chatId: string, text: string): Promise<SavePlanResult> {
	const plan = text.replaceAll("\r\n", "\n").trim();
	if (plan.length > MAX_PLAN_CHARS) return { ok: false, reason: "too_long" };
	const rows = await db
		.update(chat)
		.set({ plan: plan === "" ? "" : `${plan}\n`, planUpdatedAt: new Date() })
		.where(eq(chat.id, chatId))
		.returning({ id: chat.id });
	return rows.length > 0 ? { ok: true } : { ok: false, reason: "not_found" };
}
