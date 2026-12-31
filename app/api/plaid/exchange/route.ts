import { cookies } from "next/headers";
import { finishLink, AppError } from "@/lib/plaid";
import { failure, jsonBody } from "@/lib/http";
export async function POST(req: Request) {
  try {
    const body = await jsonBody(req);
    if (body.publicToken !== undefined && typeof body.publicToken !== "string")
      throw new AppError("无效的授权结果。");
    if (
      body.linkSessionId !== undefined &&
      (typeof body.linkSessionId !== "string" ||
        body.linkSessionId.length > 150)
    )
      throw new AppError("无效的会话信息。");
    return Response.json(
      await finishLink((await cookies()).get("bank-link-session")?.value, {
        publicToken: body.publicToken as string | undefined,
        linkSessionId: body.linkSessionId as string | undefined,
      }),
    );
  } catch (error) {
    return failure(error);
  }
}
