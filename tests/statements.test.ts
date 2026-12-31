import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseAmount,
  parseDate,
  parseStatementCsv,
  parseStatementLines,
} from "../lib/statements";
import { planImport } from "../lib/statement-import";
import type { Account, Transaction } from "../lib/types";

test("dates and amounts in common bank formats", () => {
  assert.equal(parseDate("2024-03-05"), "2024-03-05");
  assert.equal(parseDate("20240305"), "2024-03-05");
  assert.equal(parseDate("Mar 5, 2024"), "2024-03-05");
  assert.equal(parseDate("25/03/2024"), "2024-03-25");
  assert.equal(parseDate("2024-02-30"), null);
  assert.equal(parseAmount("$1,234.56"), 1234.56);
  assert.equal(parseAmount("(12.00)"), -12);
  assert.equal(parseAmount("12.00 CR"), -12);
  assert.equal(parseAmount("12.00-"), -12);
  assert.equal(parseAmount("abc"), null);
});

test("CIBC CSV without header: debit and credit columns plus card number", () => {
  const csv = [
    '2024-01-05,"TIM HORTONS #1234 TORONTO, ON",3.45,,4000********9999',
    "2024-01-10,PAYMENT THANK YOU/PAIEMENT MERCI,,500.00,4000********9999",
  ].join("\n");
  const s = parseStatementCsv(csv);
  assert.equal(s.format, "CIBC CSV");
  assert.equal(s.mask, "9999");
  assert.deepEqual(
    s.rows.map((r) => [r.date, r.amount]),
    [
      ["2024-01-05", 3.45],
      ["2024-01-10", -500],
    ],
  );
  assert.equal(s.rows[0].description, "TIM HORTONS #1234 TORONTO, ON");
});

test("BMO bank CSV uses the DEBIT/CREDIT type column", () => {
  const csv = [
    "Following data is valid as of 20240131,,,,",
    "",
    "First Bank Card,Transaction Type,Date Posted, Transaction Amount,Description",
    "'5555000000001234',DEBIT,20240105,-45.20,[DN]METRO 123",
    "'5555000000001234',CREDIT,20240115,1200.00,[DS]PAYROLL",
  ].join("\n");
  const s = parseStatementCsv(csv);
  assert.equal(s.format, "BMO 银行账户 CSV");
  assert.equal(s.signedByAccount, false);
  assert.deepEqual(
    s.rows.map((r) => r.amount),
    [45.2, -1200],
  );
});

test("signed amount column is flagged so the account type decides", () => {
  const csv =
    "Date,Description,Amount\n2024-02-01,Coffee,4.50\n2024-02-02,Refund,-4.50";
  const s = parseStatementCsv(csv);
  assert.equal(s.signedByAccount, true);
  assert.deepEqual(
    s.rows.map((r) => r.amount),
    [4.5, -4.5],
  );
});

test("PDF bank statement: running balance decides direction", () => {
  const lines = [
    "Statement period Dec 15, 2023 to Jan 14, 2024",
    "Date Description Amounts debited Amounts deposited Balance",
    "Dec 15 Opening balance 1,000.00",
    "Dec 20 INTERAC e-Transfer Sent 50.00 950.00",
    "Jan 02 Payroll Deposit 1,200.00 2,150.00",
    "Jan 14 Closing balance 2,150.00",
  ];
  const s = parseStatementLines(lines, "depository");
  assert.deepEqual(
    s.rows.map((r) => [r.date, r.amount]),
    [
      ["2023-12-20", 50],
      ["2024-01-02", -1200],
    ],
  );
  assert.deepEqual(s.warnings, []);
});

test("PDF card statement: sections, credit words and CIBC categories", () => {
  const lines = [
    "Statement Date February 14, 2024",
    "Your payments",
    "Jan 20 Jan 20 PAYMENT THANK YOU/PAIEMENT MERCI 300.00",
    "Your new charges and credits",
    "Jan 22 Jan 23 TIM HORTONS #1234 TORONTO ON Restaurants 3.45",
    "Feb 01 Feb 02 AMAZON.CA RETURN 25.00 CR",
    "Total for 4000 XXXX XXXX 9999 28.45",
  ];
  const s = parseStatementLines(lines, "credit");
  assert.deepEqual(
    s.rows.map((r) => [r.date, r.description, r.amount]),
    [
      ["2024-01-20", "PAYMENT THANK YOU/PAIEMENT MERCI", -300],
      ["2024-01-22", "TIM HORTONS #1234 TORONTO ON", 3.45],
      ["2024-02-01", "AMAZON.CA RETURN", -25],
    ],
  );
});

const account: Account = {
  id: "acct",
  itemId: "item",
  institution: "CIBC",
  name: "Card",
  mask: "9999",
  type: "credit",
  currency: "CAD",
  current: 0,
  available: 0,
  updatedAt: "",
};
const tx = (over: Partial<Transaction>): Transaction => ({
  id: "t",
  accountId: "acct",
  date: "2024-01-05",
  name: "x",
  amount: 1,
  currency: "CAD",
  pending: false,
  pendingId: null,
  primary: null,
  detailed: null,
  confidence: null,
  categoryOverride: null,
  treatment: "auto",
  ...over,
});

test("import skips rows the bank already synced and borrows Plaid categories", () => {
  const existing = [
    tx({ id: "p1", date: "2024-01-06", amount: 3.45, name: "Tim Hortons" }),
    tx({
      id: "p2",
      date: "2023-06-01",
      amount: 2.1,
      name: "Tim Hortons",
      primary: "FOOD_AND_DRINK",
      detailed: "FOOD_AND_DRINK_COFFEE",
      confidence: "HIGH",
    }),
  ];
  const statement = parseStatementCsv(
    [
      "2024-01-05,TIM HORTONS #1234,3.45,,",
      "2023-12-01,TIM HORTONS #99,2.10,,",
      "2023-12-01,TIM HORTONS #99,2.10,,",
    ].join("\n"),
  );
  const plan = planImport(
    [{ name: "a.csv", statement }],
    account,
    existing,
    false,
  );
  assert.deepEqual(
    plan.rows.map((r) => r.status),
    ["duplicate", "new", "new"],
  );
  // Two identical purchases on one day are both kept, with distinct ids.
  assert.equal(new Set(plan.transactions.map((t) => t.id)).size, 2);
  assert.equal(plan.transactions[0].primary, "FOOD_AND_DRINK");
  assert.equal(plan.transactions[0].source, "import");

  // Re-importing what is now stored finds nothing new.
  const again = planImport(
    [{ name: "a.csv", statement }],
    account,
    [...existing, ...plan.transactions],
    false,
  );
  assert.ok(again.rows.every((r) => r.status === "duplicate"));
});

test("the same transaction in two overlapping files is imported once", () => {
  const csv = parseStatementCsv("2023-12-01,TIM HORTONS #99,2.10,,");
  const pdf = parseStatementLines(
    [
      "Statement Date December 14, 2023",
      "Dec 01 Dec 02 TIM HORTONS 99 Restaurants 2.10",
    ],
    "credit",
  );
  const plan = planImport(
    [
      { name: "dec.csv", statement: csv },
      { name: "dec.pdf", statement: pdf },
    ],
    account,
    [],
    false,
  );
  assert.deepEqual(
    plan.rows.map((r) => r.status),
    ["new", "duplicate"],
  );
});
test("BMO chequing PDF: opening balance, wrapped merchant line, card payment and pay", () => {
  const lines = [
    "For the period ending February 06, 2024",
    "Jan 05 Opening balance 1,000.00",
    "Jan 05 Debit Card Purchase, SAMPLE STORE TORONTO 100.00 900.00",
    "Jan 10 Mobile Cheque Deposit 200.00 1,100.00",
    "Jan 15 Debit Card Purchase, ONLINE PURCHASE 40.00 1,060.00",
    "14JAN2024, SAMPLE DELIVERY ON",
    "Jan 22 Direct Deposit, ACME PAY/PAY 300.00 1,360.00",
    "Jan 29 Pre-Authorized Payment No Fee, BMO PAYMENT 160.00 1,200.00",
    "BPY/FAC",
    "continued",
    "Feb 06 Closing totals 300.00 500.00",
  ];
  const s = parseStatementLines(lines, "depository");
  assert.deepEqual(
    s.rows.map((r) => [r.date, r.description, r.amount]),
    [
      ["2024-01-05", "SAMPLE STORE TORONTO", 100],
      ["2024-01-10", "Mobile Cheque Deposit", -200],
      ["2024-01-15", "SAMPLE DELIVERY ON", 40],
      ["2024-01-22", "Direct Deposit, ACME PAY/PAY", -300],
      [
        "2024-01-29",
        "Pre-Authorized Payment No Fee, BMO PAYMENT BPY/FAC",
        160,
      ],
    ],
  );
  assert.deepEqual(s.warnings, []);
  const plan = planImport(
    [{ name: "bmo.pdf", statement: s }],
    { ...account, type: "depository" },
    [],
    false,
  );
  assert.equal(plan.transactions[3].primary, "INCOME");
  assert.equal(
    plan.transactions[4].detailed,
    "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT",
  );
});
test("an earlier import only matches on the same date, so next month's look-alike is kept", () => {
  const jan = parseStatementCsv("2024-01-30,PRESTO FARE,3.30,,");
  const first = planImport(
    [{ name: "jan.csv", statement: jan }],
    account,
    [],
    false,
  );
  const feb = parseStatementCsv("2024-02-02,PRESTO FARE,3.30,,");
  const second = planImport(
    [{ name: "feb.csv", statement: feb }],
    account,
    first.transactions,
    false,
  );
  assert.equal(second.rows[0].status, "new");
});
