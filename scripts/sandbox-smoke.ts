import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());
async function main() {
  const { CountryCode, Products } = await import("plaid");
  const { client, createLink, finishLink, syncAll, safeError, plaidCall } =
    await import("../lib/plaid");
  const { dataSet, environment, items } = await import("../lib/db");
  if (environment() !== "sandbox")
    throw new Error("此测试仅允许运行于 Sandbox。");
  try {
    const api = client();
    const found = await plaidCall(() =>
      api.institutionsSearch({
        query: "CIBC",
        country_codes: [CountryCode.Ca],
        products: [Products.Transactions],
      }),
    );
    const cibc = found.institutions.find((i) => i.name === "CIBC");
    if (!cibc) throw new Error("Sandbox 未返回 CIBC。");
    if (!items().some((i) => i.institutionId === cibc.institution_id)) {
      const session = await createLink();
      const sandbox = await plaidCall(() =>
        api.sandboxPublicTokenCreate({
          institution_id: cibc.institution_id,
          initial_products: [Products.Transactions],
          options: {
            override_username: "user_transactions_dynamic",
            override_password: "pass_good",
          },
        }),
      );
      await finishLink(session.sessionId, {
        publicToken: sandbox.public_token,
        linkSessionId: "sandbox-backend-smoke",
      });
    }
    const before = dataSet().transactions.length;
    const outcomes = await syncAll();
    const after = dataSet();
    console.log(
      JSON.stringify(
        {
          environment: "sandbox",
          banks: after.items.map((i) => ({
            bank: i.institution,
            status: i.status,
            history: i.historyStatus,
          })),
          transactionCount: after.transactions.length,
          beforeRepeatSync: before,
          repeatSyncAdded: after.transactions.length - before,
          accounts: after.accounts.length,
          outcomes: outcomes.map((o) => ({ ok: o.ok })),
        },
        null,
        2,
      ),
    );
  } catch (error) {
    console.error(safeError(error).message);
    process.exitCode = 1;
  }
}
void main();
