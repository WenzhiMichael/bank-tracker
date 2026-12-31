import { dataSet, db } from "@/lib/db";
import { AppError } from "@/lib/plaid";
import { failure } from "@/lib/http";
import { importPrefix, parseFile, planImport } from "@/lib/statement-import";

const maxFiles = 100,
  maxBytes = 10 * 1024 * 1024;

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const files = form
      .getAll("files")
      .filter((f): f is File => f instanceof File);
    if (!files.length) throw new AppError("请选择对账单文件。");
    if (files.length > maxFiles)
      throw new AppError(`一次最多导入 ${maxFiles} 个文件。`);
    if (files.some((f) => f.size > maxBytes))
      throw new AppError("单个文件不能超过 10 MB。", 413);
    const data = dataSet();
    const chosen = String(form.get("accountId") ?? "");
    const flip = form.get("flip") === "1";
    const commit = form.get("commit") === "1";
    const skip = new Set<string>(JSON.parse(String(form.get("skip") ?? "[]")));

    // Parse with the chosen account's type; when auto-detecting, CSV card numbers decide the account.
    const parsed: Awaited<ReturnType<typeof parseFile>>[] = [];
    let account = data.accounts.find((a) => a.id === chosen);
    for (const f of files) {
      const kind = account?.type === "credit" ? "credit" : "depository";
      try {
        parsed.push(
          await parseFile(
            { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) },
            kind,
          ),
        );
      } catch (error) {
        throw new AppError(
          `${f.name}：${error instanceof Error ? error.message : "无法读取文件。"}`,
        );
      }
    }
    if (!account) {
      const mask = parsed.find((p) => p.mask)?.mask;
      account = data.accounts.find((a) => mask && a.mask === mask);
      if (!account)
        throw new AppError(
          mask
            ? `文件里的卡号尾号 ${mask} 不属于已连接的账户，请手动选择账户。`
            : "无法从文件判断是哪个账户，请手动选择账户。",
        );
      // PDF signs depend on the account type, so parse again now that it is known.
      if (account.type === "credit")
        for (let i = 0; i < files.length; i++)
          if (/\.pdf$/i.test(files[i].name))
            parsed[i] = await parseFile(
              {
                name: files[i].name,
                bytes: new Uint8Array(await files[i].arrayBuffer()),
              },
              "credit",
            );
    }
    const plan = planImport(
      files.map((f, i) => ({ name: f.name, statement: parsed[i] })),
      account,
      data.transactions,
      flip,
    );
    const summary = {
      account: {
        id: account.id,
        label: `${account.institution} · ${account.name}${account.mask ? ` ··${account.mask}` : ""}`,
      },
      files: files.map((f, i) => ({
        name: f.name,
        format: parsed[i].format,
        count: parsed[i].rows.length,
        warnings: parsed[i].warnings,
      })),
      rows: plan.rows,
    };
    if (!commit) return Response.json(summary);

    const chosenRows = plan.transactions.filter((t) => !skip.has(t.id));
    const database = db();
    database.exec("BEGIN IMMEDIATE");
    let inserted = 0;
    try {
      const insert = database.prepare(
        "INSERT OR IGNORE INTO transactions(id,item_id,payload) VALUES(?,?,?)",
      );
      for (const t of chosenRows)
        inserted += Number(
          insert.run(t.id, account.itemId, JSON.stringify(t)).changes,
        );
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
    return Response.json({ ...summary, inserted });
  } catch (error) {
    return failure(error);
  }
}

/** Remove every imported transaction (and its manual adjustments); bank-synced data is untouched. */
export async function DELETE() {
  try {
    const database = db();
    const like = `${importPrefix.replace("_", "\\_")}%`;
    database.exec("BEGIN IMMEDIATE");
    let removed = 0;
    try {
      database
        .prepare("DELETE FROM overrides WHERE id LIKE ? ESCAPE '\\'")
        .run(like);
      removed = Number(
        database
          .prepare("DELETE FROM transactions WHERE id LIKE ? ESCAPE '\\'")
          .run(like).changes,
      );
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
    return Response.json({ removed });
  } catch (error) {
    return failure(error);
  }
}
