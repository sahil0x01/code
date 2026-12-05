import {
	enqueueBrowserCommand,
	getActiveBrowserSession,
	setBrowserController,
} from "@prefill/db";
import { z } from "zod";
import { db } from "@/server/db";
import { getSession } from "@/server/session";

const input = z.discriminatedUnion("kind", [
	z.object({
		kind: z.literal("click"),
		x: z.number().min(0).max(4000),
		y: z.number().min(0).max(4000),
	}),
	z.object({ kind: z.literal("type"), text: z.string().min(1).max(20_000) }),
	z.object({ kind: z.literal("key"), key: z.string().min(1).max(40) }),
	z.object({ kind: z.literal("scroll"), dy: z.number().min(-20_000).max(20_000) }),
	z.object({ kind: z.literal("control"), controller: z.enum(["agent", "user"]) }),
]);

export async function POST(
	request: Request,
	context: RouteContext<"/api/chats/[id]/browser/commands">,
) {
	const session = await getSession();
	if (!session) return new Response("Sign in again.", { status: 401 });
	const { id } = await context.params;
	if (!z.uuid().safeParse(id).success) return new Response("Not found.", { status: 404 });

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return Response.json({ error: "The command could not be read." }, { status: 400 });
	}
	const parsed = input.safeParse(body);
	if (!parsed.success) return Response.json({ error: "That browser command is not valid." }, { status: 400 });

	const browser = await getActiveBrowserSession(db, session.user.id, id);
	if (!browser || browser.status !== "live") {
		return Response.json({ error: "The live browser is not open." }, { status: 409 });
	}

	if (parsed.data.kind === "control") {
		await setBrowserController(db, browser.id, parsed.data.controller);
		return Response.json({ ok: true, controller: parsed.data.controller });
	}

	if (browser.controller !== "user") {
		return Response.json(
			{ error: "Take control of the browser before clicking or typing." },
			{ status: 409 },
		);
	}

	const { kind, ...payload } = parsed.data;
	await enqueueBrowserCommand(db, {
		sessionId: browser.id,
		userId: session.user.id,
		kind,
		payload,
	});
	return Response.json({ ok: true });
}
