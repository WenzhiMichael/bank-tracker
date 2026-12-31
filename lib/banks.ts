/**
 * Display name for a Canadian bank connected through Plaid, or null for other countries.
 * Any Canadian institution with Transactions support can be connected.
 */
export function canadianBankName(institution: {
  name: string;
  country_codes: readonly string[];
}): string | null {
  if (!institution.country_codes.includes("CA")) return null;
  const name = institution.name.trim();
  if (/^(?:BMO(?: Bank of Montreal)?|Bank of Montreal)$/i.test(name))
    return "BMO";
  return name || null;
}

// A desktop Link session uses the bank's secure popup when no redirect is configured.
// If a redirect IS supplied, Production still requires HTTPS and an exact origin.
export function validateRedirect(
  environment: "sandbox" | "production",
  redirect: string | undefined,
  origin?: string,
) {
  if (!redirect) return;
  const uri = new URL(redirect);
  if (uri.search || uri.hash)
    throw new Error("OAuth 回调地址不能包含查询参数或片段。");
  if (environment === "production" && uri.protocol !== "https:")
    throw new Error("已配置的真实银行 OAuth 回调必须使用 HTTPS。");
  if (origin && uri.origin !== origin)
    throw new Error("当前账本网址与已配置的 OAuth 回调地址不一致。");
}
