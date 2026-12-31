import { db } from "@/lib/db";
import { categories, incomeCategories } from "@/lib/spending";
import { AppError } from "@/lib/plaid";
import { failure, jsonBody } from "@/lib/http";
export async function PATCH(req: Request) {
  try {
    const body = await jsonBody(req);
    if (
      typeof body.id !== "string" ||
      !db().prepare("SELECT id FROM transactions WHERE id=?").get(body.id)
    )
      throw new AppError("交易不存在。", 404);
    if (
      body.category !== null &&
      ![...categories, ...incomeCategories].includes(body.category as never)
    )
      throw new AppError("无效的分类。");
    if (
      !["auto", "expense", "transfer", "income"].includes(
        body.treatment as string,
      )
    )
      throw new AppError("无效的统计方式。");
    db()
      .prepare(
        "INSERT INTO overrides(id,category,treatment) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET category=excluded.category,treatment=excluded.treatment",
      )
      .run(body.id, body.category as string | null, body.treatment as string);
    return Response.json({ saved: true });
  } catch (error) {
    return failure(error);
  }
}
