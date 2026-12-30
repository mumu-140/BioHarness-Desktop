//! 对话工作台：选中项目就能直接发问，0 条研究也不再死锁。
//!
//! v0.3.0 的病根是「只有点进一条已登记研究才有输入框」。这里把输入框放回首屏：Project 一开，
//! 入口分支（owner 建项目时给的 `cells[0]`）就是上下文；本机 Receptor 由壳层按需拉起，
//! 用户不再需要抄 `url / tokenFile / runId`。
//!
//! 渲染只照抄事件投影（`conversationView.ts`）的结论：模型文字来自 `model.delta` 与权威
//! `assistant.message`，工具卡片来自 `tool.result`，回合脚标来自 `run.ended`，没有 `run.ended`
//! 就是「可续传」，不判成功。

import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";

import { ResearchAlertBanners } from "@bioharness/shared-ui";
import { parseRunStreamEnd } from "@bioharness/owner-contracts";

import {
  EMPTY_CONVERSATION,
  applyFrame,
  endingLine,
  layersOfConversation,
  replayLedger,
  stalledReason,
  type ChatMessage,
  type ConversationPhase,
  type ConversationState,
  type ToolCard,
} from "./conversationView.js";
import { busyLabel, useElapsed } from "./elapsed.js";
import {
  continueTurn,
  conversationLedger,
  localReceptorStatus,
  receptorInterrupt,
  startLocalReceptor,
  startTurn,
  streamRunEvents,
  toBridgeError,
  type LocalReceptorStatus,
} from "./ipc.js";

export interface UnboundRequest {
  readonly requestId: string;
  readonly question: string | null;
}

export interface ConversationWorkbenchProps {
  readonly rawProfile: string;
  /** Absolute Project root; `null` means no Project is open yet. */
  readonly root: string | null;
  /** `null` asks for a plain conversation (`mode: "chat"`), which binds no science scope. */
  readonly cellId: string | null;
  readonly cellName: string | null;
  /** Latest request Core recorded here that no branch owns yet — one click to archive it. */
  readonly unbound: UnboundRequest | null;
  readonly onArchive: (requestId: string) => Promise<string>;
  /** A turn reached `run.ended`: refresh the branch list and Core's `now`. */
  readonly onTurnEnd: () => void;
  /** Model route status; `false` shows the one-line pointer into Settings. */
  readonly modelConfigured: boolean | null;
  readonly onOpenSettings: () => void;
  /** A different Project/branch needs a fresh transcript. */
  readonly resetKey: string;
  /** Reopen this conversation from the Ledger (left-rail session switch), or `null` for a new one. */
  readonly conversationId?: string | null;
  /** Report the conversation id a turn actually opened, so the left rail can list it. */
  readonly onConversation?: (conversationId: string) => void;
  /** Report tool cards upward for the right rail's 执行与工具 tab. */
  readonly onTools?: (tools: readonly ToolCard[]) => void;
}

const STREAM_MS = 120_000;

function Bubble({ message }: { readonly message: ChatMessage }): ReactElement {
  if (message.role === "user") {
    return (
      <li className="bh-msg bh-msg--user" data-testid="chat-message-user">
        <span className="bh-msg-who">我</span>
        <p className="bh-msg-text">{message.text}</p>
      </li>
    );
  }
  return (
    <li className="bh-msg bh-msg--model" data-testid="chat-message-model">
      <span className="bh-msg-who">BioHarness</span>
      <p className="bh-msg-text">
        {message.text}
        {message.streaming && <span className="bh-caret" aria-hidden="true" />}
      </p>
    </li>
  );
}

function ToolRow({ card }: { readonly card: ToolCard }): ReactElement {
  const status = card.ok === null ? "调用中" : card.ok ? "OK" : "ERROR";
  return (
    <li>
      <details className="bh-tool" data-testid="chat-tool" data-ok={card.ok === null ? "pending" : card.ok ? "true" : "false"} open={card.error}>
        <summary className="bh-tool-head">
          <span className={`bh-tool-badge bh-tool-badge--${card.error ? "error" : card.ok === null ? "pending" : "ok"}`}>
            {status}
          </span>
          <span className="bh-tool-name">{card.tool}</span>
          <span className="bh-tool-server">{card.server}</span>
          {card.state !== null && <span className="bh-tool-state">{card.state}</span>}
        </summary>
        <div className="bh-tool-body">
          <p className="bh-tool-line">
            <code className="bh-mono">{card.callId}</code>
          </p>
          {card.resultRef !== null && <p className="bh-tool-line">结果引用：{card.resultRef}</p>}
          {card.resultRef === null && card.ok === false && (
            <p className="bh-tool-line">owner 没有给结果引用，报错原文在事件流里（设置 → Core 与系统诊断）。</p>
          )}
        </div>
      </details>
    </li>
  );
}

export function ConversationWorkbench({
  rawProfile,
  root,
  cellId,
  cellName,
  unbound,
  onArchive,
  onTurnEnd,
  modelConfigured,
  onOpenSettings,
  resetKey,
  conversationId = null,
  onConversation,
  onTools,
}: ConversationWorkbenchProps): ReactElement {
  const [convo, setConvo] = useState<ConversationState>(EMPTY_CONVERSATION);
  const [draft, setDraft] = useState("");
  const [phase, setPhase] = useState<ConversationPhase>("idle");
  const [streamTimedOut, setStreamTimedOut] = useState(false);
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [service, setService] = useState<LocalReceptorStatus | null>(null);
  const [archiveNote, setArchiveNote] = useState<string | null>(null);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [interruptBusy, setInterruptBusy] = useState(false);
  const [ledgerNote, setLedgerNote] = useState<string | null>(null);
  const mounted = useRef(true);
  const busy = phase === "starting" || phase === "following";
  const seconds = useElapsed(busy);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // A different Project or branch is a different transcript: the old frames belong to nobody here.
  useEffect(() => {
    setConvo(EMPTY_CONVERSATION);
    setDraft("");
    setPhase("idle");
    setStreamTimedOut(false);
    setLabel("");
    setError(null);
    setArchiveNote(null);
  }, [resetKey]);

  // Adopt a Receptor the shell already owns, so the panel does not start a second one.
  useEffect(() => {
    void localReceptorStatus()
      .then((status) => {
        if (mounted.current && status.running === true) {
          setService(status);
        }
      })
      .catch(() => {
        // No shell state to adopt (preview build): the first send starts one instead.
      });
  }, []);

  // Switching sessions replays the owner's own history instead of trusting a stale transcript.
  useEffect(() => {
    if (conversationId === null) {
      return;
    }
    if (conversationId === convo.conversationId) {
      return;
    }
    let live = true;
    setLedgerNote("正在从 Ledger 还原这一支会话…");
    void (async () => {
      try {
        const status = service ?? (await localReceptorStatus().catch(() => null));
        if (status === null || status.running !== true || status.url === undefined || status.tokenFile === undefined) {
          if (live) setLedgerNote("本机 Receptor 没在运行：先发一句把服务拉起来，再切回来读历史。");
          return;
        }
        const raw = await conversationLedger(rawProfile, status.url, status.tokenFile, conversationId);
        const replayed = replayLedger(raw);
        if (!live) return;
        if (replayed === null) {
          setLedgerNote("Ledger 返回的文档读不懂，历史未还原（不当成空会话）。");
          return;
        }
        setConvo(replayed.state);
        setPhase("idle");
        setLedgerNote(`已从 Ledger 还原：${replayed.summary.runCount} 轮 · ${replayed.summary.eventCount} 帧`);
      } catch (caught: unknown) {
        if (live) setLedgerNote(`还原会话失败：${toBridgeError(caught).message}`);
      }
    })();
    return () => {
      live = false;
    };
  }, [conversationId, convo.conversationId, rawProfile, service]);

  useEffect(() => {
    onTools?.(convo.tools);
  }, [convo.tools, onTools]);

  const ensureService = useCallback(
    async (workspace: string): Promise<{ url: string; tokenFile: string }> => {
      const running = service ?? (await localReceptorStatus().catch(() => null));
      if (running !== null && running.running === true && running.url !== undefined && running.tokenFile !== undefined) {
        setService(running);
        return { url: running.url, tokenFile: running.tokenFile };
      }
      setLabel("正在拉起本机 Receptor…");
      const started = await startLocalReceptor(rawProfile, workspace);
      setService(started);
      if (started.running !== true || started.url === undefined || started.tokenFile === undefined) {
        throw new Error("本机 Receptor 没有就绪：先到「设置 → 模型与 API 路由」填好模型并测通");
      }
      return { url: started.url, tokenFile: started.tokenFile };
    },
    [rawProfile, service],
  );

  const follow = useCallback(async (url: string, tokenFile: string, runId: string): Promise<void> => {
    setPhase("following");
    setStreamTimedOut(false);
    setLabel("已受理，正在实时读事件流…");
    try {
      const raw = await streamRunEvents(
        rawProfile,
        url,
        tokenFile,
        runId,
        null,
        STREAM_MS,
        (frame) => {
          if (!mounted.current) return;
          setConvo((current) => applyFrame(current, frame));
        },
        (message) => {
          if (mounted.current) setError(message);
        },
      );
      const end = parseRunStreamEnd(raw);
      if (!mounted.current) return;
      setPhase(end.cleanEnd ? "ended" : "stalled");
      setStreamTimedOut(end.timedOut);
      setLabel("");
      if (end.cleanEnd) onTurnEnd();
    } catch (caught: unknown) {
      // A transport break is "可续传", not a failure of the science: say which one happened.
      if (mounted.current) {
        setError(toBridgeError(caught).message);
        setPhase("stalled");
        setLabel("");
      }
    }
  }, [onTurnEnd, rawProfile]);

  const send = useCallback(async () => {
    const text = draft.trim();
    if (text === "") return;
    if (root === null) {
      setError("先在左栏「打开项目文件夹」选一个 Project：对话需要一个归属");
      return;
    }
    setError(null);
    setArchiveNote(null);
    setPhase("starting");
    setDraft("");
    const optimistic: ConversationState = {
      ...convo,
      messages: [...convo.messages, { id: `local-${convo.messages.length}`, role: "user", text, streaming: false }],
    };
    setConvo(optimistic);
    try {
      const { url, tokenFile } = await ensureService(root);
      setLabel(convo.conversationId === null ? "正在开这一轮…" : "正在把这一句发进这一支会话…");
      if (convo.conversationId === null) {
        const started = await startTurn(rawProfile, {
          url,
          tokenFile,
          userMessage: text,
          mode: cellId === null ? "chat" : "research",
          ...(root === "" ? {} : { projectRoot: root }),
          ...(cellId === null ? {} : { cellId }),
        });
        if (started.run_id === undefined) {
          throw new Error("owner 受理了但没有返回 run id，读不到这一轮的收尾");
        }
        setConvo((current) => ({ ...current, runId: started.run_id ?? null, conversationId: started.conversation_id ?? null }));
        if (started.conversation_id !== undefined && started.conversation_id !== "") {
          onConversation?.(started.conversation_id);
        }
        await follow(url, tokenFile, started.run_id);
        return;
      }
      const raw = JSON.parse(await continueTurn(rawProfile, url, tokenFile, convo.conversationId, text)) as {
        ok?: boolean;
        error?: string;
        run_id?: string;
        duplicate?: boolean;
      };
      if (raw.ok === false) {
        throw new Error(raw.error ?? "owner 拒绝续跑，但没有给出原因");
      }
      if (raw.run_id === undefined) {
        throw new Error("续跑已受理但没有返回 run id，读不到这一轮的收尾");
      }
      setConvo((current) => ({ ...current, runId: raw.run_id ?? null }));
      await follow(url, tokenFile, raw.run_id);
    } catch (caught: unknown) {
      if (!mounted.current) return;
      setError(toBridgeError(caught).message);
      setPhase("idle");
      setLabel("");
      setDraft(text);
    }
  }, [cellId, convo, draft, ensureService, follow, onConversation, rawProfile, root]);

  const archive = useCallback(async () => {
    if (unbound === null) return;
    setArchiveBusy(true);
    setArchiveNote(null);
    try {
      setArchiveNote(await onArchive(unbound.requestId));
    } catch (caught: unknown) {
      setArchiveNote(`归档失败：${toBridgeError(caught).message}`);
    } finally {
      if (mounted.current) setArchiveBusy(false);
    }
  }, [onArchive, unbound]);

  const interrupt = useCallback(async () => {
    if (convo.runId === null) return;
    const status = service ?? (await localReceptorStatus().catch(() => null));
    if (status === null || status.running !== true || status.url === undefined || status.tokenFile === undefined) {
      setError("本机 Receptor 不在运行：没有可中断的轮次");
      return;
    }
    setInterruptBusy(true);
    try {
      await receptorInterrupt(rawProfile, status.url, status.tokenFile, convo.runId);
      setLabel("已请求中断：等 owner 自己收尾，不当作已停止");
    } catch (caught: unknown) {
      setError(`中断失败：${toBridgeError(caught).message}`);
    } finally {
      if (mounted.current) setInterruptBusy(false);
    }
  }, [convo.runId, rawProfile, service]);

  // A read window that ran out is not a failed run: the owner keeps going. "接着读" reopens the
  // same run's stream instead of starting a new turn, so nothing is re-sent.
  const resume = useCallback(async () => {
    if (convo.runId === null) return;
    if (root === null) {
      setError("这一轮没有归属项目：先打开项目文件夹，再接着读");
      return;
    }
    setError(null);
    setPhase("starting");
    setStreamTimedOut(false);
    try {
      const { url, tokenFile } = await ensureService(root);
      await follow(url, tokenFile, convo.runId);
    } catch (caught: unknown) {
      if (!mounted.current) return;
      setError(`接着读失败：${toBridgeError(caught).message}`);
      setPhase("stalled");
      setLabel("");
    }
  }, [convo.runId, ensureService, follow, root]);

  const layers = layersOfConversation(convo, phase);
  const stalled = stalledReason(convo, phase, streamTimedOut);
  const canResume = phase === "stalled" && convo.runId !== null;
  const canInterrupt = (phase === "following" || phase === "stalled") && convo.runId !== null;

  return (
    <section className="bh-chat" data-testid="conversation-workbench">
      <header className="bh-chat-head">
        <span
          className="bh-chat-bar"
          data-mode={cellId === null ? "plain" : "research"}
          aria-hidden="true"
        />
        <div className="min-w-0 bh-chat-heading">
          <p className="bh-chat-title">
            {root === null ? "还没有打开项目" : cellName === null ? "普通对话（无科学范围）" : `研究分支 · ${cellName}`}
          </p>
          <p className="bh-chat-sub">
            {root === null
              ? "打开项目文件夹后，这里就是首屏对话区"
              : cellId === null
                ? "不触发 Core、不写任何科学范围"
                : "提问即开一轮；回合结束才会写进 Core 与分支"}
          </p>
        </div>
        <p className="bh-chat-layers" data-testid="chat-layers">
          <span className="bh-layer">传输 · {layers.transport}</span>
          <span className="bh-layer">执行 · {layers.execution}</span>
          <span className="bh-layer bh-layer--science">科学 · {layers.science}</span>
        </p>
      </header>

      {modelConfigured === false && (
        <div className="bh-chat-guide" data-testid="model-guide">
          <span>还没有可用的模型路由：本机 Receptor 起不来，对话框发不出第一句。</span>
          <button type="button" className="bh-btn bh-btn--primary" onClick={onOpenSettings}>
            去设置模型
          </button>
        </div>
      )}

      <ResearchAlertBanners signals={convo.alerts} />

      <ul className="bh-transcript" data-testid="chat-transcript">
        {convo.messages.length === 0 && convo.tools.length === 0 && (
          <li className="bh-chat-empty">
            <p className="bh-chat-empty-title">
              {root === null ? "先打开一个 Project" : "这一支还没有对话"}
            </p>
            <p className="bh-chat-empty-body">
              {root === null
                ? "左栏「打开项目文件夹」会先问 owner 这里是不是 Project；不是可以就地初始化。"
                : "直接在下面写出你的研究问题——0 条研究也能发第一句，不需要先选 Cell 或手填 ID。"}
            </p>
          </li>
        )}
        {convo.messages.map((message) => (
          <Bubble key={message.id} message={message} />
        ))}
        {convo.tools.length > 0 && (
          <li>
            <ul className="bh-tools">
              {convo.tools.map((card) => (
                <ToolRow key={card.callId} card={card} />
              ))}
            </ul>
          </li>
        )}
      </ul>

      {convo.ending !== null && (
        <p className="bh-chat-ending" data-testid="chat-ending">
          {endingLine(convo.ending)}
        </p>
      )}
      {stalled !== null && <p className="bh-chat-stalled">{stalled}</p>}
      {convo.error !== null && <p className="bh-chat-error">{convo.error}</p>}
      {convo.refusedFrames > 0 && (
        <p className="bh-chat-stalled">
          有 {convo.refusedFrames} 帧没能投影（重复、跨回合或格式不对），已丢弃，不影响本回合。
        </p>
      )}

      {unbound !== null && (
        <div className="bh-chat-archive" data-testid="chat-archive">
          <span className="min-w-0 truncate">
            Core 记了一条还没归属的请求：<code className="bh-mono">{unbound.requestId}</code>
            {unbound.question === null ? "" : ` · ${unbound.question}`}
          </span>
          <button
            type="button"
            className="bh-btn"
            disabled={archiveBusy || cellId === null}
            onClick={() => void archive()}
          >
            {archiveBusy ? "归档中…" : "归档到当前分支"}
          </button>
        </div>
      )}
      {archiveNote !== null && <p className="bh-chat-stalled">{archiveNote}</p>}

      <form
        className="bh-composer"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <textarea
          className="bh-composer-input"
          data-testid="chat-composer"
          value={draft}
          placeholder={
            root === null
              ? "先打开项目文件夹…"
              : "写清这一轮要问什么（Cmd/Ctrl + Enter 发送，Cmd/Ctrl + . 中断）"
          }
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void send();
            }
            if (event.key === "." && (event.metaKey || event.ctrlKey) && phase === "following") {
              event.preventDefault();
              void interrupt();
            }
          }}
        />
        <div className="bh-composer-foot">
          <span className="bh-composer-mode">
            {cellId === null ? "Chat · 无科学范围" : `Research · ${cellName ?? "入口分支"}`}
          </span>
          <span className="bh-composer-hint">
            {label === "" ? (busy ? busyLabel("处理中…", seconds) : "") : busyLabel(label, seconds)}
          </span>
          {canResume && (
            <button
              type="button"
              className="bh-btn"
              data-testid="chat-resume"
              onClick={() => void resume()}
            >
              接着读这一轮
            </button>
          )}
          {canInterrupt && (
            <button
              type="button"
              className="bh-btn"
              data-testid="chat-interrupt"
              disabled={interruptBusy}
              onClick={() => void interrupt()}
            >
              {interruptBusy ? "中断中…" : "中断"}
            </button>
          )}
          <button
            type="submit"
            className="bh-btn bh-btn--primary"
            disabled={busy || draft.trim() === "" || root === null}
            data-testid="chat-send"
          >
            {busy ? "运行中…" : "发送"}
          </button>
        </div>
      </form>

      {ledgerNote !== null && <p className="bh-chat-stalled">{ledgerNote}</p>}
      {error !== null && <p className="bh-chat-error">{error}</p>}
    </section>
  );
}
