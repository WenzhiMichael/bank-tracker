import type {
  Category,
  ClassifiedTransaction,
  Dashboard,
  DataSet,
  Transaction,
} from "./types";

export const categories: Category[] = [
  "餐饮",
  "食品杂货",
  "购物",
  "交通",
  "住房",
  "账单",
  "娱乐",
  "健康",
  "旅行",
  "教育",
  "个人护理",
  "服务",
  "其他",
  "待分类",
];
export const incomeCategories: Category[] = [
  "工资",
  "家人转账",
  "借款",
  "其他收入",
];
const primaryCategories: Record<string, Category> = {
  FOOD_AND_DRINK: "餐饮",
  GENERAL_MERCHANDISE: "购物",
  TRANSPORTATION: "交通",
  RENT_AND_UTILITIES: "账单",
  ENTERTAINMENT: "娱乐",
  MEDICAL: "健康",
  TRAVEL: "旅行",
  PERSONAL_CARE: "个人护理",
  GENERAL_SERVICES: "服务",
  HOME_IMPROVEMENT: "住房",
  GOVERNMENT_AND_NON_PROFIT: "其他",
  BANK_FEES: "账单",
  LOAN_PAYMENTS: "账单",
};

export function classify(t: Transaction): ClassifiedTransaction {
  const highConfidence = ["HIGH", "VERY_HIGH"].includes(t.confidence ?? "");
  let category: Category =
    t.categoryOverride ??
    (highConfidence
      ? (primaryCategories[t.primary ?? ""] ?? "其他")
      : "待分类");
  if (
    !t.categoryOverride &&
    highConfidence &&
    t.detailed?.includes("GROCERIES")
  )
    category = "食品杂货";
  if (!t.categoryOverride && highConfidence && t.detailed?.includes("RENT"))
    category = "住房";
  if (
    !t.categoryOverride &&
    highConfidence &&
    t.detailed?.includes("EDUCATION")
  )
    category = "教育";
  const text = t.name.toUpperCase();
  const cardPayment =
    t.detailed === "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" ||
    /(?:CREDIT\s*CARD|VISA|MASTERCARD)\s*(?:[\d*•]{1,8}\s*)?(?:PAYMENT|PMT)|PAYMENT[\s-]*(?:THANK(?:\s*YOU)?|RECEIVED)\b|(?:PAYMENT|PMT)\s*TO\s*(?:VISA|MASTERCARD)|AUTOMATIC PYMT RECEIVED|TRSF FROM\/DE ACCT|\bTF \d{10,}|BILL PAYMENT, (?:M\/C|MASTERCARD|VISA)/.test(
      text,
    );
  const internalTransfer =
    t.detailed?.includes("ACCOUNT_TRANSFER") ||
    /\b(?:INTERNAL TRANSFER|TRANSFER (?:TO|FROM) (?:SAVINGS|CHEQUING|CHECKING|MY ACCOUNT|OWN ACCOUNT))\b/.test(
      text,
    ) ||
    // Moving money into or out of your own GIC / TFSA / investment account.
    /\b(?:GIC|TFSA|BMOII|INVESTMENT (?:PURCHASE|REDEMPTION)|INV\/PLA)\b/.test(
      text,
    );
  // Cheques deposited by phone are income; an "Error Correction" row reverses one.
  const chequeDeposit = /MOBILE CHEQUE DEPOSIT/.test(text);
  // Everything else that lands in your accounts is income; refunds stay as negative spending.
  let excludedReason: string | null = null;
  if (t.treatment === "transfer") excludedReason = "已标记为转账";
  else if (t.treatment === "income") excludedReason = "收入";
  else if (t.treatment === "auto") {
    if (cardPayment) excludedReason = "信用卡还款";
    else if (internalTransfer) excludedReason = "内部转账";
    else if (
      chequeDeposit ||
      t.primary === "INCOME" ||
      (t.amount < 0 &&
        ["TRANSFER_IN", "TRANSFER_OUT", "LOAN_DISBURSEMENTS"].includes(
          t.primary ?? "",
        ))
    )
      excludedReason = "收入";
  }
  if (excludedReason === "收入") {
    const guess: Category =
      /PAYROLL|PAY\/PAY/.test(text) || t.primary === "INCOME"
        ? "工资"
        : t.primary === "LOAN_DISBURSEMENTS"
          ? "借款"
          : "其他收入";
    const chosen =
      t.categoryOverride && incomeCategories.includes(t.categoryOverride)
        ? t.categoryOverride
        : null;
    return {
      ...t,
      category: chosen ?? guess,
      excludedReason,
      isExpense: false,
      // Unlabelled deposits (e-Transfers, wires, cheques, cash) wait for you to say where they came from.
      needsReview: !chosen && guess === "其他收入",
    };
  }
  return {
    ...t,
    category,
    excludedReason,
    isExpense: excludedReason === null,
    needsReview:
      !t.categoryOverride &&
      (!highConfidence ||
        (t.primary?.startsWith("TRANSFER") === true && !excludedReason)),
  };
}

function sum(values: number[]) {
  return values.reduce((s, n) => s + Math.round(n * 100), 0) / 100;
}
export function monthInToronto(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "2-digit",
  })
    .format(date)
    .slice(0, 7);
}
export function buildDashboard(
  data: DataSet,
  month: string,
  accountId = "",
  currency = "CAD",
  mode: Dashboard["mode"] = "demo",
  configured = false,
): Dashboard {
  const classified = data.transactions.map(classify);
  const matches = (t: ClassifiedTransaction) =>
    t.currency === currency && (!accountId || t.accountId === accountId);
  const all = classified.filter(matches);
  // "all" covers every month on record.
  const whole = month === "all";
  const rows = all
    .filter((t) => whole || t.date.startsWith(month))
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  const posted = rows.filter((t) => t.isExpense && !t.pending);
  // Income is money marked as earnings (pay, contract work); other money coming in is shown apart.
  const earned = (t: ClassifiedTransaction) =>
    t.excludedReason === "收入" && !t.pending;
  const incomeOf = (list: ClassifiedTransaction[]) =>
    0 - sum(list.filter(earned).map((t) => t.amount));
  const incomeGrouped = new Map<Category, number>();
  for (const t of rows.filter(earned))
    incomeGrouped.set(
      t.category,
      (incomeGrouped.get(t.category) ?? 0) - Math.round(t.amount * 100),
    );
  const grouped = new Map<Category, number>();
  for (const t of posted)
    grouped.set(
      t.category,
      (grouped.get(t.category) ?? 0) + Math.round(t.amount * 100),
    );
  const months = [
    ...new Set([
      monthInToronto(),
      ...(whole ? [] : [month]),
      ...data.transactions.map((t) => t.date.slice(0, 7)),
    ]),
  ]
    .sort()
    .reverse();
  const focus = whole ? monthInToronto() : month;
  const accountRows = data.accounts.filter(
    (a) => a.currency === currency && (!accountId || a.id === accountId),
  );
  // Every month from the earliest record to the latest of today / the selection, so earlier history stays reachable.
  const dataMonths = all.map((t) => t.date.slice(0, 7)).sort();
  const last = [monthInToronto(), focus, dataMonths.at(-1) ?? focus]
    .sort()
    .at(-1)!;
  const end = new Date(`${last}-01T12:00:00Z`);
  const first = [dataMonths[0] ?? focus, focus].sort()[0];
  const span =
    (end.getUTCFullYear() - Number(first.slice(0, 4))) * 12 +
    end.getUTCMonth() +
    1 -
    Number(first.slice(5));
  const count = Math.max(6, span + 1);
  const trend = Array.from({ length: count }, (_, i) => {
    const d = new Date(end);
    d.setUTCMonth(d.getUTCMonth() - (count - 1) + i);
    const m = d.toISOString().slice(0, 7);
    return {
      month: m,
      amount: sum(
        all
          .filter((t) => t.date.startsWith(m) && t.isExpense && !t.pending)
          .map((t) => t.amount),
      ),
      income: incomeOf(all.filter((t) => t.date.startsWith(m))),
    };
  });
  return {
    mode,
    month,
    months,
    configured,
    accounts: data.accounts,
    items: data.items,
    transactions: rows,
    spending: sum(posted.map((t) => t.amount)),
    grossSpending: sum(posted.filter((t) => t.amount > 0).map((t) => t.amount)),
    refunds: -sum(posted.filter((t) => t.amount < 0).map((t) => t.amount)),
    income: incomeOf(rows),
    incomeCount: rows.filter(earned).length,
    incomeCategories: [...incomeGrouped]
      .map(([name, amount]) => ({ name, amount: amount / 100 }))
      .sort((a, b) => b.amount - a.amount),
    pending: sum(
      rows.filter((t) => t.isExpense && t.pending).map((t) => t.amount),
    ),
    excluded: rows.filter((t) => t.excludedReason !== null).length,
    reviewCount: rows.filter((t) => t.needsReview).length,
    categories: [...grouped]
      .map(([name, amount]) => ({ name, amount: amount / 100 }))
      .sort((a, b) => b.amount - a.amount),
    trend,
    cashBalance: sum(
      accountRows
        .filter((a) => a.type === "depository")
        .map((a) => a.current ?? 0),
    ),
    cardBalance: sum(
      accountRows.filter((a) => a.type === "credit").map((a) => a.current ?? 0),
    ),
    accountId,
    currency,
    currencies: [
      ...new Set([
        "CAD",
        ...data.accounts.map((a) => a.currency),
        ...data.transactions.map((t) => t.currency),
      ]),
    ].sort(),
  };
}
