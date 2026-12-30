//! 「研究推进」——从研究详情页直接开一轮，或接着这一支的对话再发一句。
//!
//! The block owns exactly two actions: start a new research turn and continue this branch's
//! latest conversation. It never guesses a conversation: `listRuns` is asked for this Project +
//! Cell, and an empty answer is shown as "还没有对话" instead of opening one quietly. Everything
//! it displays about a run comes from the frames the owner emitted.

import { useEffect, useRef, useState, type ReactElement } from "react";

import {
  continueTurn,
  listRuns,
  readRunEvents,
  startLocalReceptor,
  startTurn,
  toBridgeError,
  type StartReceipt,
} from "./ipc.js";
import {
  busyConversationMessage,
  draftContinuePrompt,
  draftStartPrompt,
  isRunActive,
  layersOf,
  parseRunPoll,
  progressOf,
  transcriptRows,
  type RunPoll,
} from "./researchRun.js";

const POLL_WAIT_MS = 8000;
const POLL_ROUNDS = 24;

export interface ResearchRunProps {
  readonly rawProfile: string;
  readonly root: string;
  readonly cellId: string | null;
  /** The study's original question, used as the composer's starting message. */
  readonly question: string;
  /** Core's current next step, if it published one; only used to phrase "continue". */
  readonly action: string | null;
  /** Called once a turn reaches `run.ended`, so the page can re-read Core and the branch. */
  readonly onTurnEnd: () => void;
}

type Phase = "idle" | "busy" | "following" | "ended" | "stalled";

/** A tiny pause between bounded reads; the owner does the waiting, not a busy loop. */
function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function ResearchRunPanel({
  rawProfile,
  root,
  cellId,
  question,
  action,
  onTurnEnd,
}: ResearchRunProps): ReactElement {
  const [message, setMessage] = useState(() => draftStartPrompt(question));
  const [phase, setPhase] = useState<Phase>("idle");
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [poll, setPoll] = useState<RunPoll | null>(null);
  const [receipt, setReceipt] = useState<StartReceipt | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    setMessage(draftStartPrompt(question));
    setPoll(null);
    setReceipt(null);
    setPhase("idle");
    setError(null);
  }, [question]);

  const follow = async (url: string, tokenFile: string, runId: string): Promise<void> => {
    let cursor: number | null = null;
    for (let round = 0; round < POLL_ROUNDS; round += 1) {
      const parsed = parseRunPoll(
        await readRunEvents(rawProfile, url, tokenFile, runId, cursor, POLL_WAIT_MS),
      );
      if (!mounted.current) {
        return;
      }
      setPoll(parsed);
      cursor = parsed.lastEventId ?? cursor;
      const progress = progressOf(parsed);
      if (progress === "ended") {
        setPhase("ended");
        onTurnEnd();
        return;
      }
      if (progress === "stalled" && parsed.frames.length === 0) {
        // Nothing arrived at all: keep the honest "read to the deadline" wording and stop
        // polling only when the deadline repeats with no new frame.
        setPhase("stalled");
        return;
      }
      await pause(120);
    }
    if (mounted.current) {
      setPhase("stalled");
    }
  };

  const runTurn = async (kind: "start" | "continue", text: string): Promise<void> => {
    if (cellId === null) {
      setError("这条研究没有登记到分支：先把它登记进一个 Cell，再开始一轮");
      return;
    }
    if (text.trim() === "") {
      setError("先写清楚这一轮要问什么");
      return;
    }
    setError(null);
    setPoll(null);
    setReceipt(null);
    setPhase("busy");
    try {
      setLabel(kind === "start" ? "正在确保本机 Receptor 就绪…" : "正在读取这一支的对话…");
      const service = await startLocalReceptor(rawProfile, root);
      const url = service.url;
      const tokenFile = service.tokenFile;
      if (!service.running || url === undefined || tokenFile === undefined) {
        throw "本机 Receptor 没有起来：先在「执行追踪」里确认模型配置与引擎加载";
      }
      if (kind === "start") {
        setLabel("正在开这一轮…");
        const started = await startTurn(rawProfile, {
          url,
          tokenFile,
          userMessage: text,
          mode: "research",
          projectRoot: root,
          cellId,
        });
        if (started.run_id === undefined) {
          throw "owner 受理了但没有返回 run id，读不到这一轮的收尾";
        }
        setReceipt(started);
        setPhase("following");
        setLabel(`已受理 ${started.run_id}，正在读事件流…`);
        await follow(url, tokenFile, started.run_id);
        return;
      }
      setLabel("正在读这一支最近的对话…");
      const listing = await listRuns(rawProfile, url, tokenFile, root, cellId, 1);
      const latest = listing.runs[0];
      if (latest === undefined) {
        throw "这一支还没有任何对话：先「开始新问题」，不要凭空续一条不存在的会话";
      }
      if (isRunActive(latest.state)) {
        throw busyConversationMessage(latest.run_id, latest.state);
      }
      setLabel(`正在把这一句发进 ${latest.conversation_id}…`);
      const raw = JSON.parse(
        await continueTurn(rawProfile, url, tokenFile, latest.conversation_id, text),
      ) as StartReceipt;
      if (raw.ok === false) {
        throw raw.error ?? "owner 拒绝续跑，但没有给出原因";
      }
      if (raw.run_id === undefined) {
        throw "续跑已受理但没有返回 run id，读不到这一轮的收尾";
      }
      setReceipt(raw);
      setPhase("following");
      await follow(url, tokenFile, raw.run_id);
    } catch (caught: unknown) {
      if (mounted.current) {
        setError(toBridgeError(caught).message);
        setPhase("idle");
      }
    } finally {
      if (mounted.current) {
        setLabel("");
      }
    }
  };

  const layers = poll === null ? null : layersOf(poll);
  const rows = poll === null ? [] : transcriptRows(poll, 12);
  const busy = phase === "busy" || phase === "following";

  return (
    <section className="rounded-xl border border-[var(--bh-line)] bg-[var(--bh-surface)] px-3.5 py-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[11px] font-semibold text-[var(--bh-ink-mute)]">研究推进 · 直接开一轮</p>
        <p className="text-[10px] text-[var(--bh-ink-faint)]">
          写入仍由 owner 决定：这里只是发起方
        </p>
      </div>

      <textarea
        className="mt-2 h-20 w-full rounded-lg border border-[var(--bh-line)] px-2.5 py-2 text-[12px] leading-6 text-[var(--bh-ink)] outline-none focus:border-[var(--bh-brand-ring)]"
        value={message}
        placeholder="这一轮要问什么（默认用这条研究的原问题）"
        onChange={(event) => setMessage(event.target.value)}
      />

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={busy || cellId === null}
          onClick={() => void runTurn("start", message)}
          className="rounded-lg bg-[var(--bh-brand)] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-[var(--bh-brand-bright)] disabled:cursor-not-allowed disabled:bg-[var(--bh-surface-tint)]"
        >
          开始新问题
        </button>
        <button
          type="button"
          disabled={busy || cellId === null}
          onClick={() => {
            // Continue needs a message of its own: the branch's question is already recorded,
            // so the composer offers Core's own next step instead of replaying it.
            const next = message.trim() === "" ? draftContinuePrompt(action) : message;
            setMessage(next);
            void runTurn("continue", next);
          }}
          className="rounded-lg border border-[var(--bh-line)] px-2.5 py-1 text-[11px] text-[var(--bh-ink-soft)] transition hover:border-[var(--bh-line-strong)] disabled:cursor-not-allowed disabled:text-[var(--bh-ink-hint)]"
        >
          继续研究
        </button>
        {label !== "" && <span className="text-[10px] text-[var(--bh-ink-mute)]">{label}</span>}
      </div>

      {cellId === null && (
        <p className="mt-2 text-[10px] leading-5 text-[var(--bh-warn)]">
          这条研究还没有登记到分支：没有 Cell 就没有写归属，这一块先不发起。
        </p>
      )}
      {error !== null && (
        <p className="mt-2 rounded-md border border-amber-200 bg-[var(--bh-warn-soft)] px-2 py-1 text-[11px] leading-5 text-amber-900">
          {error}
        </p>
      )}

      {(receipt !== null || layers !== null) && (
        <div className="mt-2.5 space-y-1.5">
          <p className="flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--bh-ink-mute)]">
            {receipt?.run_id !== undefined && <code className="font-mono">{receipt.run_id}</code>}
            {receipt?.conversation_id !== undefined && (
              <code className="font-mono text-[var(--bh-ink-faint)]">{receipt.conversation_id}</code>
            )}
            {receipt?.duplicate === true && <span>（重复点击，同一轮）</span>}
          </p>
          {layers !== null && (
            <p className="flex flex-wrap items-center gap-1.5 text-[10px]">
              <span className="rounded-full bg-[var(--bh-surface-tint)] px-2 py-0.5 text-[var(--bh-ink-soft)]">
                传输 · {layers.transport}
              </span>
              <span className="rounded-full bg-[var(--bh-surface-tint)] px-2 py-0.5 text-[var(--bh-ink-soft)]">
                执行 · {layers.execution}
              </span>
              <span className="rounded-full bg-[var(--bh-brand-soft)] px-2 py-0.5 text-[var(--bh-brand-ink)]">
                科学 · {layers.science}
              </span>
            </p>
          )}
          {rows.length > 0 && (
            <ul className="max-h-40 space-y-1 overflow-auto">
              {rows.map((row, index) => (
                <li
                  key={`${row.id ?? "x"}-${index}`}
                  className="flex items-baseline gap-2 overflow-hidden rounded border border-[var(--bh-line)] px-2 py-1 text-[10px] text-[var(--bh-ink-soft)]"
                >
                  <span className="shrink-0 text-[var(--bh-ink-faint)]">#{row.id ?? "-"}</span>
                  <span className="shrink-0 font-medium text-[var(--bh-ink-strong)]">{row.event}</span>
                  <span className="truncate text-[var(--bh-ink-mute)]">{row.data.slice(0, 160)}</span>
                </li>
              ))}
            </ul>
          )}
          {phase === "ended" && (
            <p className="text-[10px] leading-5 text-[var(--bh-ok-ink)]">
              这一轮收到 run.ended，上方阶段与证据已按 owner 的回执重读。
            </p>
          )}
          {phase === "stalled" && (
            <p className="text-[10px] leading-5 text-[var(--bh-warn)]">
              这一轮读到时限即停：宿主上的运行不受影响，重新点一次可以接着读。
            </p>
          )}
        </div>
      )}
    </section>
  );
}
