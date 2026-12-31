// Parse bank statement exports (CSV, or text lines pulled from a PDF) into plain rows.
// Amounts follow Plaid's convention: positive = money out, negative = money in.

export type StatementRow = {
  date: string;
  description: string;
  amount: number;
};
export type ParsedStatement = {
  format: string;
  rows: StatementRow[];
  mask: string | null;
  // True when the file gave a signed amount with no debit/credit hint, so the sign depends on the account type.
  signedByAccount: boolean;
  warnings: string[];
};
export type AccountKind = "credit" | "depository" | "other";

const months: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  nov: 11,
  dec: 12,
  janv: 1,
  févr: 2,
  fevr: 2,
  mars: 3,
  avr: 4,
  mai: 5,
  juin: 6,
  juil: 7,
  août: 8,
  aout: 8,
  déc: 12,
};
const pad = (n: number) => String(n).padStart(2, "0");
function iso(y: number, m: number, d: number) {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}
// Accepts abbreviations and full names ("Feb", "February", "févr.", "février").
function monthNumber(word: string) {
  const w = word.toLowerCase().replace(/\.$/, "");
  return months[w] ?? months[w.slice(0, 4)] ?? months[w.slice(0, 3)] ?? null;
}

/** Parse a date that carries its own year. */
export function parseDate(raw: string): string | null {
  const s = raw.trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  // Day-first only when the first number cannot be a month.
  if (m)
    return +m[1] > 12 ? iso(+m[3], +m[2], +m[1]) : iso(+m[3], +m[1], +m[2]);
  m = s.match(/^([A-Za-zéûè]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m && monthNumber(m[1])) return iso(+m[3], monthNumber(m[1])!, +m[2]);
  m = s.match(/^(\d{1,2})\s+([A-Za-zéûè]{3,9})\.?,?\s+(\d{4})$/);
  if (m && monthNumber(m[2])) return iso(+m[3], monthNumber(m[2])!, +m[1]);
  return null;
}

/** Parse "1,234.56", "$12.00", "(12.00)", "12.00-", "12.00 CR". Negative means a credit marker was present. */
export function parseAmount(raw: string): number | null {
  let s = raw.trim().replace(/\s+/g, "");
  if (!s) return null;
  let negative = false;
  if (/DR$/i.test(s)) s = s.slice(0, -2);
  if (/CR$/i.test(s)) {
    negative = true;
    s = s.slice(0, -2);
  }
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (s.endsWith("-")) {
    negative = true;
    s = s.slice(0, -1);
  }
  if (s.startsWith("-")) {
    negative = !negative;
    s = s.slice(1);
  }
  s = s.replace(/^\+/, "").replace(/^\$/, "").replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const value = Math.round(Number(s) * 100) / 100;
  return negative ? -value : value;
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows
    .map((r) => r.map((c) => c.trim()))
    .filter((r) => r.some((c) => c !== ""));
}

const lastFour = (s: string) => s.match(/(\d{4})\D*$/)?.[1] ?? null;
const cleanDescription = (s: string) => s.replace(/\s+/g, " ").trim();

export function parseStatementCsv(text: string): ParsedStatement {
  const table = parseCsv(text);
  const warnings: string[] = [];
  const headerIndex = table
    .slice(0, 15)
    .findIndex(
      (r) =>
        r.some((c) => /date|日期/i.test(c)) &&
        r.some((c) => /amount|debit|credit|withdraw|deposit|金额/i.test(c)),
    );
  const rows: StatementRow[] = [];
  let mask: string | null = null,
    signedByAccount = false,
    format: string;
  if (headerIndex >= 0) {
    const header = table[headerIndex].map((h) => h.toLowerCase());
    const find = (re: RegExp, skip: number[] = []) =>
      header.findIndex((h, i) => re.test(h) && !skip.includes(i));
    const type = find(/transaction type|^type$/);
    const date =
      find(/transaction date|date of transaction/) >= 0
        ? find(/transaction date|date of transaction/)
        : find(/date|日期/);
    const desc = find(
      /description|merchant|payee|details|memo|narrative|name|说明|描述/,
    );
    const debit = find(/debit|withdraw|money out|paid out|支出/, [type]);
    const credit = find(/credit|deposit|money in|paid in|收入/, [type]);
    const amount = find(/amount|金额/, [debit, credit]);
    const card = find(/card/);
    format = header.includes("first bank card")
      ? "BMO 银行账户 CSV"
      : header.some((h) => h.includes("item #"))
        ? "BMO 信用卡 CSV"
        : "通用 CSV";
    if (date < 0 || (amount < 0 && debit < 0 && credit < 0))
      throw new Error("没有找到日期或金额列。");
    for (const r of table.slice(headerIndex + 1)) {
      const d = parseDate(r[date] ?? "");
      if (!d) continue;
      let value: number | null = null;
      if (debit >= 0 || credit >= 0) {
        const out = parseAmount(r[debit] ?? "") ?? 0,
          into = parseAmount(r[credit] ?? "") ?? 0;
        if (!(r[debit] ?? "").trim() && !(r[credit] ?? "").trim()) continue;
        value = Math.abs(out) - Math.abs(into);
      } else {
        const raw = parseAmount(r[amount] ?? "");
        if (raw === null) continue;
        const kind = (r[type] ?? "").toUpperCase();
        if (kind.includes("DEBIT")) value = Math.abs(raw);
        else if (kind.includes("CREDIT")) value = -Math.abs(raw);
        else {
          value = raw;
          signedByAccount = true;
        }
      }
      if (card >= 0 && !mask) mask = lastFour(r[card] ?? "");
      rows.push({
        date: d,
        description: cleanDescription(desc >= 0 ? (r[desc] ?? "") : "交易"),
        amount: Math.round(value * 100) / 100,
      });
    }
  } else {
    // CIBC exports have no header: date, description, debit, credit[, card number].
    format = "CIBC CSV";
    for (const r of table) {
      const d = parseDate(r[0] ?? "");
      if (!d || r.length < 4) continue;
      const out = parseAmount(r[2] ?? ""),
        into = parseAmount(r[3] ?? "");
      if (out === null && into === null) continue;
      if (r[4] && !mask) mask = lastFour(r[4]);
      rows.push({
        date: d,
        description: cleanDescription(r[1] ?? ""),
        amount:
          Math.round((Math.abs(out ?? 0) - Math.abs(into ?? 0)) * 100) / 100,
      });
    }
    if (!rows.length) throw new Error("无法识别这个 CSV 的格式。");
  }
  if (!rows.length) warnings.push("文件里没有找到交易。");
  return { format, rows, mask, signedByAccount, warnings };
}

// ---- PDF statements -------------------------------------------------------

const DATE = String.raw`(?:[A-Za-zéû]{3,5}\.?\s?\d{1,2}|\d{1,2}\s[A-Za-zéû]{3,5}\.?|\d{1,2}/\d{1,2})`;
const AMOUNT = String.raw`(?:\(?-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\)?-?(?:\s?(?:CR|DR))?)`;
const rowPattern = new RegExp(
  String.raw`^(${DATE})\s+(?:(${DATE})\s+)?(.+?)\s+(${AMOUNT})(?:\s+(${AMOUNT}))?$`,
  "i",
);
const fullDatePattern =
  /([A-Za-zéû]{3,9}\.?\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+[A-Za-zéû]{3,9}\.?,?\s+\d{4})/g;
// Summary rows, matched at the start so merchants like "COSTCO *ANNUAL RENEWAL" stay in.
const skipLine =
  /^(?:opening balance|closing balance|closing totals|balance forward|previous (?:statement )?balance|new balance|minimum payment|credit limit|available credit|total|subtotal|solde|interest rate|annual interest|page \d)/i;
const creditWords =
  /payment thank you|paiement merci|refund|rembours|deposit|dépôt|payroll|e-?transfer (?:received|recvd)|etrnsfr ad recvd|received|credit memo|reversal/i;
// Lines that end a transaction instead of continuing it: page furniture and section headings.
const continuationStop =
  /page \d|continued|total|balance|subtotal|\bof \d|^your |\b(?:payments|credits|charges|purchases|interest|deposits|withdrawals)\b/i;
// CIBC appends its own spend category to each card line; drop it from the merchant name.
const cibcCategories =
  /\s+(?:Restaurants|Retail and Grocery|Transportation|Personal and Household Expenses|Home and Office Improvement|Hotel, Entertainment and Recreation|Health and Education|Professional and Financial Services|Foreign Currency Transactions|Other Transactions)$/i;

function shortDate(raw: string, endYear: number, endMonth: number) {
  const s = raw.replace(/\./g, "").trim();
  let month: number | null = null,
    day: number | null = null;
  let m = s.match(/^([A-Za-zéû]{3,5})\s?(\d{1,2})$/);
  if (m) [month, day] = [monthNumber(m[1]), +m[2]];
  m = s.match(/^(\d{1,2})\s([A-Za-zéû]{3,5})$/);
  if (m) [month, day] = [monthNumber(m[2]), +m[1]];
  m = s.match(/^(\d{1,2})\/(\d{1,2})$/);
  if (m) [month, day] = [+m[1], +m[2]];
  if (!month || !day) return null;
  // Statements can span a new year: months after the period end belong to the year before.
  return iso(month > endMonth ? endYear - 1 : endYear, month, day);
}

export function parseStatementLines(
  lines: string[],
  kind: AccountKind,
): ParsedStatement {
  const warnings: string[] = [];
  const text = lines.join("\n");
  const fullDates = [...text.matchAll(fullDatePattern)]
    .map((m) => parseDate(m[1].replace(/\s+/g, " ")))
    .filter((d): d is string => !!d)
    .sort();
  const end = fullDates.at(-1);
  if (!end)
    warnings.push("没有在对账单上找到带年份的日期，已按今年推算，请核对日期。");
  const endYear = end ? +end.slice(0, 4) : new Date().getFullYear();
  const endMonth = end ? +end.slice(5, 7) : 12;
  const rows: StatementRow[] = [];
  let balance: number | null = null,
    section: "in" | "out" | null = null,
    unsure = 0;
  // The row just added, so a wrapped second line (BMO puts the merchant there) can join it.
  let last: { row: StatementRow; generic: boolean } | null = null;
  for (const rawLine of lines) {
    // CIBC prints a scan barcode ("*0000000000*") and a bonus-reward mark ("Ý") inside some rows.
    const line = rawLine
      .replace(/\s+/g, " ")
      .replace(/^\*\d+\*\s*/, "")
      .replace(/\s?Ý\s?/g, " ")
      .trim();
    if (!line) continue;
    const match = line.match(rowPattern);
    if (!match && last) {
      const { row, generic } = last;
      last = null;
      if (
        line.length <= 45 &&
        !continuationStop.test(line) &&
        !new RegExp(`^${DATE}\\b`, "i").test(line)
      ) {
        const extra = line
          .replace(/^\d{1,2}[A-Z]{3}\d{4},\s*/, "")
          .replace(/,$/, "");
        row.description = generic
          ? cleanDescription(extra)
          : cleanDescription(`${row.description} ${extra}`);
        continue;
      }
    }
    if (!match) {
      const opening = line.match(
        new RegExp(
          String.raw`(?:opening balance|balance forward|previous balance).*?(${AMOUNT})$`,
          "i",
        ),
      );
      if (opening) balance = parseAmount(opening[1]);
      // Headings are short ("Your payments"); longer lines are fine print that merely mentions payments.
      else if (line.length <= 45 && !new RegExp(AMOUNT).test(line)) {
        const into =
            /payments?|credits?|deposits?|paiements?|crédits?|dépôts?/i.test(
              line,
            ),
          out =
            /purchases?|charges?|debits?|withdrawals?|fees|interest|achats?|retraits?/i.test(
              line,
            );
        // A heading naming both ("charges and credits") clears the section instead of keeping the last one.
        if (into || out) section = into === out ? null : into ? "in" : "out";
      }
      continue;
    }
    const [, first, , rest, amountText, balanceText] = match;
    if (skipLine.test(rest)) {
      // "Opening balance 1,000.00" carries the balance in its only amount column.
      if (/opening|forward|previous/i.test(rest))
        balance = parseAmount(balanceText ?? amountText);
      else if (balanceText) balance = parseAmount(balanceText);
      last = null;
      continue;
    }
    const date = shortDate(first, endYear, endMonth);
    const value = parseAmount(amountText);
    if (!date || value === null) continue;
    const description = cleanDescription(
      rest.replace(cibcCategories, "").replace(/^Debit Card Purchase,\s*/i, ""),
    );
    let amount: number;
    const newBalance = balanceText ? parseAmount(balanceText) : null;
    if (newBalance !== null && balance !== null) {
      const diff = Math.round((newBalance - balance) * 100) / 100;
      const grew = diff > 0;
      // Bank balances grow with deposits; card balances grow with purchases.
      amount = (kind === "credit" ? grew : !grew)
        ? Math.abs(value)
        : -Math.abs(value);
      if (Math.abs(Math.abs(diff) - Math.abs(value)) > 0.01) unsure++;
    } else if (/DR$/i.test(amountText)) amount = Math.abs(value);
    else if (value < 0) amount = value;
    else if (creditWords.test(description)) amount = -value;
    else if (section === "in") amount = -value;
    else amount = value;
    if (newBalance !== null) balance = newBalance;
    const row = { date, description, amount };
    rows.push(row);
    last = {
      row,
      generic: /^(?:ONLINE PURCHASE|RECURRING PYMNT)$/i.test(description),
    };
  }
  if (unsure)
    warnings.push(`${unsure} 笔交易的余额对不上，收支方向可能有误，请核对。`);
  if (!rows.length)
    warnings.push(
      "没有在 PDF 里识别到交易。扫描版 PDF 无法读取文字，可以改用网银导出的 CSV。",
    );
  return {
    format: "PDF 对账单",
    rows,
    mask: null,
    signedByAccount: false,
    warnings,
  };
}
