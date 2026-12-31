"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  usePlaidLink,
  type PlaidLinkOnSuccess,
  type PlaidLinkOnExit,
} from "react-plaid-link";
import { ArrowUpRight, LoaderCircle, ShieldCheck } from "lucide-react";
export default function LinkBank({
  itemId,
  onComplete,
  resume = false,
}: {
  itemId?: string;
  onComplete: () => void;
  resume?: boolean;
}) {
  const [token, setToken] = useState<string | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [saving, setSaving] = useState(false),
    [environment, setEnvironment] = useState<"sandbox" | "production">(
      "sandbox",
    ),
    [redirect, setRedirect] = useState<string>();
  const pending = useRef<{
      publicToken: string | null;
      linkSessionId: string;
    } | null>(null),
    opened = useRef(false),
    container = useRef<HTMLDivElement>(null);
  const restoreDialog = useCallback(() => {
    const dialog = container.current?.closest("dialog");
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  const initialize = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(
        "/api/plaid/link-token",
        resume
          ? {}
          : {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ itemId }),
            },
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setToken(result.linkToken);
      setEnvironment(result.environment);
      if (resume) setRedirect(window.location.href);
    } catch (e) {
      setError(e instanceof Error ? e.message : "连接暂时不可用，请重试。");
    } finally {
      setLoading(false);
    }
  }, [itemId, resume]);
  useEffect(() => {
    void initialize();
  }, [initialize]);
  const save = useCallback(async () => {
    if (!pending.current) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/plaid/exchange", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...pending.current,
          publicToken: pending.current.publicToken ?? undefined,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      pending.current = null;
      setToken(null);
      onComplete();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存未完成，请重试。");
    } finally {
      setSaving(false);
    }
  }, [onComplete]);
  const onSuccess = useCallback<PlaidLinkOnSuccess>(
    (publicToken, metadata) => {
      restoreDialog();
      pending.current = {
        publicToken,
        linkSessionId: metadata.link_session_id,
      };
      void save();
    },
    [save, restoreDialog],
  );
  const onExit = useCallback<PlaidLinkOnExit>(
    (linkError) => {
      restoreDialog();
      if (linkError) setError("Plaid 连接未完成。你可以重试，或稍后再次连接。");
    },
    [restoreDialog],
  );
  const {
    open,
    ready,
    error: sdkError,
  } = usePlaidLink({
    token,
    onSuccess,
    onExit,
    ...(redirect ? { receivedRedirectUri: redirect } : {}),
  });
  useEffect(() => {
    if (resume && ready && !opened.current) {
      opened.current = true;
      open();
    }
  }, [resume, ready, open]);
  return (
    <div className="link-content" ref={container}>
      <div className="link-mark">
        <ShieldCheck size={30} />
      </div>
      <h2>
        {itemId
          ? "更新银行授权"
          : environment === "production"
            ? "添加真实银行账户"
            : "安全添加银行账户"}
      </h2>
      <p>
        在 Plaid Link
        中搜索并选择你的加拿大银行，再选择需要记账的储蓄或信用卡账户。
      </p>
      <div className="trust-box">
        <ShieldCheck size={18} />
        <span>
          只读取交易和余额。银行登录仅在 Plaid
          或银行页面完成，本应用不收集网银密码。
        </span>
      </div>
      {error || sdkError ? (
        <div className="notice error" role="alert">
          {error || "Plaid 组件加载失败，请重试。"}
        </div>
      ) : null}
      <button
        className="primary wide"
        disabled={loading || saving || (!ready && !error)}
        onClick={() => {
          if (pending.current) void save();
          else if (error && !ready) void initialize();
          else {
            container.current?.closest("dialog")?.close();
            open();
          }
        }}
      >
        {loading || saving ? (
          <LoaderCircle size={17} className="spin" />
        ) : (
          <ArrowUpRight size={17} />
        )}
        {saving
          ? "正在保存连接…"
          : loading
            ? "正在准备 Plaid…"
            : pending.current
              ? "重试保存"
              : itemId
                ? "重新授权"
                : "打开 Plaid Link"}
      </button>
      <p className="small muted">
        {environment === "production"
          ? "正在连接真实银行。登录、验证码和授权请你自己完成。"
          : "Sandbox 仅使用测试账户，请使用 Plaid 提供的测试登录。"}
      </p>
      {resume && error ? (
        <a className="text-link" href="/">
          返回账本并重新连接
        </a>
      ) : null}
    </div>
  );
}
