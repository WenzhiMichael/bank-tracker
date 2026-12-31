export type Category =
  | "餐饮"
  | "食品杂货"
  | "购物"
  | "交通"
  | "住房"
  | "账单"
  | "娱乐"
  | "健康"
  | "旅行"
  | "教育"
  | "个人护理"
  | "服务"
  | "其他"
  | "待分类"
  // Where money coming into your accounts came from.
  | "工资"
  | "家人转账"
  | "借款"
  | "其他收入";
export type Treatment = "auto" | "expense" | "transfer" | "income";
export type Account = {
  id: string;
  itemId: string;
  institution: string;
  name: string;
  mask: string | null;
  type: string;
  currency: string;
  current: number | null;
  available: number | null;
  updatedAt: string;
};
export type Transaction = {
  id: string;
  accountId: string;
  date: string;
  name: string;
  amount: number;
  currency: string;
  pending: boolean;
  pendingId: string | null;
  primary: string | null;
  detailed: string | null;
  confidence: string | null;
  categoryOverride: Category | null;
  treatment: Treatment;
  source?: "import";
};
export type ItemView = {
  id: string;
  institution: string;
  institutionId: string;
  lastSynced: string | null;
  status: string;
  historyStatus: string;
};
export type DataSet = {
  accounts: Account[];
  transactions: Transaction[];
  items: ItemView[];
};
export type ClassifiedTransaction = Transaction & {
  category: Category;
  excludedReason: string | null;
  isExpense: boolean;
  needsReview: boolean;
};
export type Dashboard = {
  mode: "demo" | "sandbox" | "production";
  month: string;
  months: string[];
  configured: boolean;
  accounts: Account[];
  items: ItemView[];
  transactions: ClassifiedTransaction[];
  spending: number;
  grossSpending: number;
  refunds: number;
  pending: number;
  excluded: number;
  reviewCount: number;
  categories: { name: Category; amount: number }[];
  trend: { month: string; amount: number; income: number }[];
  income: number;
  incomeCount: number;
  incomeCategories: { name: Category; amount: number }[];
  cashBalance: number;
  cardBalance: number;
  accountId: string;
  currency: string;
  currencies: string[];
};
