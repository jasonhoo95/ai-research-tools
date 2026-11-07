import { NextRequest, NextResponse } from "next/server";

import api, { headersFromIncoming } from "@/lib/api";

/**
 * Streamed chat: pipes the backend's newline-delimited JSON events
 * (`delta` pieces, then `done` or `error`) straight to the browser.
 */
export async function POST(request: NextRequest) {
	let upstream: Response;
	try {
		upstream = await fetch(
			`${api.defaults.baseURL}/requesty/chat/stream`,
			{
				method: "POST",
				headers: {
					...headersFromIncoming(request.headers),
					"Content-Type": "application/json",
				},
				body: await request.text(),
				// Stop the model when the user leaves mid-answer.
				signal: request.signal,
			},
		);
	} catch (error) {
		return NextResponse.json(
			{
				message:
					error instanceof Error
						? error.message
						: "Failed to reach chat service",
			},
			{ status: 502 },
		);
	}

	// Errors before streaming starts (401, validation) are plain JSON.
	if (!upstream.ok || !upstream.body) {
		const payload = await upstream.json().catch(() => ({
			message: "Failed to reach chat service",
		}));
		return NextResponse.json(payload, {
			status: upstream.status || 502,
		});
	}

	return new Response(upstream.body, {
		headers: {
			"Content-Type": "application/x-ndjson; charset=utf-8",
			"Cache-Control": "no-cache, no-transform",
			"X-Accel-Buffering": "no",
		},
	});
}
