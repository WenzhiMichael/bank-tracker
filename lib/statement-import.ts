import { createHash } from "node:crypto";
import type { Account, Transaction } from "./types";
import {
  parseStatementCsv,
  parseStatementLines,
  type AccountKind,
  type ParsedStatement,
  type StatementRow,
} from "./statements";

export type ImportFile = { name: string; bytes: Uint8Array };
export type PreviewRow = StatementRow & {
  id: string;
  file: string;
  status: "new" | "duplicate";
};
export type ImportPlan = {
  account: Account;
  files: { name: string; format: string; count: number; warnings: string[] }[];
  rows: PreviewRow[];
  transactions: Transaction[];
};

export const importPrefix = "imp_";
export const isImported = (id: string) => id.startsWith(importPrefix);

const kindOf = (a: Account): AccountKind =>
  a.type === "credit"
    ? "credit"
    : a.type === "depository"
      ? "depository"
      : "other";

/** Group PDF text items into lines by their vertical position. */
export async function pdfLines(bytes: Uint8Array) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await getDocument({
    data: bytes,
    isEvalSupported: false,
    useSystemFonts: false,
    disableFontFace: true,
  }).promise;
  const lines: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const content = await (await pdf.getPage(p)).getTextContent();
    const rows = new Map<number, { x: number; text: string }[]>();
    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const y = Math.round(item.transform[5] / 2) * 2;
      rows.set(y, [
        ...(rows.get(y) ?? []),
        { x: item.transform[4], text: item.str },
      ]);
    }
    for (const y of [...rows.keys()].sort((a, b) => b - a))
      lines.push(
        rows
          .get(y)!
          .sort((a, b) => a.x - b.x)
          .map((i) => i.text)
          .join(" "),
      );
  }
  await pdf.destroy();
  return lines;
}

export async function parseFile(file: ImportFile, kind: AccountKind) {
  const isPdf =
    /\.pdf$/i.test(file.name) ||
    Buffer.from(file.bytes.slice(0, 5)).toString() === "%PDF-";
  if (isPdf) return parseStatementLines(await pdfLines(file.bytes), kind);
  return parseStatementCsv(new TextDecoder("utf-8").decode(file.bytes));
}

// Merchant key used to borrow categories Plaid already assigned to the same merchant.
function merchantKeys(name: string) {
  const words = name
    .toUpperCase()
    .replace(/[^A-Z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1);
  return [words.slice(0, 2).join(" "), words[0] ?? ""].filter(
    (k, i) => k && (i === 0 || k.length >= 4),
  );
}
type Learned = Pick<Transaction, "primary" | "detailed">;
export function learnCategories(existing: Transaction[]) {
  const votes = new Map<string, Map<string, { n: number; value: Learned }>>();
  for (const t of existing) {
    if (isImported(t.id) || !t.primary) continue;
    if (!["HIGH", "VERY_HIGH"].includes(t.confidence ?? "")) continue;
    for (const key of merchantKeys(t.name)) {
      const bucket = votes.get(key) ?? new Map();
      const id = `${t.primary}|${t.detailed}`;
      const vote = bucket.get(id) ?? {
        n: 0,
        value: { primary: t.primary, detailed: t.detailed },
      };
      vote.n++;
      bucket.set(id, vote);
      votes.set(key, bucket);
    }
  }
  const learned = new Map<string, Learned>();
  for (const [key, bucket] of votes)
    learned.set(key, [...bucket.values()].sort((a, b) => b.n - a.n)[0].value);
  return (name: string) =>
    merchantKeys(name)
      .map((k) => learned.get(k))
      .find(Boolean);
}

// Paying a card from another account, or the card receiving it: kept, but never counted as spending.
const cardPayment =
  /AUTOMATIC PYMT RECEIVED|PAYMENT RECEIVED|PAYMENT[\s-]*THANK YOU|PAIEMENT MERCI|BMO PAYMENT|CPD MSP|MASTERCARD PAYMENT|TRSF FROM\/DE ACCT|\bTF \d{10,}|BILL PAYMENT, (?:M\/C|MASTERCARD|VISA)/i;
const payroll = /PAY\/PAY|PAYROLL/i;
const tuition = /TUITION/i;
function labelFor(
  description: string,
  amount: number,
  kind: AccountKind,
  lookup: ReturnType<typeof learnCategories>,
): Pick<Transaction, "primary" | "detailed" | "confidence"> {
  if (cardPayment.test(description))
    return {
      primary: "LOAN_PAYMENTS",
      detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT",
      confidence: "HIGH",
    };
  if (amount < 0 && kind === "depository" && payroll.test(description))
    return {
      primary: "INCOME",
      detailed: "INCOME_WAGES",
      confidence: "MEDIUM",
    };
  if (amount > 0 && tuition.test(description))
    return {
      primary: "GENERAL_SERVICES",
      detailed: "GENERAL_SERVICES_EDUCATION",
      confidence: "HIGH",
    };
  // Borrowed from Plaid's own high-confidence label for this merchant.
  const learned = lookup(description);
  if (learned) return { ...learned, confidence: "HIGH" };
  if (amount < 0 && kind === "depository")
    return { primary: "TRANSFER_IN", detailed: null, confidence: "LOW" };
  return { primary: null, detailed: null, confidence: null };
}
const cents = (n: number) => Math.round(n * 100);
const dayDiff = (a: string, b: string) =>
  Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
// Banks sync the posting date, statements show the purchase date; they can be a week apart.
const matchWindow = 7;
function closest<T extends { date: string }>(list: T[], date: string) {
  return list
    .filter((t) => dayDiff(t.date, date) <= matchWindow)
    .sort((a, b) => dayDiff(a.date, date) - dayDiff(b.date, date))[0];
}

export function planImport(
  parsed: { name: string; statement: ParsedStatement }[],
  account: Account,
  existing: Transaction[],
  flip: boolean,
): Omit<ImportPlan, "files"> {
  const kind = kindOf(account);
  const lookup = learnCategories(existing);
  // Bank already holds these; each existing transaction can absorb one imported row.
  const pool = existing.filter((t) => t.accountId === account.id && !t.pending);
  const used = new Set<string>();
  const seen = new Set<string>();
  // The same transaction can appear in two overlapping files (a CSV and a PDF of the same month).
  const added: { file: string; date: string; cents: number; used: boolean }[] =
    [];
  const rows: PreviewRow[] = [];
  const transactions: Transaction[] = [];
  for (const { name, statement } of parsed) {
    const occurrences = new Map<string, number>();
    for (const r of statement.rows) {
      let amount = r.amount;
      // A bare signed amount on a bank account usually shows withdrawals as negative.
      if (statement.signedByAccount && kind !== "credit") amount = -amount;
      if (flip) amount = -amount;
      const base = `${account.id}|${r.date}|${cents(amount)}|${r.description.toUpperCase()}`;
      const n = (occurrences.get(base) ?? 0) + 1;
      occurrences.set(base, n);
      const id =
        importPrefix +
        createHash("sha256").update(`${base}|${n}`).digest("hex").slice(0, 24);
      const match = closest(
        pool.filter(
          (t) =>
            !used.has(t.id) &&
            cents(t.amount) === cents(amount) &&
            // Earlier imports carry statement dates, so only an exact date is the same row.
            (!isImported(t.id) || t.date === r.date),
        ),
        r.date,
      );
      // Across your own files the same transaction keeps its date; nearby look-alikes are real.
      const twin = match
        ? undefined
        : added.find(
            (a) =>
              !a.used &&
              a.file !== name &&
              a.cents === cents(amount) &&
              a.date === r.date,
          );
      const duplicate = !!match || !!twin || seen.has(id);
      if (match) used.add(match.id);
      if (twin) twin.used = true;
      seen.add(id);
      rows.push({
        ...r,
        amount,
        id,
        file: name,
        status: duplicate ? "duplicate" : "new",
      });
      if (duplicate) continue;
      added.push({
        file: name,
        date: r.date,
        cents: cents(amount),
        used: false,
      });
      const label = labelFor(r.description, amount, kind, lookup);
      transactions.push({
        id,
        accountId: account.id,
        date: r.date,
        name: r.description || "交易",
        amount,
        currency: account.currency,
        pending: false,
        pendingId: null,
        ...label,
        categoryOverride: null,
        treatment: "auto",
        source: "import",
      });
    }
  }
  return { account, rows, transactions };
}
