import { db, items, reveal } from "@/lib/db";
import { AppError, client, plaidCall } from "@/lib/plaid";
import { failure, jsonBody } from "@/lib/http";
export async function DELETE(req: Request) {
  try {
    const body = await jsonBody(req),
      item = items().find((i) => i.id === body.id);
    if (!item) throw new AppError("银行连接不存在。", 404);
    try {
      await plaidCall(() =>
        client().itemRemove({ access_token: reveal(item.token) }),
      );
    } catch (error) {
      if (
        (error as { response?: { data?: { error_code?: string } } }).response
          ?.data?.error_code !== "ITEM_NOT_FOUND"
      )
        throw error;
    }
    const database = db();
    database.exec("BEGIN IMMEDIATE");
    try {
      database
        .prepare(
          "DELETE FROM overrides WHERE id IN (SELECT id FROM transactions WHERE item_id=?)",
        )
        .run(item.id);
      database.prepare("DELETE FROM items WHERE id=?").run(item.id);
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
    return Response.json({ removed: true });
  } catch (error) {
    return failure(error);
  }
}
