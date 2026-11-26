import {
	NextRequest,
	NextResponse,
} from "next/server";

import api, {
	headersFromIncoming,
	proxyErrorPayload,
	proxyValidateStatus,
} from "@/lib/api";

export async function POST(request: NextRequest) {
	try {
		const body = await request.json();
		const upstream = await api.post(
			"/requesty/chat",
			body,
			{
				headers: headersFromIncoming(
					request.headers,
				),
				validateStatus:
					proxyValidateStatus,
				// Reading links in the message (a long YouTube video) can take minutes.
				timeout: 300_000,
			},
		);

		return NextResponse.json(upstream.data, {
			status: upstream.status,
		});
	} catch (error) {
		const { payload, status } =
			proxyErrorPayload(
				error,
				"Failed to reach chat service",
			);
		return NextResponse.json(payload, {
			status,
		});
	}
}
