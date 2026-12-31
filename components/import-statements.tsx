"use client";
import { useState } from "react";
import {
  AlertCircle,
  ArrowLeftRight,
  Check,
  FileUp,
  LoaderCircle,
} from "lucide-react";
import type { Account } from "@/lib/types";

type Preview = {
  account: { id: string; label: string };
  files: { name: string; format: string; count: number; warnings: string[] }[];
  rows: {
    id: string;
    file: string;
    date: string;
    description: string;
    amount: number;
    status: "new" | "duplicate";
  }[];
  inserted?: number;
};
const money = (n: number, currency: string) =>
  new Intl.NumberFormat("en-CA", { style: "currency", currency }).format(n);

export default function ImportStatements({
  accounts,
  onComplete,
}: {
  accounts: Account[];
  onComplete: (inserted: number) => void;
}) {
  const [accountId, setAccountId] = useState(""),
    [files, setFiles] = useState<File[]>([]),
    [flip, setFlip] = useState(false),
    [preview, setPreview] = useState<Preview | null>(null),
    [skip, setSkip] = useState<Set<string>>(new Set()),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");

  async function send(options: {
    commit?: boolean;
    flip?: boolean;
    accountId?: string;
    files?: File[];
  }) {
    const body = new FormData();
    for (const f of options.files ?? files) body.append("files", f);
    body.set("accountId", options.accountId ?? accountId);
    body.set("flip", (options.flip ?? flip) ? "1" : "0");
    body.set("commit", options.commit ? "1" : "0");
    body.set("skip", JSON.stringify([...skip]));
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/import", { method: "POST", body });
      const result = await r.json();
      if (!r.ok) throw new Error(result.error);
      if (options.commit) onComplete(result.inserted ?? 0);
      else {
        setPreview(result);
        setAccountId(result.account.id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "导入失败。");
      if (!options.commit) setPreview(null);
    } finally {
      setBusy(false);
    }
  }

  const account = accounts.find(
    (a) => a.id === (preview?.account.id ?? accountId),
  );
  const fresh = preview?.rows.filter((r) => r.status === "new") ?? [];
  const chosen = fresh.filter((r) => !skip.has(r.id));
  const range = fresh.length
    ? `${fresh.reduce((a, r) => (r.date < a ? r.date : a), fresh[0].date)} 至 ${fresh.reduce((a, r) => (r.date > a ? r.date : a), fresh[0].date)}`
    : "";

  return (
    <div className="import-content">
      <div className="eyebrow">补充更早的记录</div>
      <h2>导入对账单</h2>
      <p>
        从网银下载交易 CSV 或 PDF 电子对账单，可一次选多个文件。已适配 BMO 和
        CIBC 的格式，其他银行请先核对预览再导入。
        与已同步交易重复的记录会自动跳过。文件只在本机读取。
      </p>
      <label className="field">
        导入到账户
        <select
          value={accountId}
          disabled={busy}
          onChange={(e) => {
            setAccountId(e.target.value);
            if (files.length) void send({ accountId: e.target.value });
          }}
        >
          <option value="">自动识别（按 CSV 中的卡号）</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.institution} · {a.name} {a.mask ? `··${a.mask}` : ""}
            </option>
          ))}
        </select>
      </label>
      <label className={`drop-zone ${busy ? "busy" : ""}`}>
        <FileUp size={20} />
        <span>
          {files.length
            ? files.length === 1
              ? files[0].name
              : `已选择 ${files.length} 个文件`
            : "选择 CSV 或 PDF 文件"}
          <small>可多选 · 单个文件不超过 10 MB</small>
        </span>
        <input
          type="file"
          accept=".csv,.pdf,text/csv,application/pdf"
          multiple
          disabled={busy}
          onChange={(e) => {
            const picked = [...(e.target.files ?? [])];
            setFiles(picked);
            setSkip(new Set());
            setPreview(null);
            if (picked.length) void send({ files: picked });
          }}
        />
      </label>
      {error ? (
        <div className="notice error" role="alert">
          <AlertCircle size={17} />
          {error}
        </div>
      ) : null}
      {busy && !preview ? (
        <div className="import-loading">
          <LoaderCircle size={16} className="spin" />
          正在读取文件…
        </div>
      ) : null}
      {preview && account ? (
        <>
          <div className="import-summary">
            <div>
              <strong>{fresh.length}</strong> 笔新交易
              {preview.rows.length - fresh.length ? (
                <span>
                  {" "}
                  · {preview.rows.length - fresh.length} 笔已存在，将跳过
                </span>
              ) : null}
              {range ? <small>{range}</small> : null}
            </div>
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                setFlip(!flip);
                void send({ flip: !flip });
              }}
              title="如果消费显示成了收入，点这里把收支方向整体反过来"
            >
              <ArrowLeftRight size={15} />
              收支反转
            </button>
          </div>
          {preview.files.map((f) => (
            <p className="small muted file-line" key={f.name}>
              {f.name} · {f.format} · {f.count} 笔
              {f.warnings.map((w) => (
                <span className="warning-text" key={w}>
                  {" "}
                  · {w}
                </span>
              ))}
            </p>
          ))}
          {preview.rows.length ? (
            <div className="import-table">
              <table>
                <tbody>
                  {preview.rows.slice(0, 300).map((r) => (
                    <tr
                      key={r.id}
                      className={r.status === "duplicate" ? "dup" : ""}
                    >
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`导入 ${r.description}`}
                          disabled={r.status === "duplicate"}
                          checked={r.status === "new" && !skip.has(r.id)}
                          onChange={(e) => {
                            const next = new Set(skip);
                            if (e.target.checked) next.delete(r.id);
                            else next.add(r.id);
                            setSkip(next);
                          }}
                        />
                      </td>
                      <td className="date-cell">{r.date}</td>
                      <td className="import-desc">
                        {r.description}
                        {r.status === "duplicate" ? (
                          <small>已存在</small>
                        ) : null}
                      </td>
                      <td
                        className={`amount-cell ${r.amount < 0 ? "incoming" : ""}`}
                      >
                        {r.amount < 0 ? "+" : "−"}
                        {money(Math.abs(r.amount), account.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {preview.rows.length > 300 ? (
                <p className="small muted">只预览前 300 笔，导入时包括全部。</p>
              ) : null}
            </div>
          ) : null}
          <p className="small muted">
            「−」是支出，「+」是收入或退款。导入后可在交易列表里调整分类，也可以在「连接与设置」里撤销全部导入。
          </p>
          <button
            className="primary wide"
            disabled={busy || !chosen.length}
            onClick={() => void send({ commit: true })}
          >
            {busy ? (
              <LoaderCircle size={16} className="spin" />
            ) : (
              <Check size={16} />
            )}
            导入 {chosen.length} 笔到 {account.institution} ··
            {account.mask ?? ""}
          </button>
        </>
      ) : null}
    </div>
  );
}
