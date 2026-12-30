//! 对话工作台：选中项目就能直接发问，0 条研究也不再死锁。
//!
//! v0.3.0 的病根是「只有点进一条已登记研究才有输入框」。这里把输入框放回首屏：Project 一开，
//! 入口分支（owner 建项目时给的 `cells[0]`）就是上下文；本机 Receptor 由壳层按需拉起，
//! 用户不再需要抄 `url / tokenFile / runId`。
//!
//! 渲染只照抄事件投影（`conversationView.ts`）的结论：模型文字来自 `model.delta` 与权威
//! `assistant.message`，工具卡片来自 `tool.result`，回合脚标来自 `run.ended`，没有 `run.ended`
//! 就是「可续传」，不判成功。

import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from "react";

import { ResearchAlertBanners } from "@bioharness/shared-ui";
import { parseRunStreamEnd } from "@bioharness/owner-contracts";

import {
  EMPTY_CONVERSATION,
  applyFrame,
  beginRun,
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
} from "./ipc.js";
import { admissionReceipt, clearLocalStart, intakeScope, ledgerMatches, matchingService, recordLocalStart, SubmissionGate, type ReceptorEndpoint, type WorkbenchMode } from "./conversationFlow.js";

export interface UnboundRequest {
  readonly requestId: string;
  readonly question: string | null;
}

export interface ConversationWorkbenchProps {
  readonly rawProfile: string;
  /** Absolute Project root; `null` means no Project is open yet. */
  readonly root: string | null;
  /** Explicit mode: a missing research Cell is not an ordinary chat. */
  readonly mode: WorkbenchMode;
  readonly transport: "local" | "ssh";
  /** Keep history/reads visible during refresh; owner writes require reconfirmed Project scope. */
  readonly scopeFresh?: boolean;
  /** The selected research Cell (ignored for ordinary chat). */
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
  mode,
  transport,
  scopeFresh = true,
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
  const [archiveNote, setArchiveNote] = useState<string | null>(null);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [interruptBusy, setInterruptBusy] = useState(false);
  const [ledgerNote, setLedgerNote] = useState<string | null>(null);
  const [historyRead, setHistoryRead] = useState(0);
  const [lateReceiptNote, setLateReceiptNote] = useState<string | null>(null);
  const gate = useRef(new SubmissionGate());
  const [gateStatus, setGateStatus] = useState(gate.current.status);
  const convoRef = useRef(convo);
  const phaseRef = useRef(phase);
  const draftRef = useRef(draft);
  const mounted = useRef(false);
  const epoch = useRef(0);
  const selection = useRef<{ base: string; id: string | null } | null>(null);
  const drafts = useRef(new Map<string, string>());
  const interruptJob = useRef<symbol | null>(null);
  const archiveJob = useRef<symbol | null>(null);
  // Include dispatch identity as well as visible scope; never use a truncated/loading root.
  const base = JSON.stringify([transport, rawProfile, root, mode, mode === "research" ? cellId : null, resetKey]);
  const scopeKey = (scope: { base: string; id: string | null }) => JSON.stringify([scope.base, scope.id]);
  const current = (generation: number) => mounted.current && epoch.current === generation;
  const updateConvo = (next: ConversationState) => { convoRef.current = next; setConvo(next); };
  const updatePhase = (next: ConversationPhase) => { phaseRef.current = next; setPhase(next); };
  const updateDraft = (next: string) => {
    draftRef.current = next;
    if (selection.current !== null) {
      const key = scopeKey(selection.current);
      if (next === "") drafts.current.delete(key);
      else drafts.current.set(key, next);
    }
    setDraft(next);
  };
  const busy = phase === "starting" || phase === "following";
  const seconds = useElapsed(busy);
  const callbacks = useRef({ onConversation, onTurnEnd, onArchive });
  const freshness = useRef(scopeFresh);
  useLayoutEffect(() => { freshness.current = scopeFresh; }, [scopeFresh]);
  const proofProfile = useRef(rawProfile);
  useLayoutEffect(() => {
    if (proofProfile.current !== rawProfile) {
      clearLocalStart();
      proofProfile.current = rawProfile;
    }
  }, [rawProfile]);
  useLayoutEffect(() => {
    callbacks.current = { onConversation, onTurnEnd, onArchive };
  }, [onConversation, onTurnEnd, onArchive]);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; epoch.current += 1; };
  }, []);

  // Layout phase invalidates the old epoch before the new scope becomes interactive.
  // An ACK's own selection update is not a scope switch; it keeps the in-flight stream.
  useLayoutEffect(() => {
    const old = selection.current;
    const next = { base, id: conversationId };
    if (old?.base === base && old.id === conversationId) return;
    if (old?.base === base && conversationId !== null && convoRef.current.conversationId === conversationId) {
      const oldDraft = drafts.current.get(scopeKey(old));
      drafts.current.delete(scopeKey(old));
      selection.current = next;
      if (oldDraft !== undefined) drafts.current.set(scopeKey(next), oldDraft);
      return;
    }
    epoch.current += 1;
    selection.current = next;
    updateConvo(EMPTY_CONVERSATION);
    updateDraft(drafts.current.get(scopeKey(next)) ?? "");
    updatePhase("idle");
    setStreamTimedOut(false);
    setLabel("");
    setError(null);
    setLedgerNote(null);
    setArchiveNote(null);
    setArchiveBusy(false);
    setInterruptBusy(false);
    archiveJob.current = null;
    interruptJob.current = null;
  }, [base, conversationId]);

  // History is read-only. Never start/rebind a Receptor just to load a saved conversation.
  useEffect(() => {
    if (conversationId === null || conversationId === convoRef.current.conversationId || transport !== "local" || root === null) return;
    const generation = epoch.current;
    let live = true;
    const valid = () => live && current(generation);
    setLedgerNote("正在从 Ledger 还原这一支会话…");
    void (async () => {
      try {
        const status = await localReceptorStatus();
        if (!valid()) return;
        const endpoint = matchingService(status, root, rawProfile);
        if (endpoint === null) {
          setLedgerNote("当前工作区未核验普通本机 Receptor 启动回执：未知/混合服务不会被接管。历史未还原，暂不能继续发送。");
          return;
        }
        const raw = await conversationLedger(rawProfile, endpoint.url, endpoint.tokenFile, conversationId);
        if (!valid()) return;
        const replayed = replayLedger(raw);
        if (replayed === null || !ledgerMatches(replayed.summary, conversationId, mode, root, cellId)) {
          setLedgerNote("Ledger 的会话或范围不匹配、历史不完整：暂不能继续发送。");
          return;
        }
        updateConvo(replayed.state);
        updatePhase(replayed.state.runId === null ? "idle" : replayed.state.ending === null ? "stalled" : "ended");
        setLedgerNote(`已从 Ledger 还原：${replayed.summary.runCount} 轮 · ${replayed.summary.eventCount} 帧`);
      } catch (caught: unknown) {
        if (valid()) setLedgerNote(`还原会话失败：${toBridgeError(caught).message}`);
      }
    })();
    return () => { live = false; };
  }, [base, conversationId, transport, root, rawProfile, mode, cellId, historyRead]);

  useEffect(() => {
    onTools?.(convoRef.current.tools);
  }, [convo.tools, onTools]);

  const endpointFor = async (workspace: string, generation: number, allowStart: boolean): Promise<ReceptorEndpoint> => {
    if (transport !== "local" || !current(generation)) throw new Error("当前范围已切换，或尚未授权远程会话");
    if (allowStart && !freshness.current) throw new Error("当前项目范围尚未重新确认");
    const status = await localReceptorStatus();
    if (!current(generation)) throw new Error("当前范围已切换");
    if (allowStart && !freshness.current) throw new Error("当前项目范围尚未重新确认");
    const endpoint = matchingService(status, workspace, rawProfile);
    if (endpoint !== null) return endpoint;
    if (status.running !== false) throw new Error("已有 Receptor 的普通本机运行身份或工作区未核验：不会自动采用、停止或改绑未知服务");
    if (!allowStart) throw new Error("当前工作区的本机 Receptor 未连接");
    setLabel("正在拉起本机 Receptor…");
    const started = await startLocalReceptor(rawProfile, workspace);
    if (!current(generation)) throw new Error("当前范围已切换");
    if (recordLocalStart(rawProfile, workspace, started) === null) throw new Error("普通本机 Receptor 启动回执不完整或范围不匹配");
    // The shell may have stopped/replaced a service between reads. Require its
    // exact status after start, before sending anything to that endpoint.
    const fresh = await localReceptorStatus();
    if (!current(generation)) throw new Error("当前范围已切换");
    const startedEndpoint = matchingService(fresh, workspace, rawProfile);
    if (startedEndpoint === null) throw new Error("普通本机 Receptor 启动身份已变化，未发送本轮");
    return startedEndpoint;
  };

  const follow = async (endpoint: ReceptorEndpoint, runId: string, ownerConversation: string, generation: number): Promise<void> => {
    let open = true;
    let invalidFrame = false;
    const valid = () => open && current(generation) && convoRef.current.runId === runId && convoRef.current.conversationId === ownerConversation;
    if (!valid()) return;
    updatePhase("following");
    setStreamTimedOut(false);
    setLabel("已受理，正在实时读事件流…");
    try {
      const raw = await streamRunEvents(
        rawProfile, endpoint.url, endpoint.tokenFile, runId,
        convoRef.current.lastSeq, STREAM_MS,
        (frame) => {
          if (!valid() || invalidFrame) return;
          const before = convoRef.current;
          const next = applyFrame(before, frame);
          invalidFrame = next.refusedFrames !== before.refusedFrames;
          updateConvo(next);
        },
        (message) => {
          if (valid()) { invalidFrame = true; setError(message); }
        },
      );
      const end = parseRunStreamEnd(raw);
      if (!valid()) return;
      // Only a validated owner terminal frame can close the current run; stream verdict alone cannot.
      const ended = convoRef.current.ending !== null;
      updatePhase(ended ? "ended" : "stalled");
      setStreamTimedOut(end.timedOut);
      setLabel("");
      if (ended) callbacks.current.onTurnEnd();
    } catch (caught: unknown) {
      if (!valid()) return;
      setError(toBridgeError(caught).message);
      updatePhase(convoRef.current.ending === null ? "stalled" : "ended");
      setLabel("");
    } finally {
      open = false;
    }
  };

  const historyPending = conversationId !== null && conversationId !== convo.conversationId;
  const scope = intakeScope(mode, root, cellId);
  const canSend = scopeFresh && transport === "local" && root !== null && scope !== null && !historyPending &&
    !busy && gateStatus === "ready" && (convo.runId === null || convo.ending !== null) && modelConfigured !== false;

  const send = async () => {
    // The key handler and form submit share this synchronous gate. Disabled buttons alone race.
    const before = convoRef.current;
    const text = draftRef.current.trim();
    if (text === "" || !freshness.current || transport !== "local" || root === null || scope === null || modelConfigured === false ||
        (conversationId !== null && before.conversationId !== conversationId) ||
        phaseRef.current === "starting" || phaseRef.current === "following" ||
        (before.runId !== null && before.ending === null)) return;
    const token = gate.current.begin();
    if (token === null) return;
    const generation = epoch.current;
    const sentDraft = draftRef.current;
    const submittedScope = selection.current;
    setGateStatus(gate.current.status);
    setError(null);
    setArchiveNote(null);
    updatePhase("starting");
    setLabel("正在准备本轮受理…");
    let dispatched = false;
    try {
      const endpoint = await endpointFor(root, generation, true);
      if (!current(generation) || !freshness.current) throw new Error("当前范围已切换或尚未重新确认，未发送");
      setLabel(before.conversationId === null ? "正在开这一轮…" : "正在把这一句发进这一支会话…");
      dispatched = true;
      const raw = before.conversationId === null
        ? await startTurn(rawProfile, { ...endpoint, ...scope, userMessage: text })
        : await continueTurn(rawProfile, endpoint.url, endpoint.tokenFile, before.conversationId, text);
      const receipt = admissionReceipt(raw, before.conversationId);
      if (receipt === null || (!receipt.duplicate && receipt.runId === before.runId)) {
        throw new Error("未收到当前提交的完整 owner 受理回执");
      }
      if (receipt.duplicate) {
        // A historical receipt is not evidence the new text was accepted. It blocks
        // further writes even if the user has switched scopes since dispatch.
        throw new Error("owner 返回历史重复回执；本次文字未确认，请核对 Ledger，不会自动重发。");
      }
      gate.current.release(token);
      if (mounted.current) setGateStatus(gate.current.status);
      if (!current(generation)) {
        // Never attach a late ACK to the new scope or auto-replay its text. Keep a receipt
        // notice so a known admission is not silently lost from the current UI.
        if (!mounted.current) return;
        setLateReceiptNote(`先前范围的一轮已受理（${receipt.conversationId} / ${receipt.runId}），请从 owner Ledger 核对；当前会话未改变。`);
        if (submittedScope !== null) {
          const sentKey = scopeKey(submittedScope);
          const sameScope = selection.current !== null && scopeKey(selection.current) === sentKey;
          if (drafts.current.get(sentKey) === sentDraft) {
            drafts.current.delete(sentKey);
            if (sameScope && draftRef.current === sentDraft) updateDraft("");
          }
          if (sameScope && conversationId !== null) {
            // An old history read may have finished before this newly accepted run. Force
            // a fresh owner read rather than enable continuation based on that snapshot.
            epoch.current += 1;
            updateConvo(EMPTY_CONVERSATION);
            updatePhase("idle");
            setHistoryRead((attempt) => attempt + 1);
          }
        }
        return;
      }
      if (draftRef.current === sentDraft) updateDraft("");
      updateConvo(beginRun(before, receipt.runId, receipt.conversationId));
      if (before.conversationId === null) callbacks.current.onConversation?.(receipt.conversationId);
      await follow(endpoint, receipt.runId, receipt.conversationId, generation);
    } catch (caught: unknown) {
      if (dispatched) gate.current.uncertain(token);
      else gate.current.release(token);
      if (mounted.current) setGateStatus(gate.current.status);
      if (!current(generation)) return;
      setError(toBridgeError(caught).message);
      updatePhase(dispatched ? "uncertain" : before.ending === null ? "idle" : "ended");
      setLabel("");
    }
  };

  const archive = async () => {
    if (!freshness.current || transport !== "local" || mode !== "research" || cellId === null || unbound === null || archiveJob.current !== null) return;
    const generation = epoch.current;
    const job = Symbol();
    archiveJob.current = job;
    setArchiveBusy(true);
    setArchiveNote(null);
    try {
      const note = await callbacks.current.onArchive(unbound.requestId);
      if (current(generation)) setArchiveNote(note);
    } catch (caught: unknown) {
      if (current(generation)) setArchiveNote(`归档失败：${toBridgeError(caught).message}`);
    } finally {
      if (current(generation) && archiveJob.current === job) { archiveJob.current = null; setArchiveBusy(false); }
    }
  };

  const interrupt = async () => {
    const { runId, ending } = convoRef.current;
    if (transport !== "local" || root === null || runId === null || ending !== null ||
      (phaseRef.current !== "following" && phaseRef.current !== "stalled") || interruptJob.current !== null) return;
    const generation = epoch.current;
    const job = Symbol();
    interruptJob.current = job;
    setInterruptBusy(true);
    const valid = () => current(generation) && convoRef.current.runId === runId && convoRef.current.ending === null;
    try {
      const endpoint = await endpointFor(root, generation, false);
      if (!valid()) return;
      await receptorInterrupt(rawProfile, endpoint.url, endpoint.tokenFile, runId);
      if (valid()) setLabel("已请求中断：等 owner 自己收尾，不当作已停止");
    } catch (caught: unknown) {
      if (valid()) setError(`中断失败：${toBridgeError(caught).message}`);
    } finally {
      if (current(generation) && interruptJob.current === job) { interruptJob.current = null; setInterruptBusy(false); }
    }
  };

  // Resume only reads the exact admitted run, from the last validated global cursor.
  const resume = async () => {
    const { runId, conversationId: ownerConversation, ending } = convoRef.current;
    if (transport !== "local" || root === null || runId === null || ownerConversation === null || ending !== null || phaseRef.current !== "stalled") return;
    const generation = epoch.current;
    setError(null);
    updatePhase("following"); // synchronous, also prevents a repeated resume while the status read waits
    setLabel("正在接着读这一轮…");
    setStreamTimedOut(false);
    try {
      const endpoint = await endpointFor(root, generation, false);
      await follow(endpoint, runId, ownerConversation, generation);
    } catch (caught: unknown) {
      if (!current(generation)) return;
      setError(`接着读失败：${toBridgeError(caught).message}`);
      updatePhase("stalled");
      setLabel("");
    }
  };

  const layers = layersOfConversation(convo, phase);
  const stalled = stalledReason(convo, phase, streamTimedOut);
  const canResume = transport === "local" && phase === "stalled" && convo.runId !== null && convo.ending === null;
  const canInterrupt = transport === "local" && (phase === "following" || phase === "stalled") && convo.runId !== null && convo.ending === null;
  const pendingAdmission = phase === "starting" || phase === "uncertain";

  return (
    <section className="bh-chat" data-testid="conversation-workbench">
      <header className="bh-chat-head">
        <span
          className="bh-chat-bar"
          data-mode={mode === "chat" ? "plain" : "research"}
          aria-hidden="true"
        />
        <div className="min-w-0 bh-chat-heading">
          <p className="bh-chat-title">
            {root === null ? "还没有打开项目" : mode === "chat" ? "普通对话（无科学范围）" : cellId === null ? "未选择研究分支" : `研究分支 · ${cellName ?? cellId}`}
          </p>
          <p className="bh-chat-sub">
            {root === null
              ? "打开项目文件夹后，这里就是首屏对话区"
              : mode === "chat"
                ? "不触发 Core、不写任何科学范围"
                : cellId === null ? "请先选择研究分支"
                : "提问即开一轮；回合结束才会写进 Core 与分支"}
          </p>
        </div>
        <p className="bh-chat-layers" data-testid="chat-layers">
          <span className="bh-layer">传输 · {layers.transport}</span>
          <span className="bh-layer">执行 · {layers.execution}</span>
          <span className="bh-layer bh-layer--science">科学 · {layers.science}</span>
        </p>
      </header>

      {!scopeFresh && root !== null && <p className="bh-chat-stalled">当前项目范围尚未重新确认：保留历史和正在读取的轮次，暂停发送与归档。</p>}
      {transport === "ssh" && <p className="bh-chat-stalled">当前为 SSH 配置：尚无已授权的远程会话接入，工作台不会调用本机 Receptor。</p>}
      {gateStatus === "uncertain" && <p className="bh-chat-stalled" data-testid="chat-intake-unknown">
        有一轮提交的受理状态 UNKNOWN。草稿保留，须核对 owner 的确切回执；不会自动重发，也不会通过切换会话解除限制。
      </p>}
      {gateStatus === "pending" && phase !== "starting" && <p className="bh-chat-stalled">另一范围的提交仍在等待 owner 回执。</p>}
      {lateReceiptNote !== null && <p className="bh-chat-stalled">{lateReceiptNote}</p>}
      {transport === "local" && modelConfigured === false && (
        <div className="bh-chat-guide" data-testid="model-guide">
          <span>还没有可用的模型路由：本机 Receptor 起不来，对话框发不出第一句。</span>
          <button type="button" className="bh-btn bh-btn--primary" onClick={onOpenSettings}>
            去设置模型
          </button>
        </div>
      )}

      <ResearchAlertBanners signals={pendingAdmission ? { ...convo.alerts, noProgress: null, hookFailed: null, waitForUser: null } : convo.alerts} />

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

      {!pendingAdmission && convo.ending !== null && (
        <p className="bh-chat-ending" data-testid="chat-ending">
          {endingLine(convo.ending)}
        </p>
      )}
      {stalled !== null && <p className="bh-chat-stalled">{stalled}</p>}
      {!pendingAdmission && convo.error !== null && <p className="bh-chat-error">{convo.error}</p>}
      {convo.refusedFrames > 0 && (
        <p className="bh-chat-stalled">
          有 {convo.refusedFrames} 帧没能投影（重复、跨回合或格式不对），已拒绝；请从最后一条已验证事件继续读取。
        </p>
      )}

      {transport === "local" && mode === "research" && unbound !== null && (
        <div className="bh-chat-archive" data-testid="chat-archive">
          <span className="min-w-0 truncate">
            Core 记了一条还没归属的请求：<code className="bh-mono">{unbound.requestId}</code>
            {unbound.question === null ? "" : ` · ${unbound.question}`}
          </span>
          <button
            type="button"
            className="bh-btn"
            disabled={archiveBusy || cellId === null || !scopeFresh}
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
          onChange={(event) => updateDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.repeat) return;
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void send();
            }
            if (event.key === "." && (event.metaKey || event.ctrlKey) && canInterrupt) {
              event.preventDefault();
              void interrupt();
            }
          }}
        />
        <div className="bh-composer-foot">
          <span className="bh-composer-mode">
            {mode === "chat" ? "Chat · 无科学范围" : `Research · ${cellName ?? "请选择分支"}`}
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
            disabled={!canSend || draft.trim() === ""}
            data-testid="chat-send"
          >
            {busy ? "运行中…" : "发送"}
          </button>
        </div>
      </form>

      {ledgerNote !== null && <p className="bh-chat-stalled">{ledgerNote}</p>}
      {historyPending && transport === "local" && root !== null && (
        <button type="button" className="bh-btn" onClick={() => setHistoryRead((attempt) => attempt + 1)}>重新读取历史</button>
      )}
      {error !== null && <p className="bh-chat-error">{error}</p>}
    </section>
  );
}
