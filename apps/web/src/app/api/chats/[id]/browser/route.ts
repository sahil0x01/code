import { getLatestBrowserSession, touchBrowserViewer } from "@prefill/db";
import { z } from "zod";
import { db } from "@/server/db";
import { recordingStore } from "@/server/recordings";
import { getSession } from "@/server/session";

export async function GET(
	_request: Request,
	context: RouteContext<"/api/chats/[id]/browser">,
) {
	const session = await getSession();
	if (!session) return new Response("Sign in again.", { status: 401 });
	const { id } = await context.params;
	if (!z.uuid().safeParse(id).success) return new Response("Not found.", { status: 404 });

	const row = await getLatestBrowserSession(db, session.user.id, id);
	if (!row) {
		return Response.json({ status: "none" }, { headers: { "Cache-Control": "no-store" } });
	}
	if (row.status === "live") await touchBrowserViewer(db, row.id);

	const store = recordingStore();
	const frameUrl =
		row.frameKey && store ? await store.downloadUrl(row.frameKey, 90) : null;

	return Response.json(
		{
			sessionId: row.id,
			status: row.status,
			url: row.url,
			controller: row.controller,
			frameUrl,
			frameSeq: row.frameSeq,
			frameAt: row.frameAt,
			error: row.error,
			runId: row.runId,
			canFrame: store !== null,
		},
		{ headers: { "Cache-Control": "no-store" } },
	);
}
