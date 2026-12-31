import { cookies } from "next/headers";
import { createLink, session, AppError } from "@/lib/plaid";
import { reveal, environment } from "@/lib/db";
import { failure, jsonBody } from "@/lib/http";
export async function POST(req: Request) {
  try {
    const body = await jsonBody(req);
    if (body.itemId !== undefined && typeof body.itemId !== "string")
      throw new AppError("无效的银行连接。");
    const result = await createLink(
      body.itemId as string | undefined,
      req.headers.get("origin") ?? undefined,
    );
    (await cookies()).set("bank-link-session", result.sessionId, {
      httpOnly: true,
      sameSite: "lax",
      secure: req.headers.get("origin")?.startsWith("https:") ?? false,
      path: "/",
      maxAge: 4 * 3600,
    });
    return Response.json({
      linkToken: result.linkToken,
      environment: environment(),
    });
  } catch (error) {
    return failure(error);
  }
}
export async function GET() {
  try {
    const current = session((await cookies()).get("bank-link-session")?.value);
    return Response.json({
      linkToken: reveal(current.token),
      update: !!current.update_item,
      environment: environment(),
    });
  } catch (error) {
    return failure(error);
  }
}
