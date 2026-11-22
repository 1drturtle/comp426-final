import { timingSafeEqual } from "node:crypto";
import { advanceDueTables } from "@/server/blackjack/rounds";

export async function POST(request: Request) {
  const secret = process.env.BLACKJACK_CRON_SECRET;
  if (!secret) return new Response(null, { status: 503 });

  const expected = Buffer.from(`Bearer ${secret}`);
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return new Response(null, { status: 401 });
  }

  const result = await advanceDueTables();
  return Response.json(result, { status: result.failed ? 500 : 200 });
}
