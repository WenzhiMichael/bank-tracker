"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  List,
  LoaderCircle,
  Plus,
  RefreshCw,
  FileUp,
  Search,
  Settings2,
  ShieldCheck,
  Wallet,
  Landmark,
  CreditCard,
  SlidersHorizontal,
  Undo2,
  AlertCircle,
} from "lucide-react";
import type {
  Category,
  ClassifiedTransaction,
  Dashboard as DashboardData,
  Treatment,
} from "@/lib/types";
import { categories, incomeCategories, monthInToronto } from "@/lib/spending";
import Modal from "./modal";
import LinkBank from "./link-bank";
import ImportStatements from "./import-statements";

const colors = [
  "#4c6ef5",
  "#e8823a",
  "#2f9e75",
  "#d6487e",
  "#8b6fdc",
  "#c9a227",
  "#3fa3c9",
  "#8a877f",
];
const monthLabel = (m: string) =>
  m === "all" ? "全部月份" : `${m.slice(0, 4)} 年 ${Number(m.slice(5))} 月`;
const fmt = (n: number, currency = "CAD") =>
  /^[A-Z]{3}$/.test(currency)
    ? new Intl.NumberFormat("en-CA", { style: "currency", currency }).format(n)
    : `${n.toFixed(2)} ${currency}`;

const needsAuthorization = (status: string) =>
  status === "ITEM_LOGIN_REQUIRED" || status === "ADDITIONAL_CONSENT_REQUIRED";

export default function Dashboard() {
  const [data, setData] = useState<DashboardData | null>(null),
    [month, setMonth] = useState(monthInToronto),
    [account, setAccount] = useState(""),
    [currency, setCurrency] = useState("CAD"),
    [demo, setDemo] = useState(false);
  const [search, setSearch] = useState(""),
    [filter, setFilter] = useState("all"),
    [modal, setModal] = useState<"bank" | "settings" | "import" | null>(null),
    [updateId, setUpdateId] = useState<string>(),
    [edit, setEdit] = useState<ClassifiedTransaction | null>(null),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [view, setView] = useState("overview"),
    [limit, setLimit] = useState(15);
  const barsRef = useRef<HTMLDivElement>(null);
  const chartPlaced = useRef(false);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      const params = new URLSearchParams({
        month,
        account,
        currency,
        demo: String(demo),
      });
      const response = await fetch(`/api/dashboard?${params}`, { signal });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setData(result);
    },
    [month, account, currency, demo],
  );
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).catch((e) => {
      if (e.name !== "AbortError") setError(e.message);
    });
    return () => controller.abort();
  }, [load]);
  useEffect(() => {
    setLimit(15);
  }, [month, account, search, filter]);
  const connected = useCallback(() => {
    setModal(null);
    setDemo(false);
    setMessage("银行已连接。交易记录准备好后，点击「同步交易」即可导入。");
    void load().catch((e) => setError(e.message));
  }, [load]);
  async function sync() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const r = await fetch("/api/sync", { method: "POST" }),
        result = await r.json();
      if (!r.ok) throw new Error(result.error);
      const failures = result.results.filter((x: { ok: boolean }) => !x.ok);
      if (failures.length)
        setError(failures.map((x: { message: string }) => x.message).join(" "));
      else setMessage("已同步 Plaid 当前可用的交易记录。");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "同步失败。");
    } finally {
      setBusy(false);
    }
  }
  async function removeImports() {
    if (
      !window.confirm(
        "确认删除所有从对账单导入的交易？银行同步的交易不受影响。",
      )
    )
      return;
    setBusy(true);
    try {
      const r = await fetch("/api/import", { method: "DELETE" });
      const result = await r.json();
      if (!r.ok) throw new Error(result.error);
      setModal(null);
      setMessage(`已删除 ${result.removed} 笔导入的交易。`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "删除失败。");
    } finally {
      setBusy(false);
    }
  }
  async function disconnect(id: string) {
    if (
      !window.confirm(
        "确认断开该银行，并删除此连接在本机保存的交易？Trial 已使用的连接名额不会因此恢复。",
      )
    )
      return;
    setBusy(true);
    try {
      const r = await fetch("/api/items", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const result = await r.json();
      if (!r.ok) throw new Error(result.error);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "断开失败。");
    } finally {
      setBusy(false);
    }
  }
  const rows =
    data?.transactions.filter(
      (t) =>
        (filter === "all" ||
          (filter === "expense" && t.isExpense && !t.pending) ||
          (filter === "excluded" && t.excludedReason) ||
          (filter === "pending" && t.pending) ||
          (filter === "income" && t.excludedReason === "收入") ||
          (filter === "review" && t.needsReview)) &&
        `${t.name} ${t.category}`.toLowerCase().includes(search.toLowerCase()),
    ) ?? [];
  const filteredAccounts =
    data?.accounts.filter((a) => !account || a.id === account) ?? [];
  const go = (target: string) => {
    setView(target);
    document
      .getElementById(target)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const money = (value: number) => fmt(value, currency);
  const short = (value: number) =>
    money(Math.round(value)).replace(/\.00$/, "");
  const trendIndex = data?.trend.findIndex((t) => t.month === month) ?? -1;
  const previous = trendIndex > 0 ? data?.trend[trendIndex - 1] : undefined;
  const delta =
    data && previous && previous.amount > 0
      ? (data.spending - previous.amount) / previous.amount
      : null;
  // Keep the selected month in view whenever the selection or data changes.
  useEffect(() => {
    const strip = barsRef.current;
    const selected = strip?.querySelector<HTMLElement>(".bar-column.selected");
    if (!strip || !selected) return;
    // Jump on first render (years of history would be a long animation), glide afterwards.
    strip.scrollTo({
      left:
        selected.offsetLeft - strip.clientWidth / 2 + selected.offsetWidth / 2,
      behavior: chartPlaced.current ? "smooth" : "instant",
    });
    chartPlaced.current = true;
  }, [month, data]);
  const whole = month === "all";
  const period = whole ? "累计" : "本月";
  const step = (offset: number) => {
    // From "all months", either arrow lands on the latest month.
    const next = whole ? data?.trend.at(-1) : data?.trend[trendIndex + offset];
    if (next) setMonth(next.month);
  };
  const trendMax = Math.max(
    ...(data?.trend.flatMap((t) => [t.amount, t.income]) ?? []),
    1,
  );
  const categoryTotal = data?.categories.reduce(
    (s, c) => s + Math.max(0, c.amount),
    0,
  );
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a href="/" className="brand">
          <span className="brand-icon">
            <Landmark size={17} />
          </span>
          <span>
            Bank Tracker<small>个人账本</small>
          </span>
        </a>
        <div className="sidebar-label">我的财务</div>
        <nav>
          <button
            className={view === "overview" ? "active" : ""}
            onClick={() => go("overview")}
          >
            <LayoutDashboard size={19} />
            财务概览
          </button>
          <button
            className={view === "transactions" ? "active" : ""}
            onClick={() => go("transactions")}
          >
            <List size={19} />
            交易明细
            <span className="nav-count">{data?.transactions.length ?? 0}</span>
          </button>
          <button onClick={() => setModal("settings")}>
            <Settings2 size={19} />
            连接与设置
          </button>
        </nav>
        <div className="sidebar-bottom">
          <div className="local-pill">
            <span />
            仅在本机运行
          </div>
          <p>你的账目，留在你的电脑。</p>
          <div className="profile">
            <span>我</span>
            <div>
              个人空间<small>Canada · CAD</small>
            </div>
            <ShieldCheck size={17} />
          </div>
        </div>
      </aside>
      <main id="overview">
        <header className="topbar">
          <span className="breadcrumb">
            我的空间 <span>/</span> 财务概览
          </span>
          <span className={`environment ${demo ? "demo" : ""}`}>
            <span />
            {demo
              ? "演示数据"
              : data?.mode === "production"
                ? "真实账户"
                : "Sandbox 测试"}
          </span>
        </header>
        <div className="page-content">
          <div className="page-heading">
            <div>
              <h1>{monthLabel(month)}</h1>
              <p>
                {data?.items.length
                  ? `${data.items.map((i) => i.institution).join(" · ")} · ${data.accounts.length} 个账户`
                  : "逐笔记录日常收支，了解钱都花在了哪里。"}
              </p>
            </div>
            <div className="header-actions">
              <button
                className="secondary"
                onClick={() => void sync()}
                disabled={busy || demo || !data?.configured}
              >
                <RefreshCw size={16} className={busy ? "spin" : ""} />
                同步交易
              </button>
              <button
                className="secondary"
                onClick={() => setModal("import")}
                disabled={busy || demo || !data?.accounts.length}
              >
                <FileUp size={16} />
                导入对账单
              </button>
              <button
                className="primary"
                onClick={() => {
                  setUpdateId(undefined);
                  setModal("bank");
                }}
              >
                <Plus size={17} />
                添加银行
              </button>
            </div>
          </div>
          {error ? (
            <div className="notice error" role="alert">
              <AlertCircle size={17} />
              {error}
              <button onClick={() => setError("")} aria-label="关闭错误">
                ×
              </button>
            </div>
          ) : null}
          {message ? (
            <div className="notice success" role="status">
              <Check size={17} />
              {message}
              <button onClick={() => setMessage("")} aria-label="关闭提示">
                ×
              </button>
            </div>
          ) : null}
          <div className="toolbar">
            <div className="filter-group">
              <label className="select-wrap">
                <span className="sr-only">月份</span>
                <select
                  aria-label="月份"
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                >
                  {["all", ...(data?.months ?? (whole ? [] : [month]))].map(
                    (m) => (
                      <option key={m} value={m}>
                        {monthLabel(m)}
                      </option>
                    ),
                  )}
                </select>
                <ChevronDown size={14} />
              </label>
              <label className="select-wrap">
                <Wallet size={15} />
                <select
                  aria-label="账户"
                  value={account}
                  onChange={(e) => setAccount(e.target.value)}
                >
                  <option value="">全部账户</option>
                  {data?.accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.institution} · {a.name} {a.mask ? `··${a.mask}` : ""}
                    </option>
                  ))}
                </select>
                <ChevronDown size={14} />
              </label>
              <label className="select-wrap currency">
                <select
                  aria-label="货币"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                >
                  {(data?.currencies ?? ["CAD"]).map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <ChevronDown size={14} />
              </label>
            </div>
            <button
              className="demo-toggle"
              onClick={() => {
                setDemo(!demo);
                setAccount("");
                setMessage("");
                setError("");
              }}
            >
              {demo ? "返回我的账本" : "预览演示数据"}
              <ArrowRight size={14} />
            </button>
          </div>
          {demo ? (
            <div className="demo-banner">
              <span>这是虚构演示数据，未连接任何真实账户。</span>
              <small>可切换月份、筛选交易，预览记账效果。</small>
            </div>
          ) : null}
          {!data ? (
            <div className="loading">
              <LoaderCircle className="spin" />
              正在打开账本…
            </div>
          ) : (
            <>
              <section className="stats-grid" aria-label={`${period}统计`}>
                <article className="stat-card featured">
                  <div className="stat-label">
                    {period}净支出{" "}
                    <span className="stat-icon">
                      <ArrowUpRight size={17} />
                    </span>
                  </div>
                  <div className="stat-number">{money(data.spending)}</div>
                  <div className="stat-foot">
                    {delta !== null && previous ? (
                      <span className={`delta ${delta > 0 ? "up" : "down"}`}>
                        {delta > 0 ? "↑" : "↓"}
                        {Math.abs(Math.round(delta * 100))}%
                      </span>
                    ) : null}
                    {delta !== null && previous
                      ? `比 ${Number(previous.month.slice(5))} 月 · `
                      : ""}
                    已抵扣退款 {money(data.refunds)}
                  </div>
                </article>
                <article className="stat-card">
                  <div className="stat-label">
                    {period}收入{" "}
                    <span className="stat-icon">
                      <ArrowDownLeft size={17} />
                    </span>
                  </div>
                  <div className="stat-number income-number">
                    {money(data.income)}
                  </div>
                  <div className="stat-foot">
                    {data.income || data.spending ? (
                      <span
                        className={`delta ${data.income - data.spending >= 0 ? "down" : "up"}`}
                      >
                        结余 {data.income - data.spending >= 0 ? "+" : "−"}
                        {short(Math.abs(data.income - data.spending))}
                      </span>
                    ) : null}
                    {data.income || data.spending ? "· " : ""}
                    {data.incomeCount} 笔
                    {data.incomeCategories
                      .slice(0, 2)
                      .map((c) => ` · ${c.name} ${short(c.amount)}`)
                      .join("")}
                  </div>
                </article>
                <article className="stat-card">
                  <div className="stat-label">
                    银行账户余额{" "}
                    <span className="stat-icon">
                      <Wallet size={17} />
                    </span>
                  </div>
                  <div className="stat-number">{money(data.cashBalance)}</div>
                  <div className="stat-foot">
                    {
                      filteredAccounts.filter(
                        (a) =>
                          a.type === "depository" && a.currency === currency,
                      ).length
                    }{" "}
                    个账户 · 最近同步余额
                  </div>
                </article>
                <article className="stat-card">
                  <div className="stat-label">
                    信用卡待还{" "}
                    <span className="stat-icon">
                      <CreditCard size={17} />
                    </span>
                  </div>
                  <div className="stat-number">{money(data.cardBalance)}</div>
                  <div className="stat-foot">
                    待入账消费 {money(data.pending)} 另行显示
                  </div>
                </article>
              </section>
              <section className="charts-grid">
                <article className="panel trend-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>收支趋势</h2>
                      <p>
                        {whole ? "全部月份" : `${Number(month.slice(5))} 月`} ·
                        支出 <b>{short(data.spending)}</b> · 收入{" "}
                        <b className="income-text">{short(data.income)}</b>
                      </p>
                    </div>
                    <div className="chart-nav">
                      <span className="chart-legend">
                        <i />
                        支出
                        <i className="income" />
                        收入
                      </span>
                      <button
                        className="icon-button"
                        aria-label="上个月"
                        disabled={trendIndex <= 0}
                        onClick={() => step(-1)}
                      >
                        <ChevronLeft size={17} />
                      </button>
                      <button
                        className="icon-button"
                        aria-label="下个月"
                        disabled={
                          trendIndex < 0 || trendIndex >= data.trend.length - 1
                        }
                        onClick={() => step(1)}
                      >
                        <ChevronRight size={17} />
                      </button>
                    </div>
                  </div>
                  <div
                    className="bar-chart"
                    role="img"
                    aria-label={data.trend
                      .map(
                        (t) =>
                          `${monthLabel(t.month)} 支出 ${money(t.amount)} 收入 ${money(t.income)}`,
                      )
                      .join("；")}
                  >
                    <div className="chart-grid-lines">
                      <i />
                      <i />
                      <i />
                      <i />
                    </div>
                    <div className="bars" ref={barsRef}>
                      {data.trend.map((t, i) => (
                        <button
                          key={t.month}
                          className={`bar-column ${t.month === month ? "selected" : ""}`}
                          onClick={() => setMonth(t.month)}
                          aria-label={`${monthLabel(t.month)} 支出 ${money(t.amount)}，收入 ${money(t.income)}`}
                          title={`${monthLabel(t.month)}\n支出 ${money(t.amount)}\n收入 ${money(t.income)}`}
                        >
                          <span className="bar-track">
                            <span
                              className="bar"
                              style={{
                                height: `${Math.max(2, (Math.max(0, t.amount) / trendMax) * 85)}%`,
                              }}
                            >
                              <span className="bar-value">
                                {short(t.amount)}
                              </span>
                            </span>
                            <span
                              className="bar income"
                              style={{
                                height: `${Math.max(2, (Math.max(0, t.income) / trendMax) * 85)}%`,
                              }}
                            >
                              <span className="bar-value">
                                {short(t.income)}
                              </span>
                            </span>
                          </span>
                          <span className="bar-label">
                            {Number(t.month.slice(5))} 月
                            <small>
                              {i === 0 || t.month.endsWith("-01")
                                ? t.month.slice(0, 4)
                                : "\u00a0"}
                            </small>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <ChartScrollbar
                    target={barsRef}
                    first={data.trend[0].month}
                    last={data.trend[data.trend.length - 1].month}
                    marker={(trendIndex + 0.5) / data.trend.length}
                  />
                </article>
                <article className="panel category-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>钱花在哪里</h2>
                      <p>按类别查看{period}消费</p>
                    </div>
                    <span className="subtle-badge">
                      {data.categories.length} 个类别
                    </span>
                  </div>
                  {data.categories.length ? (
                    <div className="category-list">
                      {data.categories.map((c, i) => (
                        <div className="category-row" key={c.name}>
                          <span
                            className="category-dot"
                            style={{ background: colors[i % colors.length] }}
                          />
                          <div className="category-body">
                            <div>
                              <span>{c.name}</span>
                              <strong>
                                {money(c.amount)}
                                {categoryTotal ? (
                                  <em>
                                    {Math.round(
                                      (Math.max(0, c.amount) / categoryTotal) *
                                        100,
                                    )}
                                    %
                                  </em>
                                ) : null}
                              </strong>
                            </div>
                            <div className="category-track">
                              <span
                                style={{
                                  background: colors[i % colors.length],
                                  width: `${(Math.max(0, c.amount) / Math.max(...data.categories.map((x) => x.amount), 1)) * 100}%`,
                                }}
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="empty-mini">
                      导入交易后，这里会自动生成分类。
                    </div>
                  )}
                </article>
              </section>
              <section className="panel transactions-panel" id="transactions">
                <div className="panel-heading">
                  <div>
                    <h2>
                      每一笔交易
                      <span className="count-badge">
                        {data.transactions.length}
                      </span>
                    </h2>
                    <p>消费、退款、转账和还款，都有记录。</p>
                  </div>
                  <div className="table-search">
                    <Search size={16} />
                    <input
                      aria-label="搜索交易"
                      placeholder="搜索商户或分类…"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                </div>
                <div className="table-toolbar">
                  <div className="tabs" aria-label="筛选交易">
                    {[
                      ["all", "全部交易"],
                      ["expense", "计入支出"],
                      ["income", "收入"],
                      ["excluded", "不计入消费"],
                      ["pending", "待入账"],
                      [
                        "review",
                        `待确认${data.reviewCount ? ` ${data.reviewCount}` : ""}`,
                      ],
                    ].map(([id, label]) => (
                      <button
                        key={id}
                        className={filter === id ? "selected" : ""}
                        onClick={() => setFilter(id)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <span className="table-hint">
                    <SlidersHorizontal size={14} />
                    点击交易可调整分类
                  </span>
                </div>
                {rows.length ? (
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>商户 / 交易</th>
                          <th>分类</th>
                          <th>账户</th>
                          <th>日期</th>
                          <th className="amount-cell">金额</th>
                          <th className="status-cell">统计方式</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.slice(0, limit).map((t) => {
                          const a = data.accounts.find(
                            (x) => x.id === t.accountId,
                          );
                          return (
                            <tr key={t.id}>
                              <td>
                                <button
                                  className="merchant-button"
                                  onClick={() => setEdit(t)}
                                >
                                  <span
                                    className={`merchant-icon ${t.excludedReason ? "excluded" : t.amount < 0 ? "refund" : ""}`}
                                  >
                                    {t.excludedReason ? (
                                      <ArrowRight size={17} />
                                    ) : t.amount < 0 ? (
                                      <Undo2 size={17} />
                                    ) : (
                                      t.name[0]
                                    )}
                                  </span>
                                  <span>
                                    <strong>{t.name}</strong>
                                    {t.source === "import" ? (
                                      <small>对账单导入</small>
                                    ) : null}
                                    {t.pending ? (
                                      <small>待入账</small>
                                    ) : t.needsReview ? (
                                      <small className="review-text">
                                        分类待确认
                                      </small>
                                    ) : null}
                                  </span>
                                </button>
                              </td>
                              <td>
                                <button
                                  className="category-chip"
                                  onClick={() => setEdit(t)}
                                >
                                  {t.category}
                                  <ChevronDown size={11} />
                                </button>
                              </td>
                              <td>
                                <span
                                  className={`bank-mini ${a?.institution.toLowerCase() ?? ""}`}
                                >
                                  {a?.institution ?? "账户"}
                                </span>
                                <span className="account-mask">
                                  {" "}
                                  ··{a?.mask ?? "—"}
                                </span>
                              </td>
                              <td className="date-cell">
                                {t.date.slice(5).replace("-", " / ")}
                              </td>
                              <td
                                className={`amount-cell ${t.amount < 0 ? "incoming" : ""}`}
                              >
                                {t.amount < 0 ? "+" : "−"}
                                {money(Math.abs(t.amount))}
                              </td>
                              <td className="status-cell">
                                <span
                                  className={
                                    t.excludedReason
                                      ? "excluded-text"
                                      : t.pending
                                        ? "pending-text"
                                        : "included-text"
                                  }
                                >
                                  {t.excludedReason ??
                                    (t.pending ? "暂不计入" : "计入消费")}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="empty-state">
                    <div>
                      <List size={26} />
                    </div>
                    <h3>
                      {data.items.length
                        ? "没有符合条件的交易"
                        : "从第一笔交易开始"}
                    </h3>
                    <p>
                      {data.items.length
                        ? "换个月份或筛选条件，或者同步银行的最新记录。"
                        : "添加你的银行，通过 Plaid 安全导入逐笔交易。"}
                    </p>
                    {!data.items.length ? (
                      <button
                        className="secondary"
                        onClick={() => {
                          setUpdateId(undefined);
                          setModal("bank");
                        }}
                      >
                        <Plus size={16} />
                        添加银行账户
                      </button>
                    ) : null}
                  </div>
                )}
                <div className="table-footer">
                  <span>
                    已显示 {Math.min(limit, rows.length)} / {rows.length} 笔 ·{" "}
                    {currency}
                  </span>
                  {rows.length > limit ? (
                    <button
                      className="text-link"
                      onClick={() => setLimit((l) => l + 30)}
                    >
                      查看更多
                      <ChevronDown size={14} />
                    </button>
                  ) : (
                    <span>转账与还款保留明细，避免重复计算</span>
                  )}
                </div>
              </section>
              <section className="connections">
                <div>
                  <ShieldCheck size={18} />
                  <span>只读连接 · 本地加密保存授权</span>
                </div>
                <div className="connected-banks">
                  {data.items.length
                    ? data.items.map((item) => (
                        <span key={item.id}>
                          <i className={item.institution.toLowerCase()}>
                            {item.institution}
                          </i>
                          已连接
                        </span>
                      ))
                    : "尚未连接银行"}
                </div>
              </section>
              {data.items.some(
                (i) => i.historyStatus !== "HISTORICAL_UPDATE_COMPLETE",
              ) ? (
                <div className="notice">
                  历史交易可能仍在准备中。稍后点击「同步交易」继续导入，无需重新连接银行。
                </div>
              ) : null}
              {data.items
                .filter((i) => i.status !== "healthy")
                .map((i) => (
                  <div className="notice error" key={i.id}>
                    {i.institution}
                    {needsAuthorization(i.status) ? (
                      <>
                        {" "}
                        需要更新银行验证。
                        <button
                          onClick={() => {
                            setUpdateId(i.id);
                            setModal("bank");
                          }}
                        >
                          重新授权
                        </button>
                      </>
                    ) : (
                      " 同步暂未完成，请稍后点击「同步交易」重试。"
                    )}
                  </div>
                ))}
              <footer>
                Bank Tracker <span>·</span> 为个人记账而做 <span>·</span>{" "}
                余额与交易以银行最近提供的数据为准
              </footer>
            </>
          )}
        </div>
      </main>
      {modal ? (
        <Modal
          title={
            modal === "bank"
              ? "添加银行账户"
              : modal === "import"
                ? "导入对账单"
                : "连接与设置"
          }
          onClose={() => setModal(null)}
        >
          {modal === "bank" ? (
            <LinkBank itemId={updateId} onComplete={connected} />
          ) : modal === "import" ? (
            <ImportStatements
              accounts={data?.accounts ?? []}
              onComplete={(inserted) => {
                setModal(null);
                setMessage(
                  inserted
                    ? `已导入 ${inserted} 笔交易。在支出趋势里往左滑可以看到更早的月份。`
                    : "没有新的交易需要导入。",
                );
                void load().catch((e) => setError(e.message));
              }}
            />
          ) : (
            <div className="settings-content">
              <div className="eyebrow">你的个人账本</div>
              <h2>连接与设置</h2>
              <p>
                仅限本机、单人使用。以 Plaid
                最近提供的记录为准；点击同步导入增量变化。
              </p>
              <div className="setting-block">
                <strong>当前环境</strong>
                <span>
                  {data?.mode === "production"
                    ? "Production · 真实账户"
                    : "Sandbox · 测试数据"}
                </span>
              </div>
              {data?.items.map((i) => (
                <div key={i.id} className="setting-bank">
                  <div>
                    <strong>{i.institution}</strong>
                    <small>
                      {i.lastSynced
                        ? `最近同步：${new Date(i.lastSynced).toLocaleString("zh-CN")}`
                        : "等待第一次同步"}
                    </small>
                  </div>
                  {i.status === "healthy" ? (
                    <span className="connection-status healthy">
                      <Check size={15} aria-hidden="true" />
                      连接正常
                    </span>
                  ) : needsAuthorization(i.status) ? (
                    <button
                      className="text-link"
                      disabled={busy}
                      onClick={() => {
                        setUpdateId(i.id);
                        setModal("bank");
                      }}
                    >
                      重新授权
                    </button>
                  ) : (
                    <span className="connection-status">同步暂不可用</span>
                  )}
                  <button
                    className="danger-link"
                    disabled={busy || demo}
                    onClick={() => void disconnect(i.id)}
                  >
                    断开
                  </button>
                </div>
              ))}
              {data?.mode === "production" ? (
                <>
                  <h3>真实账户连接已启用</h3>
                  <p className="small">
                    支持 Plaid
                    提供交易数据的加拿大银行。登录、验证码与银行授权由你自己完成。
                  </p>
                  <p className="small">
                    点击「同步交易」读取 Plaid
                    当前可用的新记录。交易、余额与加密授权保存在本机，Sandbox
                    测试数据独立存储。
                  </p>
                </>
              ) : (
                <>
                  <h3>Sandbox 配置</h3>
                  <p className="small">
                    在项目目录使用 Plaid
                    官方工具安全写入测试密钥，完成后重启应用。不要把密钥发到聊天中。
                  </p>
                  <pre>
                    plaid login{"\n"}plaid keys write --env sandbox --gitignore
                    {"\n"}npm run dev
                  </pre>
                  <p className="small">
                    测试登录：<code>user_good</code> / <code>pass_good</code>
                    。在 Link 中选择任意一家加拿大银行。
                  </p>
                  <p className="small">
                    免费 Trial 的连接上限以 Plaid Dashboard
                    为准。桌面网页使用安全银行弹窗完成连接。
                  </p>
                </>
              )}
              <h3>对账单导入</h3>
              <p className="small">
                从网银下载的 CSV 或 PDF
                对账单可补充更早的交易，重复的记录会自动跳过。
              </p>
              <div className="setting-block">
                <button
                  className="text-link"
                  disabled={busy || demo}
                  onClick={() => setModal("import")}
                >
                  导入对账单
                </button>
                <button
                  className="danger-link"
                  disabled={busy || demo}
                  onClick={() => void removeImports()}
                >
                  删除所有导入的交易
                </button>
              </div>
              <a
                className="text-link"
                href="https://dashboard.plaid.com/developers/keys"
                target="_blank"
                rel="noreferrer"
              >
                打开 Plaid Dashboard
                <ArrowUpRight size={14} />
              </a>
            </div>
          )}
        </Modal>
      ) : null}
      {edit ? (
        <Modal title="调整交易" onClose={() => setEdit(null)}>
          <EditTransaction
            transaction={edit}
            demo={demo}
            onSaved={() => {
              setEdit(null);
              void load();
            }}
          />
        </Modal>
      ) : null}
    </div>
  );
}
/** A draggable bar under the trend chart that mirrors and drives its horizontal scroll. */
function ChartScrollbar({
  target,
  first,
  last,
  marker,
}: {
  target: RefObject<HTMLDivElement | null>;
  first: string;
  last: string;
  marker: number;
}) {
  const [view, setView] = useState({ left: 0, width: 1 });
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; scroll: number } | null>(null);
  useEffect(() => {
    const strip = target.current;
    if (!strip) return;
    const update = () =>
      setView({
        left: strip.scrollLeft / strip.scrollWidth,
        width: strip.clientWidth / strip.scrollWidth,
      });
    update();
    strip.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(strip);
    return () => {
      strip.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [target, first, last]);
  if (view.width >= 0.999) return null;
  const label = (m: string) => `${m.slice(0, 4)}.${m.slice(5)}`;
  const progress = Math.round((view.left / (1 - view.width)) * 100);
  const end = () => {
    drag.current = null;
    target.current?.classList.remove("dragging");
  };
  return (
    <div className="chart-scroll-row">
      <span>{label(first)}</span>
      <div
        ref={track}
        className="chart-scroll"
        role="scrollbar"
        aria-label="拖动查看其他月份"
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
        tabIndex={0}
        onPointerDown={(e) => {
          const strip = target.current,
            rect = track.current?.getBoundingClientRect();
          if (!strip || !rect) return;
          const at = (e.clientX - rect.left) / rect.width;
          // Clicking the empty track jumps there; the drag then continues from the new spot.
          if (at < view.left || at > view.left + view.width)
            strip.scrollLeft = (at - view.width / 2) * strip.scrollWidth;
          drag.current = { x: e.clientX, scroll: strip.scrollLeft };
          strip.classList.add("dragging");
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const strip = target.current,
            width = track.current?.clientWidth;
          if (!drag.current || !strip || !width) return;
          strip.scrollLeft =
            drag.current.scroll +
            ((e.clientX - drag.current.x) / width) * strip.scrollWidth;
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onKeyDown={(e) => {
          const strip = target.current;
          if (!strip || !["ArrowLeft", "ArrowRight"].includes(e.key)) return;
          e.preventDefault();
          strip.scrollBy({
            left: (e.key === "ArrowLeft" ? -1 : 1) * (strip.clientWidth / 3),
            behavior: "smooth",
          });
        }}
      >
        {marker > 0 ? (
          <i
            className="chart-scroll-marker"
            style={{ left: `${marker * 100}%` }}
          />
        ) : null}
        <span
          className="chart-thumb"
          style={{ left: `${view.left * 100}%`, width: `${view.width * 100}%` }}
        />
      </div>
      <span>{label(last)}</span>
    </div>
  );
}
function EditTransaction({
  transaction: t,
  demo,
  onSaved,
}: {
  transaction: ClassifiedTransaction;
  demo: boolean;
  onSaved: () => void;
}) {
  const [category, setCategory] = useState<Category | null>(t.categoryOverride),
    [treatment, setTreatment] = useState<Treatment>(t.treatment),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  const isIncome =
    treatment === "income" ||
    (treatment === "auto" && t.excludedReason === "收入");
  const choices = isIncome ? incomeCategories : categories;
  const picked = category && choices.includes(category) ? category : null;
  async function save() {
    setSaving(true);
    try {
      const response = await fetch("/api/transactions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: t.id, category: picked, treatment }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "未能保存。");
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="edit-content">
      <div className="eyebrow">交易详情</div>
      <h2>{t.name}</h2>
      <div className="edit-amount">{fmt(t.amount, t.currency)}</div>
      <p>
        {t.date} · {t.pending ? "待入账" : "已入账"}
      </p>
      <label>
        {isIncome ? "收入来源" : "消费分类"}
        <select
          value={picked ?? ""}
          onChange={(e) =>
            setCategory((e.target.value || null) as Category | null)
          }
        >
          <option value="">
            自动分类
            {choices.includes(t.category) ? `（${t.category}）` : ""}
          </option>
          {choices.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label>
        统计方式
        <select
          value={treatment}
          onChange={(e) => setTreatment(e.target.value as Treatment)}
        >
          <option value="auto">自动判断</option>
          <option value="expense">计入消费 / 退款</option>
          <option value="transfer">转账或信用卡还款 · 不计入消费</option>
          <option value="income">收入（工资、家人转账、借款等）</option>
        </select>
      </label>
      <p className="small">
        E-Transfer
        也可能是房租或消费，因此不会仅凭名称自动排除。你可以在这里确认。
      </p>
      {error ? (
        <p role="alert" className="error-text">
          {error}
        </p>
      ) : null}
      {demo ? (
        <div className="notice">
          演示数据仅供预览，返回我的账本后可保存分类调整。
        </div>
      ) : (
        <button
          className="primary wide"
          disabled={saving}
          onClick={() => void save()}
        >
          {saving ? (
            <LoaderCircle size={16} className="spin" />
          ) : (
            <Check size={16} />
          )}
          保存调整
        </button>
      )}
    </div>
  );
}
