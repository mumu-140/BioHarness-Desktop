/**
 * 「会话恢复」面板：硬 kill 之后，界面唯一诚实的做法是问 Ledger 刚才发生了什么。
 *
 * 这里不猜「最近一次对话」。面板按当前选中的 Cell 读取运行时记录，把被中断的运行原样
 * 标成 INTERRUPTED，并允许两件事：回看它的事件流（可续传），以及在该会话上继续一轮
 * 真正的新输入。重放旧轮次是被明确拒绝的——owner 侧不接受空消息。
 */
import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";

import { continueTurn, listRuns, recoverTurn, toBridgeError, type RunListing,
  type IntakeReceipt } from "./ipc.js";
import { SubmissionGate } from "./submission.js";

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
    return "border-slate-300 bg-slate-50 text-slate-700";
  }
  if (state === INTERRUPTED) {
    return "border-amber-300 bg-amber-50 text-amber-900";
  }
  if (state === "FAILED" || state === "CANCELLED") {
    return "border-rose-300 bg-rose-50 text-rose-900";
  }
  return "border-sky-300 bg-sky-50 text-sky-900";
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
  const [recovered, setRecovered] = useState<IntakeReceipt | null>(null);
  const gate = useRef(new SubmissionGate());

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
    setRecovered(null);
    if (!ready) {
      setRuns(null);
      setTotal(0);
      return;
    }
    void load();
  }, [ready, load]);

  const resume = useCallback(async (clickCount: number) => {
    if (target === null || draft.trim().length === 0) {
      return;
    }
    const submissionId = gate.current.begin(clickCount);
    if (submissionId === null) return;
    setBusy(true);
    setError(null);
    setReceipt(null);
    setRecovered(null);
    try {
      const answer = await continueTurn(rawProfile, url, tokenFile, target, draft, submissionId);
      setReceipt(answer);
      setDraft("");
      await load();
    } catch (caught) {
      setError(toBridgeError(caught).message);
    } finally {
      gate.current.end();
      setBusy(false);
    }
  }, [target, draft, rawProfile, url, tokenFile, load]);

  const recover = async (retry: boolean, clickCount: number): Promise<void> => {
    if (gate.current.begin(clickCount) === null) return;
    setBusy(true);
    setError(null);
    try {
      setRecovered(await recoverTurn(rawProfile, url, tokenFile, retry ? draft : null,
        retry ? recovered?.submission_key ?? null : null));
    } catch (caught: unknown) {
      setError(toBridgeError(caught).message);
    } finally {
      gate.current.end();
      setBusy(false);
    }
  };

  if (projectRoot === null || cellId === null) {
    return (
      <p className="text-xs text-slate-600">
        先在「控制台」选中一个 Cell：会话恢复只按 Cell 范围读取，不从「最近一次对话」猜。
      </p>
    );
  }

  if (tokenFile.trim().length === 0) {
    return (
      <p className="text-xs text-slate-600">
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
          className="rounded-md border border-slate-300 px-3 py-1.5 text-xs text-slate-700 disabled:opacity-50"
        >
          {busy ? "读取中…" : "刷新运行记录"}
        </button>
        <button type="button" disabled={busy} onClick={(event) => void recover(false, event.detail)} className="bh-btn">
          查询上一提交回执
        </button>
        <span className="text-[11px] text-slate-500">
          {runs === null ? "尚未读取" : `${cellId} 共 ${total} 次运行，列出最近 ${runs.length} 次`}
        </span>
        {error !== null && <span className="text-xs text-amber-700">{error}</span>}
      </div>

      {recovered !== null && (
        <div className="mt-2 break-all text-xs text-slate-600">
          Owner 上一提交：{recovered.intake_state}
          {recovered.run_id !== undefined && ` · ${recovered.run_id}`}
          {recovered.conversation_id !== undefined && ` · ${recovered.conversation_id}`}
          {recovered.run_state !== undefined && ` · 执行 ${recovered.run_state}`}
          {recovered.context !== undefined && ` · 原目标 ${JSON.stringify(recovered.context)}`}
          {recovered.intake_state === "ABSENT" && (
            <div>
              <input className="bh-input" value={draft} placeholder="重新输入原提交的完整消息"
                onChange={(event) => setDraft(event.target.value)} />
              <button type="button" disabled={busy || draft.trim() === ""} className="bh-btn"
                onClick={(event) => void recover(true, event.detail)}>
                使用原目标重试同一次提交
              </button>
            </div>
          )}
        </div>
      )}

      {interrupted.length > 0 && (
        <p className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          有 {interrupted.length} 次运行没有正常收尾。owner 重启时已把它们记为 INTERRUPTED：
          不重放旧轮次，也不假装成功；要接着做，就在对应会话上给一条新输入。
        </p>
      )}

      {runs !== null && runs.length > 0 && (
        <ul className="mt-3 space-y-1">
          {runs.map((run) => (
            <li
              key={run.run_id}
              className="flex flex-wrap items-center gap-2 rounded border border-slate-200 px-2 py-1 text-[11px]"
            >
              <span className={`rounded border px-1.5 py-0.5 ${stateTone(run.state)}`}>
                {run.state}
              </span>
              <span className="text-slate-500">{run.mode}</span>
              <span className="font-mono text-slate-700">{run.run_id.slice(0, 18)}…</span>
              <span className="text-slate-400">{run.started_at}</span>
              {run.last_event_seq !== null && (
                <span className="text-slate-400">事件至 #{run.last_event_seq}</span>
              )}
              {run.reason !== null && <span className="text-slate-500">{run.reason}</span>}
              {run.state !== "FINISHED" && (
                <button
                  type="button"
                  onClick={() => {
                    setTarget(run.conversation_id);
                    setReceipt(null);
                  }}
                  className={`ml-auto rounded border px-2 py-0.5 ${
                    target === run.conversation_id
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-300 text-slate-700"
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
        <p className="mt-3 text-xs text-slate-600">
          这个 Cell 还没有运行记录。上面「读取事件流」需要先有一次真实运行。
        </p>
      )}

      {target !== null && (
        <div className="mt-4 rounded-md border border-slate-200 p-3">
          <p className="text-xs text-slate-600">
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
              onClick={(event) => void resume(event.detail)}
              disabled={busy || draft.trim().length === 0}
              className="bh-btn bh-btn--primary disabled:opacity-50"
            >
              {busy ? "提交中…" : "提交并续跑"}
            </button>
            {receipt !== null && (
              <span className="break-all text-[11px] text-slate-500">owner 回执：{receipt}</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
