import "server-only";
import {
  Configuration,
  PlaidApi,
  PlaidEnvironments,
  CountryCode,
  Products,
  PersonalFinanceCategoryVersion,
  type Transaction as PlaidTransaction,
} from "plaid";
import { randomBytes } from "node:crypto";
import {
  db,
  environment,
  items,
  protect,
  reveal,
  diagnostic,
  type StoredItem,
} from "./db";
import { collectUpdates } from "./sync-engine";
import type { Account, Transaction } from "./types";
import { canadianBankName, validateRedirect } from "./banks";
import { completedLinkResults } from "./link-recovery";

export class AppError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code = "APP_ERROR",
  ) {
    super(message);
  }
}
export function isConfigured() {
  return Boolean(process.env.PLAID_CLIENT_ID && process.env.PLAID_SECRET);
}
export function client() {
  if (!isConfigured())
    throw new AppError(
      "请先安全配置当前环境的 Plaid 密钥，然后重启应用。",
      503,
      "SETUP_REQUIRED",
    );
  if (
    environment() === "production" &&
    (process.env.ALLOW_REAL_ACCOUNTS !== "true" ||
      process.env.PLAID_TRIAL_CONFIRMED !== "true")
  )
    throw new AppError(
      "真实账户连接尚未启用。请先完成 Sandbox 测试并核验 Trial。",
      403,
      "REAL_ACCOUNTS_LOCKED",
    );
  return new PlaidApi(
    new Configuration({
      basePath: PlaidEnvironments[environment()],
      baseOptions: {
        timeout: 90000,
        headers: {
          "PLAID-CLIENT-ID": process.env.PLAID_CLIENT_ID,
          "PLAID-SECRET": process.env.PLAID_SECRET,
        },
      },
    }),
  );
}
export async function plaidCall<T>(
  operation: () => Promise<{ data: T }>,
): Promise<T> {
  for (let i = 0; i < 3; i++) {
    try {
      const response = await operation();
      const data = response.data as T & { request_id?: string };
      diagnostic(data.request_id);
      return data;
    } catch (error) {
      const e = error as {
        response?: {
          status?: number;
          data?: { error_code?: string; request_id?: string };
        };
      };
      if (e.response?.status === 429 && i < 2) {
        await new Promise((r) =>
          setTimeout(r, 500 * 2 ** i + Math.random() * 200),
        );
        continue;
      }
      const code = e.response?.data?.error_code ?? "CONNECTION_ERROR";
      diagnostic(e.response?.data?.request_id, code);
      throw error;
    }
  }
  throw new AppError("Plaid 请求暂时失败，请稍后重试。", 502);
}
export function safeError(error: unknown) {
  if (error instanceof AppError)
    return { message: error.message, status: error.status, code: error.code };
  const code = (error as { response?: { data?: { error_code?: string } } })
    ?.response?.data?.error_code;
  const messages: Record<string, string> = {
    ITEM_LOGIN_REQUIRED: "银行授权需要更新，请点击「重新授权」。",
    PRODUCT_NOT_READY: "银行正在准备交易记录，请稍后点击同步。",
    INVALID_API_KEYS: "当前环境的 Plaid 密钥无效，请检查本地配置并重启。",
    INVALID_PRODUCT: "当前 Plaid 账户尚未启用所需产品，请检查 Dashboard。",
    ADDITIONAL_CONSENT_REQUIRED: "需要更新银行授权范围，请重新授权。",
    INSTITUTION_DOWN: "银行暂时不可用，稍后可以重新同步。",
    INSTITUTION_NOT_RESPONDING: "银行暂时没有响应，请稍后重试。",
    INVALID_LINK_CUSTOMIZATION: "请先在 Plaid Dashboard 完成数据用途说明设置。",
  };
  return {
    message:
      messages[code ?? ""] ??
      "请求未完成，请稍后重试；密钥和授权令牌不会显示在错误信息中。",
    status: 502,
    code: code && /^[A-Z_]+$/.test(code) ? code : "REQUEST_FAILED",
  };
}
export async function createLink(updateId?: string, origin?: string) {
  const api = client();
  const existing = updateId
    ? items().find((i) => i.id === updateId)
    : undefined;
  if (updateId && !existing) throw new AppError("找不到这个银行连接。", 404);
  if (existing?.status === "ITEM_NOT_FOUND")
    throw new AppError(
      "这个授权已失效，请先在「连接与设置」中断开，再添加银行。",
    );
  const redirect = process.env.PLAID_REDIRECT_URI;
  try {
    validateRedirect(environment(), redirect, origin);
  } catch (error) {
    throw new AppError(
      error instanceof Error ? error.message : "OAuth 配置无效。",
      400,
      "OAUTH_SETUP_REQUIRED",
    );
  }
  const result = await plaidCall(() =>
    api.linkTokenCreate({
      client_name: "Bank Tracker",
      country_codes: [CountryCode.Ca],
      language: "en",
      user: { client_user_id: "bank-tracker-local-user" },
      products: existing ? [] : [Products.Transactions],
      ...(existing
        ? { access_token: reveal(existing.token) }
        : { transactions: { days_requested: 365 } }),
      ...(redirect ? { redirect_uri: redirect } : {}),
    }),
  );
  const sessionId = randomBytes(32).toString("hex");
  db().prepare("DELETE FROM sessions WHERE expires < ?").run(Date.now());
  db()
    .prepare(
      "INSERT INTO sessions(id,token,expires,update_item) VALUES(?,?,?,?)",
    )
    .run(
      sessionId,
      protect(result.link_token),
      Date.parse(result.expiration),
      existing?.id ?? null,
    );
  return { sessionId, linkToken: result.link_token };
}
export function session(sessionId: string | undefined) {
  if (!sessionId) throw new AppError("连接会话已过期，请重新打开 Plaid。");
  const row = db()
    .prepare("SELECT * FROM sessions WHERE id=? AND expires>?")
    .get(sessionId, Date.now()) as
    | {
        id: string;
        token: string;
        expires: number;
        update_item: string | null;
        completed: number;
      }
    | undefined;
  if (!row) throw new AppError("连接会话已过期，请重试。");
  return row;
}
export async function finishLink(
  sessionId: string | undefined,
  body: { publicToken?: string; linkSessionId?: string },
  syncAfterLink = true,
) {
  const current = session(sessionId);
  if (current.completed) return { connected: true };
  const api = client();
  if (current.update_item) {
    db()
      .prepare("UPDATE items SET status=? WHERE id=?")
      .run("healthy", current.update_item);
    db().prepare("UPDATE sessions SET completed=1 WHERE id=?").run(current.id);
    diagnostic(undefined, undefined, body.linkSessionId);
    if (syncAfterLink) await syncItem(current.update_item);
    return { connected: true };
  }
  if (
    typeof body.publicToken !== "string" ||
    body.publicToken.length > 512 ||
    !body.publicToken.startsWith(`public-${environment()}-`)
  )
    throw new AppError("无效的 Plaid 连接结果，请重新连接。");
  const exchanged = await plaidCall(() =>
    api.itemPublicTokenExchange({ public_token: body.publicToken! }),
  );
  // Commit the secret immediately, before any network-dependent account/history fetch.
  const existing = items().find((i) => i.id === exchanged.item_id);
  if (!existing) {
    try {
      db()
        .prepare(
          "INSERT INTO items(id,institution_id,institution,token) VALUES(?,?,?,?)",
        )
        .run(
          exchanged.item_id,
          `pending-${exchanged.item_id}`,
          "正在验证银行",
          protect(exchanged.access_token),
        );
    } catch {
      throw new AppError("未能保存银行授权，请重试本次连接。", 500);
    }
  }
  const item = await plaidCall(() =>
    api.itemGet({ access_token: exchanged.access_token }),
  );
  const institutionId = item.item.institution_id;
  if (!institutionId) throw new AppError("无法验证银行，请重试同步。");
  const { institution } = await plaidCall(() =>
    api.institutionsGetById({
      institution_id: institutionId,
      country_codes: [CountryCode.Ca],
      options: { include_optional_metadata: true },
    }),
  );
  const bank = canadianBankName(institution);
  const duplicate = items().find(
    (i) => i.institutionId === institutionId && i.id !== exchanged.item_id,
  );
  if (!bank || duplicate) {
    await plaidCall(() =>
      api.itemRemove({ access_token: exchanged.access_token }),
    );
    db().prepare("DELETE FROM items WHERE id=?").run(exchanged.item_id);
    throw new AppError(
      duplicate
        ? "该银行已连接，请使用现有账户，避免重复导入。"
        : "目前仅支持加拿大的银行。请重新选择银行。",
    );
  }
  db()
    .prepare(
      "UPDATE items SET institution_id=?,institution=?,status=? WHERE id=?",
    )
    .run(institutionId, bank, "healthy", exchanged.item_id);
  db().prepare("UPDATE sessions SET completed=1 WHERE id=?").run(current.id);
  diagnostic(undefined, undefined, body.linkSessionId);
  try {
    if (syncAfterLink) await syncItem(exchanged.item_id);
  } catch {
    /* persisted Item remains available for retry */
  }
  return { connected: true };
}
function normalized(t: PlaidTransaction): Transaction {
  return {
    id: t.transaction_id,
    accountId: t.account_id,
    date: t.date,
    name: t.merchant_name || t.original_description || t.name || "交易",
    amount: t.amount,
    currency: t.iso_currency_code || t.unofficial_currency_code || "UNKNOWN",
    pending: t.pending,
    pendingId: t.pending_transaction_id,
    primary: t.personal_finance_category?.primary ?? null,
    detailed: t.personal_finance_category?.detailed ?? null,
    confidence: t.personal_finance_category?.confidence_level ?? null,
    categoryOverride: null,
    treatment: "auto",
  };
}
const active = new Map<string, Promise<void>>();
export function syncItem(id: string): Promise<void> {
  const running = active.get(id);
  if (running) return running;
  const task = performSync(id).finally(() => active.delete(id));
  active.set(id, task);
  return task;
}
async function performSync(id: string) {
  const stored = items().find((i) => i.id === id);
  if (!stored) throw new AppError("银行连接不存在。", 404);
  if (stored.institutionId.startsWith("pending-"))
    throw new AppError("上次授权未完成验证，请重新完成银行连接。");
  const api = client(),
    access_token = reveal(stored.token);
  try {
    const result = await collectUpdates(stored.cursor, (cursor) =>
      plaidCall(() =>
        api.transactionsSync({
          access_token,
          ...(cursor ? { cursor } : {}),
          count: 500,
          options: {
            personal_finance_category_version:
              PersonalFinanceCategoryVersion.V2,
            include_original_description: true,
          },
        }),
      ),
    );
    const accountResponse = await plaidCall(() =>
      api.accountsGet({ access_token }),
    );
    const now = new Date().toISOString();
    const database = db();
    database.exec("BEGIN IMMEDIATE");
    try {
      const actual = database
        .prepare("SELECT cursor FROM items WHERE id=?")
        .get(id) as { cursor: string | null } | undefined;
      if (!actual || actual.cursor !== stored.cursor)
        throw new AppError("同步状态已更新，请重试。", 409);
      const upsert = database.prepare(
        "INSERT INTO transactions(id,item_id,payload) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
      );
      // Apply all upserts before removals, so pending edits can migrate even across pages.
      const updates = result.pages.flatMap((p) => [...p.added, ...p.modified]);
      for (const t of updates) {
        if (t.pending_transaction_id) {
          database
            .prepare(
              "INSERT OR IGNORE INTO overrides(id,category,treatment) SELECT ?,category,treatment FROM overrides WHERE id=?",
            )
            .run(t.transaction_id, t.pending_transaction_id);
          database
            .prepare("DELETE FROM transactions WHERE id=?")
            .run(t.pending_transaction_id);
        }
        upsert.run(t.transaction_id, id, JSON.stringify(normalized(t)));
      }
      for (const t of updates)
        if (t.pending_transaction_id)
          database
            .prepare("DELETE FROM transactions WHERE id=? AND item_id=?")
            .run(t.pending_transaction_id, id);
      for (const page of result.pages)
        for (const t of page.removed)
          database
            .prepare("DELETE FROM transactions WHERE id=? AND item_id=?")
            .run(t.transaction_id, id);
      database.prepare("DELETE FROM accounts WHERE item_id=?").run(id);
      for (const a of accountResponse.accounts) {
        const account: Account = {
          id: a.account_id,
          itemId: id,
          institution: stored.institution,
          name: a.official_name || a.name,
          mask: a.mask,
          type: a.type,
          currency:
            a.balances.iso_currency_code ||
            a.balances.unofficial_currency_code ||
            "UNKNOWN",
          current: a.balances.current,
          available: a.balances.available,
          updatedAt: now,
        };
        database
          .prepare("INSERT INTO accounts(id,item_id,payload) VALUES(?,?,?)")
          .run(a.account_id, id, JSON.stringify(account));
      }
      database
        .prepare(
          "UPDATE items SET cursor=?,last_synced=?,status=?,history_status=? WHERE id=?",
        )
        .run(result.cursor, now, "healthy", result.historyStatus, id);
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  } catch (error) {
    const safe = safeError(error);
    db().prepare("UPDATE items SET status=? WHERE id=?").run(safe.code, id);
    throw error;
  }
}
let recoveryInProgress: Promise<
  { ok: boolean; message?: string; code?: string }[]
> | null = null;
async function recoverPendingLinks() {
  if (recoveryInProgress) return recoveryInProgress;
  recoveryInProgress = (async () => {
    const pending = db()
      .prepare(
        "SELECT id,token FROM sessions WHERE completed=0 AND update_item IS NULL AND expires>?",
      )
      .all(Date.now()) as { id: string; token: string }[];
    const failures: { ok: boolean; message?: string; code?: string }[] = [];
    for (const local of pending) {
      try {
        const response = await plaidCall(() =>
          client().linkTokenGet({ link_token: reveal(local.token) }),
        );
        const completed = completedLinkResults(response.link_sessions ?? []);
        if (completed.length) await finishLink(local.id, completed[0], false);
      } catch (error) {
        failures.push({
          ok: false,
          message: "恢复授权结果暂时失败，请稍后再次点击同步。",
          code: safeError(error).code,
        });
      }
    }
    return failures;
  })().finally(() => {
    recoveryInProgress = null;
  });
  return recoveryInProgress;
}
export async function syncAll() {
  // Explicit user-triggered recovery; no polling and no new bank consent is initiated.
  const recovered = await recoverPendingLinks();
  const synced = await Promise.all(
    items().map(async (item: StoredItem) => {
      try {
        await syncItem(item.id);
        return { id: item.id, ok: true };
      } catch (error) {
        return { id: item.id, ok: false, ...safeError(error) };
      }
    }),
  );
  return [...recovered, ...synced];
}
