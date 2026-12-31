import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDashboard, classify, monthInToronto } from "../lib/spending";
import { encrypt, decrypt } from "../lib/crypto";
import { randomBytes } from "node:crypto";
import type { Transaction, DataSet } from "../lib/types";
const tx = (fields: Partial<Transaction> = {}): Transaction => ({
  id: "t",
  accountId: "a",
  date: "2026-10-04",
  name: "Store",
  amount: 50,
  currency: "CAD",
  pending: false,
  pendingId: null,
  primary: "GENERAL_MERCHANDISE",
  detailed: "GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES",
  confidence: "HIGH",
  categoryOverride: null,
  treatment: "auto",
  ...fields,
});
const dataset = (transactions: Transaction[]): DataSet => ({
  accounts: [],
  items: [],
  transactions,
});
test("purchase, two-sided card payment, transfer, salary and refund give net spending once", () => {
  const d = buildDashboard(
    dataset([
      tx({ amount: 150 }),
      tx({
        id: "payment",
        amount: 150,
        primary: "LOAN_PAYMENTS",
        detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT",
      }),
      tx({
        id: "payment-credit",
        amount: -150,
        name: "Payment thank you",
        primary: "LOAN_PAYMENTS",
        detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT",
      }),
      tx({
        id: "transfer",
        amount: 400,
        primary: "TRANSFER_OUT",
        detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER",
      }),
      tx({ id: "salary", amount: -3000, primary: "INCOME" }),
      tx({ id: "refund", amount: -30 }),
    ]),
    "2026-10",
  );
  assert.equal(d.spending, 120);
  assert.equal(d.excluded, 4);
  assert.equal(d.refunds, 30);
  assert.equal(d.transactions.length, 6);
});
test("second persona: low confidence, unknown merchant, USD, pending and month boundaries", () => {
  const d = buildDashboard(
    dataset([
      tx({
        id: "1",
        amount: 80,
        confidence: null,
        name: "",
        primary: null,
        detailed: null,
      }),
      tx({ id: "2", amount: 100, currency: "USD" }),
      tx({ id: "3", amount: 20, pending: true }),
      tx({ id: "4", amount: 50, date: "2026-09-30" }),
    ]),
    "2026-10",
  );
  assert.equal(d.spending, 80);
  assert.equal(d.pending, 20);
  assert.equal(d.reviewCount, 1);
  assert.equal(d.transactions.length, 2);
  assert.equal(d.categories[0].name, "待分类");
  assert.equal(
    buildDashboard(
      dataset([tx({ amount: 100, currency: "USD" })]),
      "2026-10",
      "",
      "USD",
    ).spending,
    100,
  );
});
test("e-transfers are not all internal; manual expense can override transfer category", () => {
  assert.equal(
    classify(
      tx({
        name: "E-TRANSFER rent",
        primary: "TRANSFER_OUT",
        detailed: "TRANSFER_OUT_OTHER_TRANSFER_OUT",
      }),
    ).isExpense,
    true,
  );
  assert.equal(
    classify(
      tx({
        name: "Transfer to savings",
        primary: "TRANSFER_OUT",
        detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER",
        treatment: "expense",
      }),
    ).isExpense,
    true,
  );
  assert.equal(classify(tx({ treatment: "transfer" })).isExpense, false);
});
test("bank payment descriptions with truncated thank-you text do not double-count", () => {
  assert.equal(
    classify(
      tx({
        name: "AUTOMATIC PAYMENT - THANK",
        primary: "LOAN_PAYMENTS",
        detailed: "LOAN_PAYMENTS_OTHER_PAYMENT",
        confidence: "LOW",
        amount: 2078.5,
      }),
    ).excludedReason,
    "信用卡还款",
  );
  assert.equal(
    classify(
      tx({ name: "CREDIT CARD 3333 PAYMENT", primary: null, detailed: null }),
    ).excludedReason,
    "信用卡还款",
  );
  assert.equal(
    classify(
      tx({
        name: "AUTOMATIC PAYMENT HYDRO",
        primary: "RENT_AND_UTILITIES",
        detailed: null,
      }),
    ).isExpense,
    true,
  );
});
test("category edit overrides uncertain Plaid result; credit current is debt", () => {
  assert.equal(
    classify(tx({ confidence: "LOW", categoryOverride: "餐饮" })).category,
    "餐饮",
  );
  const d = buildDashboard(
    {
      transactions: [],
      items: [],
      accounts: [
        {
          id: "a",
          itemId: "i",
          institution: "RBC",
          name: "Visa",
          mask: null,
          type: "credit",
          currency: "CAD",
          current: 250,
          available: 9750,
          updatedAt: "",
        },
      ],
    },
    "2026-10",
  );
  assert.equal(d.cashBalance, 0);
  assert.equal(d.cardBalance, 250);
});
test("Toronto month boundary and integer cents avoid floating drift", () => {
  assert.equal(monthInToronto(new Date("2026-11-01T02:00:00Z")), "2026-10");
  assert.equal(
    buildDashboard(
      dataset([tx({ amount: 0.1 }), tx({ id: "2", amount: 0.2 })]),
      "2026-10",
    ).spending,
    0.3,
  );
});
test("tokens are encrypted, randomized and authenticated", () => {
  const key = randomBytes(32),
    value = "synthetic-token-for-test";
  const first = encrypt(value, key),
    second = encrypt(value, key);
  assert.notEqual(first, second);
  assert.ok(!first.includes(value));
  assert.equal(decrypt(first, key), value);
  const modified = Buffer.from(first, "base64");
  modified[modified.length - 1] ^= 1;
  assert.throws(() => decrypt(modified.toString("base64"), key));
  assert.throws(() => decrypt(first, randomBytes(32)));
});
test("all money coming in counts as income, but card payments do not", () => {
  const d = buildDashboard(
    dataset([
      tx({ id: "spend", amount: 100 }),
      tx({
        id: "pay",
        name: "1000000000 ACME PAY/PAY",
        amount: -1000,
        primary: "INCOME",
        detailed: "INCOME_SALARY",
        confidence: "LOW",
      }),
      tx({
        id: "card-payment",
        name: "PAYMENT THANK YOU/PAIEMEN T MERCI",
        amount: -500,
        primary: "INCOME",
        detailed: "INCOME_CONTRACTOR",
      }),
      tx({
        id: "friend",
        name: "INTERAC ETRNSFR AD RECVD FRIEND",
        amount: -60,
        primary: "TRANSFER_IN",
        detailed: "TRANSFER_IN_TRANSFER_IN_FROM_APPS",
      }),
      tx({
        id: "marked",
        name: "Tutoring",
        amount: -80,
        primary: "TRANSFER_IN",
        treatment: "income",
      }),
    ]),
    "2026-10",
  );
  // Every deposit counts as income, labelled by where it came from.
  assert.equal(d.income, 1140);
  assert.equal(d.incomeCount, 3);
  assert.equal(d.spending, 100);
  assert.equal(d.trend.find((t) => t.month === "2026-10")?.income, 1140);
  assert.deepEqual(
    d.incomeCategories.map((c) => c.name),
    ["工资", "其他收入"],
  );
});
test("deposits are labelled by source and can be relabelled", () => {
  const wire = classify(
    tx({
      name: "INCOMING WIRE PAYMENT, DOE JOHN",
      amount: -1000,
      primary: "TRANSFER_IN",
    }),
  );
  assert.equal(wire.excludedReason, "收入");
  assert.equal(wire.category, "其他收入");
  assert.equal(wire.needsReview, true);
  const etransfer = tx({
    name: "INTERAC E-TRANSFER RECEIVED",
    amount: -200,
    primary: "TRANSFER_IN",
  });
  assert.equal(classify(etransfer).category, "其他收入");
  assert.equal(classify(etransfer).needsReview, true);
  const loan = classify({ ...etransfer, categoryOverride: "借款" });
  assert.equal(loan.category, "借款");
  assert.equal(loan.needsReview, false);
  // Paying the BMO card from chequing is not a refund.
  assert.equal(
    classify(tx({ name: "TRSF FROM/DE ACCT/CPT 1234-XXXX-567", amount: -120 }))
      .excludedReason,
    "信用卡还款",
  );
});
test("transfers to your own card number and BMO autopay credits are card payments", () => {
  assert.equal(
    classify(
      tx({
        name: "TF 0005555000000001234",
        amount: 500,
        primary: "LOAN_PAYMENTS",
        detailed: null,
        confidence: "LOW",
      }),
    ).excludedReason,
    "信用卡还款",
  );
  assert.equal(
    classify(
      tx({
        name: "AUTOMATIC PYMT RECEIVED",
        amount: -160,
        primary: null,
        confidence: null,
      }),
    ).excludedReason,
    "信用卡还款",
  );
});
test("moving money into or out of GICs and TFSA is a transfer, not spending or income", () => {
  for (const [name, amount] of [
    ["Investment Purchase - Branch, BMO GIC/CPG 123", 3000],
    ["Debit Memo, BMOII TFSA 1000-0000-000, DOE, JANE", 400],
    ["Direct Deposit, BMO GIC/CPG INV/PLA", -3100],
    ["Online Transfer, TF 0005555000000005678", 250],
  ] as const) {
    const c = classify(
      tx({
        name,
        amount,
        primary: amount < 0 ? "INCOME" : null,
        confidence: "LOW",
      }),
    );
    assert.equal(c.isExpense, false, name);
    assert.notEqual(c.excludedReason, "收入", name);
  }
});
test("mobile cheque deposits are income, and an error correction takes it back", () => {
  const d = buildDashboard(
    dataset([
      tx({
        id: "c1",
        name: "Mobile Cheque Deposit",
        amount: -200,
        primary: "TRANSFER_IN",
        confidence: "LOW",
      }),
      tx({
        id: "c2",
        name: "Mobile Cheque Deposit",
        amount: -90,
        primary: "TRANSFER_IN",
        confidence: "LOW",
      }),
      tx({
        id: "fix",
        name: "Error Correction, MOBILE CHEQUE DEPOSIT",
        amount: 90,
        primary: null,
        confidence: null,
      }),
    ]),
    "2026-10",
  );
  assert.equal(d.income, 200);
  assert.equal(d.spending, 0);
  // The app cannot know who wrote a cheque, so each one waits for a label.
  assert.equal(d.reviewCount, 3);
});
test("all months adds up every transaction on record", () => {
  const d = buildDashboard(
    dataset([
      tx({ id: "a", date: "2025-01-05", amount: 40 }),
      tx({ id: "b", date: "2026-10-05", amount: 60 }),
      tx({
        id: "c",
        date: "2024-03-01",
        name: "MOBILE CHEQUE DEPOSIT",
        amount: -500,
      }),
    ]),
    "all",
  );
  assert.equal(d.spending, 100);
  assert.equal(d.income, 500);
  assert.equal(d.transactions.length, 3);
  assert.ok(!d.months.includes("all"));
});
