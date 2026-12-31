import { safeError, AppError } from "./plaid";
export async function jsonBody(req: Request) {
  if (!req.headers.get("content-type")?.includes("application/json"))
    throw new AppError("请使用 JSON 请求。", 415);
  const raw = await req.text();
  if (raw.length > 16000) throw new AppError("请求过大。", 413);
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new AppError("请求格式不正确。");
  }
}
export function failure(error: unknown) {
  const safe = safeError(error);
  return Response.json(
    { error: safe.message, code: safe.code },
    { status: safe.status },
  );
}
