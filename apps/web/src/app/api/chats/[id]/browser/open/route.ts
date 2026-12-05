import { addMessage, getChatForUser, listRuns } from "@prefill/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { getSession } from "@/server/session";

const ASK = "Open the live browser and keep it open so I can watch the page while you work.";

export async function POST(
	_request: Request,
	context: RouteContext<"/api/chats/[id]/browser/open">,
) {
	const session = await getSession();
	if (!session) return new Response("Sign in again.", { status: 401 });
	const { id } = await context.params;
	if (!z.uuid().safeParse(id).success) return new Response("Not found.", { status: 404 });

	const chat = await getChatForUser(db, session.user.id, id);
	if (!chat) return new Response("Not found.", { status: 404 });
	if (chat.startCommand === null || chat.appPort === null) {
		return Response.json(
			{ error: "Set a start command and app port on the project first." },
			{ status: 400 },
		);
	}

	const working = (await listRuns(db, session.user.id, id)).find(
		(row) => row.status === "running",
	);
	if (!working) {
		return Response.json({ error: "The agent is not working right now." }, { status: 409 });
	}

	const sent = await addMessage(db, {
		userId: session.user.id,
		chatId: id,
		model: working.model,
		content: ASK,
		steer: true,
	});
	if (!sent.ok) {
		return Response.json({ error: "The message could not be sent." }, { status: 409 });
	}
	revalidatePath(`/dashboard/chats/${id}`);
	return Response.json({ ok: true });
}
