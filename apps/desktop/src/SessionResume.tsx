/**
 * 「会话恢复」面板：硬 kill 之后，界面唯一诚实的做法是问 Ledger 刚才发生了什么。
 *
 * 这里不猜「最近一次对话」。面板按当前选中的 Cell 读取运行时记录，把被中断的运行原样
 * 标成 INTERRUPTED，并允许两件事：回看它的事件流（可续传），以及在该会话上继续一轮
 * 真正的新输入。重放旧轮次是被明确拒绝的——owner 侧不接受空消息。
 */
import { useCallback, useEffect, useState, type ReactElement } from "react";

import { continueTurn, listRuns, toBridgeError, type RunListing } from "./ipc.js";

interface SessionResumeProps {
  readonly rawProfile: string;
  readonly url: string;
  readonly tokenFile: string;
  readonly projectRoot: string | null;
  readonly cellId: string | null;
}

const INTERRUPTED = "INTERRUPTED";

function stateTone(state: string): string {
  if (state === "FINISHED") {
    return "border-[var(--bh-line-strong)] bg-[var(--bh-surface-soft)] text-[var(--bh-ink)]";
  }
  if (state === INTERRUPTED) {
    return "border-amber-300 bg-[var(--bh-warn-soft)] text-amber-900";
  }
  if (state === "FAILED" || state === "CANCELLED") {
    return "border-[var(--bh-danger)] bg-[var(--bh-danger-soft)] text-[var(--bh-danger)]";
  }
  return "border-[var(--bh-brand-ring)] bg-[var(--bh-brand-soft)] text-[var(--bh-brand-ink)]";
}

export function SessionResume({
  rawProfile,
  url,
  tokenFile,
  projectRoot,
  cellId,
}: SessionResumeProps): ReactElement {
  const [runs, setRuns] = useState<readonly RunListing[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [target, setTarget] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);

  const ready = projectRoot !== null && cellId !== null && tokenFile.trim().length > 0;

  const load = useCallback(async () => {
    if (projectRoot === null || cellId === null) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const page = await listRuns(rawProfile, url, tokenFile, projectRoot, cellId, 20);
      setRuns(page.runs);
      setTotal(page.total);
    } catch (caught) {
      setRuns(null);
      setError(toBridgeError(caught).message);
    } finally {
      setBusy(false);
    }
  }, [rawProfile, url, tokenFile, projectRoot, cellId]);

  // 换 Cell 或换 Receptor 后重新问一次；不自动轮询，避免把「看历史」变成后台流量。
  useEffect(() => {
    if (!ready) {
      setRuns(null);
      setTotal(0);
      return;
    }
    void load();
  }, [ready, load]);

  const resume = useCallback(async () => {
    if (target === null || draft.trim().length === 0) {
      return;
    }
    setBusy(true);
    setError(null);
    setReceipt(null);
    try {
      const answer = await continueTurn(rawProfile, url, tokenFile, target, draft);
      setReceipt(answer);
      setDraft("");
      await load();
    } catch (caught) {
      setError(toBridgeError(caught).message);
    } finally {
      setBusy(false);
    }
  }, [target, draft, rawProfile, url, tokenFile, load]);

  if (projectRoot === null || cellId === null) {
    return (
      <p className="text-xs text-[var(--bh-ink-soft)]">
        先在「控制台」选中一个 Cell：会话恢复只按 Cell 范围读取，不从「最近一次对话」猜。
      </p>
    );
  }

  if (tokenFile.trim().length === 0) {
    return (
      <p className="text-xs text-[var(--bh-ink-soft)]">
        填入本地 Receptor 的 token 文件绝对路径后，这里会列出该 Cell 的运行记录。
      </p>
    );
  }

  const interrupted = (runs ?? []).filter((run) => run.state !== "FINISHED");

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void load()}
          disabled={busy}
          className="rounded-md border border-[var(--bh-line-strong)] px-3 py-1.5 text-xs text-[var(--bh-ink)] disabled:opacity-50"
        >
          {busy ? "读取中…" : "刷新运行记录"}
        </button>
        <span className="text-[11px] text-[var(--bh-ink-mute)]">
          {runs === null ? "尚未读取" : `${cellId} 共 ${total} 次运行，列出最近 ${runs.length} 次`}
        </span>
        {error !== null && <span className="text-xs text-[var(--bh-warn)]">{error}</span>}
      </div>

      {interrupted.length > 0 && (
        <p className="mt-3 rounded-md border border-amber-300 bg-[var(--bh-warn-soft)] px-3 py-2 text-xs text-amber-900">
          有 {interrupted.length} 次运行没有正常收尾。owner 重启时已把它们记为 INTERRUPTED：
          不重放旧轮次，也不假装成功；要接着做，就在对应会话上给一条新输入。
        </p>
      )}

      {runs !== null && runs.length > 0 && (
        <ul className="mt-3 space-y-1">
          {runs.map((run) => (
            <li
              key={run.run_id}
              className="flex flex-wrap items-center gap-2 rounded border border-[var(--bh-line)] px-2 py-1 text-[11px]"
            >
              <span className={`rounded border px-1.5 py-0.5 ${stateTone(run.state)}`}>
                {run.state}
              </span>
              <span className="text-[var(--bh-ink-mute)]">{run.mode}</span>
              <span className="font-mono text-[var(--bh-ink)]">{run.run_id.slice(0, 18)}…</span>
              <span className="text-[var(--bh-ink-faint)]">{run.started_at}</span>
              {run.last_event_seq !== null && (
                <span className="text-[var(--bh-ink-faint)]">事件至 #{run.last_event_seq}</span>
              )}
              {run.reason !== null && <span className="text-[var(--bh-ink-mute)]">{run.reason}</span>}
              {run.state !== "FINISHED" && (
                <button
                  type="button"
                  onClick={() => {
                    setTarget(run.conversation_id);
                    setReceipt(null);
                  }}
                  className={`ml-auto rounded border px-2 py-0.5 ${
                    target === run.conversation_id
                      ? "border-[var(--bh-brand)] bg-[var(--bh-brand)] text-white"
                      : "border-[var(--bh-line-strong)] text-[var(--bh-ink)]"
                  }`}
                >
                  {target === run.conversation_id ? "已选中续跑" : "在此续跑"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {runs !== null && runs.length === 0 && (
        <p className="mt-3 text-xs text-[var(--bh-ink-soft)]">
          这个 Cell 还没有运行记录。上面「读取事件流」需要先有一次真实运行。
        </p>
      )}

      {target !== null && (
        <div className="mt-4 rounded-md border border-[var(--bh-line)] p-3">
          <p className="text-xs text-[var(--bh-ink-soft)]">
            续跑会话 <span className="font-mono">{target}</span>：给一条新的输入，旧轮次不会被重放。
          </p>
          <textarea
            className="mt-2 w-full bh-input"
            rows={3}
            placeholder="例如：接着上一轮，把 missing 的那张表也统计进去"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <div className="mt-2 flex items-center gap-3">
            <button
              type="button"
              onClick={() => void resume()}
              disabled={busy || draft.trim().length === 0}
              className="bh-btn bh-btn--primary disabled:opacity-50"
            >
              {busy ? "提交中…" : "提交并续跑"}
            </button>
            {receipt !== null && (
              <span className="break-all text-[11px] text-[var(--bh-ink-mute)]">owner 回执：{receipt}</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
