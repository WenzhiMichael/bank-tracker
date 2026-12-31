import type { DataSet, Transaction } from "./types";
import { monthInToronto } from "./spending";
export function demoData(): DataSet {
  const now = new Date().toISOString(),
    month = monthInToronto();
  const accounts = [
    {
      id: "demo-rbc",
      itemId: "demo-rbc-item",
      institution: "BMO",
      name: "Day to Day Banking",
      mask: "0001",
      type: "depository",
      currency: "CAD",
      current: 6842.37,
      available: 6750.37,
      updatedAt: now,
    },
    {
      id: "demo-cibc",
      itemId: "demo-cibc-item",
      institution: "CIBC",
      name: "Dividend Visa",
      mask: "0002",
      type: "credit",
      currency: "CAD",
      current: 1264.82,
      available: 8735.18,
      updatedAt: now,
    },
  ];
  const specifications: [string, number, string, string, string, boolean?][] = [
    [
      "Loblaws",
      124.62,
      "FOOD_AND_DRINK",
      "FOOD_AND_DRINK_GROCERIES",
      "demo-rbc",
    ],
    [
      "Tim Hortons",
      8.47,
      "FOOD_AND_DRINK",
      "FOOD_AND_DRINK_COFFEE",
      "demo-cibc",
    ],
    [
      "UNIQLO",
      129.9,
      "GENERAL_MERCHANDISE",
      "GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES",
      "demo-cibc",
    ],
    [
      "TTC Presto",
      52.0,
      "TRANSPORTATION",
      "TRANSPORTATION_PUBLIC_TRANSIT",
      "demo-rbc",
    ],
    ["Rent", 1650, "RENT_AND_UTILITIES", "RENT_AND_UTILITIES_RENT", "demo-rbc"],
    [
      "Rogers",
      67.8,
      "RENT_AND_UTILITIES",
      "RENT_AND_UTILITIES_TELEPHONE",
      "demo-cibc",
    ],
    [
      "Spotify",
      12.99,
      "ENTERTAINMENT",
      "ENTERTAINMENT_MUSIC_AND_AUDIO",
      "demo-cibc",
    ],
    [
      "Shoppers Drug Mart",
      28.49,
      "MEDICAL",
      "MEDICAL_PHARMACIES_AND_SUPPLEMENTS",
      "demo-cibc",
    ],
    [
      "Banh Mi Boys",
      18.65,
      "FOOD_AND_DRINK",
      "FOOD_AND_DRINK_RESTAURANT",
      "demo-cibc",
    ],
    [
      "No Frills",
      76.24,
      "FOOD_AND_DRINK",
      "FOOD_AND_DRINK_GROCERIES",
      "demo-rbc",
    ],
    [
      "Netflix",
      18.99,
      "ENTERTAINMENT",
      "ENTERTAINMENT_TV_AND_MOVIES",
      "demo-cibc",
    ],
    [
      "Hydro",
      61.18,
      "RENT_AND_UTILITIES",
      "RENT_AND_UTILITIES_ELECTRICITY",
      "demo-rbc",
    ],
    [
      "Amazon",
      64.37,
      "GENERAL_MERCHANDISE",
      "GENERAL_MERCHANDISE_ONLINE_MARKETPLACES",
      "demo-cibc",
    ],
    ["Salary", -4200, "INCOME", "INCOME_WAGES", "demo-rbc"],
    [
      "Credit card payment",
      600,
      "LOAN_PAYMENTS",
      "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT",
      "demo-rbc",
    ],
    [
      "Payment thank you",
      -600,
      "LOAN_PAYMENTS",
      "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT",
      "demo-cibc",
    ],
    [
      "Transfer to savings",
      400,
      "TRANSFER_OUT",
      "TRANSFER_OUT_ACCOUNT_TRANSFER",
      "demo-rbc",
    ],
    [
      "UNIQLO refund",
      -29.9,
      "GENERAL_MERCHANDISE",
      "GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES",
      "demo-cibc",
    ],
    [
      "Corner shop",
      11.3,
      "GENERAL_MERCHANDISE",
      "GENERAL_MERCHANDISE_OTHER_GENERAL_MERCHANDISE",
      "demo-rbc",
    ],
    [
      "Uber",
      24.16,
      "TRANSPORTATION",
      "TRANSPORTATION_TAXIS_AND_RIDE_SHARES",
      "demo-cibc",
      true,
    ],
  ];
  const transactions: Transaction[] = [];
  for (let offset = 0; offset < 6; offset++) {
    const d = new Date(`${month}-01T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - offset);
    const m = d.toISOString().slice(0, 7);
    specifications.forEach(
      ([name, amount, primary, detailed, accountId, pending], i) =>
        transactions.push({
          id: `demo-${offset}-${i}`,
          accountId,
          date: `${m}-${String(Math.min(25, i + 2)).padStart(2, "0")}`,
          name,
          amount:
            offset && amount > 0 && amount < 200
              ? Math.round(amount * (1 + offset * 0.06) * 100) / 100
              : amount,
          currency: "CAD",
          pending: offset === 0 && !!pending,
          pendingId: null,
          primary,
          detailed,
          confidence: name === "Corner shop" ? "LOW" : "VERY_HIGH",
          categoryOverride: null,
          treatment: "auto",
        }),
    );
  }
  return {
    accounts,
    transactions,
    items: accounts.map((a) => ({
      id: a.itemId,
      institution: a.institution,
      institutionId: "demo",
      lastSynced: now,
      status: "healthy",
      historyStatus: "HISTORICAL_UPDATE_COMPLETE",
    })),
  };
}
