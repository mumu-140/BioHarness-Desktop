//! The only module allowed to touch Tauri IPC.
//!
//! Everything else in the renderer receives plain data, which keeps the UI testable in a
//! browser and keeps network policy in one place: the Rust bridge.

import { Channel, invoke } from "@tauri-apps/api/core";

import { parseRunFrame, type RunFrame } from "@bioharness/owner-contracts";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export interface BridgeError {
  readonly code: "NOT_TAURI" | "REJECTED";
  readonly message: string;
}

export function toBridgeError(error: unknown): BridgeError {
  if (typeof error === "string") {
    return { code: "REJECTED", message: error };
  }
  if (error instanceof Error) {
    return { code: "REJECTED", message: error.message };
  }
  return { code: "REJECTED", message: "桥接调用失败，未收到可读原因" };
}

/** Ask the Rust bridge to validate a profile JSON document (fail-closed). */
export async function validateProfile(raw: string): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：连接配置必须由桌面壳校验";
  }
  return invoke<string>("validate_profile", { raw });
}

/** Derive the `bh-receptor` SSH profile a stored binding dispatches through. */
export async function bindingDirectProfile(
  raw: string,
  sshTarget: string,
  sshPort: number,
  sshIdentityFile: string,
  sshKnownHosts: string,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：SSH 配置必须由桌面壳派生";
  }
  return invoke<string>("binding_direct_profile", {
    raw,
    sshTarget,
    sshPort,
    sshIdentityFile,
    sshKnownHosts,
  });
}

/** List stored hybrid bindings (the bridge validates each one as it reads). */
export async function bindingsList(): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：混合绑定必须由桌面壳校验";
  }
  return invoke<string>("bindings_list");
}

/** Validate and store one `RemoteExecutionBinding`; returns the whole updated set. */
export async function bindingSave(raw: string): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：混合绑定必须由桌面壳校验";
  }
  return invoke<string>("binding_save", { raw });
}

/** Delete one binding by id; the bridge refuses an id it never stored. */
export async function bindingDelete(bindingId: string): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：混合绑定必须由桌面壳校验";
  }
  return invoke<string>("binding_delete", { bindingId });
}

/** Ask the bridge whether this host may dispatch one remote path under a binding. */
export async function bindingAuthorize(
  raw: string | null,
  requestedPath: string,
  hostPosix: boolean,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：混合路径必须由桌面壳判定";
  }
  return invoke<string>("binding_authorize", { raw, requestedPath, hostPosix });
}

/** Hash the landed artifact inside the binding's evidence dir and compare digests. */
export async function bindingVerifyEvidence(
  raw: string,
  fileName: string,
  remoteSha256: string,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：证据核验必须由桌面壳执行";
  }
  return invoke<string>("binding_verify_evidence", { raw, fileName, remoteSha256 });
}

/** Ask the Rust bridge for the verbatim three-layer badge label. */
export async function layerBadge(
  transport: string,
  execution: string,
  scientific: string,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：状态标签必须由桌面壳生成";
  }
  return invoke<string>("layer_badge", { transport, execution, scientific });
}

/** Read Project roots from the owner over the profile's SSH channel (read-only). */
export async function discoverProjects(rawProfile: string, root: string): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：读取 owner 需要桌面壳的 SSH 通道";
  }
  return invoke<string>("discover_projects", { rawProfile, root });
}

/**
 * Ask the user for one directory in the OS picker.
 *
 * Returns `null` when the user cancels — a cancel is not an error. The picker is the OS's, so
 * the path comes back already real; the shell still asks `locate` before treating it as a root.
 */
export async function pickFolder(): Promise<string | null> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：选择文件夹需要桌面壳";
  }
  const { open } = await import("@tauri-apps/plugin-dialog");
  const picked = await open({
    directory: true,
    multiple: false,
    title: "选择研究项目文件夹",
  });
  return typeof picked === "string" && picked.length > 0 ? picked : null;
}

/** Ask the owner whether a directory is a Project, sits inside one, or is plain. */
export async function locateRoot(rawProfile: string, path: string): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：识别目录需要桌面壳";
  }
  return invoke<string>("locate_root", { rawProfile, root: path });
}

/**
 * Create a Project in a plain directory (`bh-project init`).
 *
 * The only create the shell offers, and only after the operator confirms on a directory the
 * owner already reported as plain. The owner's own refusal is surfaced verbatim.
 */
export async function initProject(
  rawProfile: string,
  root: string,
  name: string,
  question: string,
  purpose: string,
  scope: string,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：初始化 Project 需要桌面壳";
  }
  return invoke<string>("init_project", { rawProfile, root, name, question, purpose, scope });
}

/** Read the Cell list of one Project over the profile's SSH channel (read-only). */
export async function listCells(rawProfile: string, root: string): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：读取 owner 需要桌面壳的 SSH 通道";
  }
  return invoke<string>("list_cells", { rawProfile, root });
}

/** Read one Cell (`bh-project cell show`) over the profile's SSH channel (read-only). */
export async function cellDetail(
  rawProfile: string,
  root: string,
  cellId: string,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：读取 Cell 需要桌面壳的 SSH 通道";
  }
  return invoke<string>("cell_detail", { rawProfile, root, cellId });
}

/**
 * Register a Request ID into its Cell (`bh-project request link`).
 *
 * This is the only write the shell makes on the owner's ledger, and it only records an ID
 * Core already returned: without it the Cell owns no Request, the workflow panel falls back
 * to a hand-typed id, and the owner keeps refusing with G18. The owner rejects a Request that
 * already belongs to another Cell — that refusal is surfaced verbatim, never retried here.
 */
export async function linkRequest(
  rawProfile: string,
  root: string,
  cellId: string,
  requestId: string,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：登记请求需要桌面壳的 SSH 通道";
  }
  return invoke<string>("link_request", { rawProfile, root, cellId, requestId });
}

/**
 * List the requests the workspace custody already holds (`<state>/requests/*.json`).
 *
 * Read-only, and the only reason it exists: Core records each request on disk but publishes
 * no listing call, so without this the panel can only accept a hand-typed id. A remote
 * profile answers with a refusal message instead of a guessed list.
 */
export async function coreRequests(rawProfile: string, root: string): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：请求存档需要桌面壳";
  }
  return invoke<string>("core_requests", { rawProfile, root });
}

/** One T3 with the digest the owner registered (`record-read`); the owner re-hashes it. */
export async function readRecord(
  rawProfile: string,
  root: string,
  cellId: string,
  recordId: string,
  sha256: string,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：校验证据需要桌面壳的 SSH 通道";
  }
  return invoke<string>("read_record", { rawProfile, root, cellId, recordId, sha256 });
}

/** One Ledger run row as the owner lists it for a relaunched app. */
export type RunListing = {
  run_id: string;
  conversation_id: string;
  state: string;
  cancel_requested: number;
  started_at: string;
  ended_at: string | null;
  reason: string | null;
  workspace: string;
  mode: string;
  project_root: string | null;
  cell_id: string | null;
  request_id: string | null;
  last_event_seq: number | null;
};

export type RunListingPage = {
  runs: RunListing[];
  total: number;
  offset: number;
  limit: number;
};

/**
 * List this Cell's runs from the durable Ledger (`bh-receptor client … runs`).
 *
 * This is how a hard `kill` stays recoverable: after relaunch the UI has no run list of its
 * own, so it asks the Ledger what actually ran instead of guessing. A run the owner found
 * unfinished comes back as `INTERRUPTED` — never silently retried, never shown as finished.
 */
export async function listRuns(
  rawProfile: string,
  url: string,
  tokenFile: string,
  projectRoot: string | null,
  cellId: string | null,
  limit = 20,
): Promise<RunListingPage> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：读取运行列表需要桌面壳";
  }
  const raw = await invoke<string>("list_runs", {
    rawProfile,
    url,
    tokenFile,
    projectRoot,
    cellId,
    limit,
  });
  const page = JSON.parse(raw) as RunListingPage;
  if (!Array.isArray(page.runs)) {
    throw "运行列表格式不可识别：缺少 runs 数组";
  }
  return page;
}

/**
 * Continue an interrupted session with a genuinely new message (`bh-receptor client … continue`).
 *
 * The owner refuses an empty message: resuming must never replay a side-effecting turn. The
 * bridge derives a stable idempotency key from (conversation, message), so clicking twice
 * yields a duplicate ACK, not a second turn.
 */
export async function continueTurn(
  rawProfile: string,
  url: string,
  tokenFile: string,
  conversationId: string,
  userMessage: string,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：续跑会话需要桌面壳";
  }
  return invoke<string>("continue_turn", {
    rawProfile,
    url,
    tokenFile,
    conversationId,
    userMessage,
  });
}

/**
 * The owner's receipt for a turn this client just opened (`bh-receptor client … start`).
 *
 * `duplicate` is how a double click stays honest: the same message on the same scope derives
 * the same idempotency key, so the second click returns this receipt again instead of opening
 * a second run.
 */
export interface StartReceipt {
  readonly ok?: boolean;
  readonly error?: string;
  readonly run_id?: string;
  readonly conversation_id?: string;
  readonly state?: string;
  readonly duplicate?: boolean;
}

export interface StartTurnRequest {
  readonly url: string;
  readonly tokenFile: string;
  readonly userMessage: string;
  /** `research` binds Core and Projects to the given scope; `chat` must not carry one. */
  readonly mode: "chat" | "research";
  readonly route?: string;
  readonly projectRoot?: string;
  readonly cellId?: string;
}

/**
 * Open a new Agent turn on the running Receptor (`bh-receptor client … start`).
 *
 * This is the write-side counterpart of `listRuns`: the owner mints the conversation and, in
 * `research` mode, stamps a scientific Request against the named Project + Cell. The bridge
 * refuses a research turn without an absolute root and a Cell, so nothing here can fall back
 * to "the newest request" (gap G18).
 */
export async function startTurn(
  rawProfile: string,
  request: StartTurnRequest,
): Promise<StartReceipt> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：开始一轮需要桌面壳";
  }
  const raw = await invoke<string>("start_turn", {
    rawProfile,
    request: JSON.stringify(request),
  });
  const receipt = JSON.parse(raw) as StartReceipt;
  if (receipt.ok === false) {
    // The owner's own refusal is the message: retyping it would lose the fix it carries.
    throw receipt.error ?? "owner 拒绝开始这一轮，但没有给出原因";
  }
  return receipt;
}

/** Read one run's Receptor event stream, bounded by `waitMs` (read-only, resumable). */
export async function readRunEvents(
  rawProfile: string,
  url: string,
  tokenFile: string,
  runId: string,
  lastEventId: number | null,
  waitMs: number,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：读取事件流需要桌面壳的 SSH 通道";
  }
  return invoke<string>("read_run_events", { rawProfile, url, tokenFile, runId, lastEventId, waitMs });
}

/**
 * Ask Core what should happen next (`bioharness-host now`).
 *
 * `requestId` is required by the caller: without it Core would silently pick the newest
 * request (gap `G18`), which is exactly the kind of guess this client refuses to make.
 */
export async function coreNow(
  rawProfile: string,
  workspace: string,
  requestId: string,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：读取 Core 需要桌面壳的 SSH 通道";
  }
  return invoke<string>("core_now", { rawProfile, workspace, requestId });
}

/**
 * Stream one run's events, handing each frame to `onFrame` as it arrives.
 *
 * The frames are decoded by the bridge and validated here, so a malformed frame surfaces as
 * an explicit error instead of a half-rendered row. The returned payload is the end verdict
 * only: a push that stopped before `run.ended` is resumable, never a success (FI-03).
 */
export async function streamRunEvents(
  rawProfile: string,
  url: string,
  tokenFile: string,
  runId: string,
  lastEventId: number | null,
  maxMs: number,
  onFrame: (frame: RunFrame) => void,
  onError?: (message: string) => void,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：推流事件需要桌面壳的 SSH 通道";
  }
  const channel = new Channel<string>();
  channel.onmessage = (raw) => {
    try {
      onFrame(parseRunFrame(raw));
    } catch (caught) {
      onError?.(toBridgeError(caught).message);
    }
  };
  return invoke<string>("stream_run_events", {
    rawProfile,
    url,
    tokenFile,
    runId,
    lastEventId,
    maxMs,
    onFrame: channel,
  });
}

/**
 * Ask the bridge what the local owner CLIs actually answer (`<program> --help`).
 *
 * `local` mode cannot assume an installed stack: naming a directory proves nothing, so the
 * answer — including "cannot start" — is returned verbatim.
 */
export async function localProbe(rawProfile: string): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：本机探活必须由桌面壳执行";
  }
  return invoke<string>("local_probe", { rawProfile });
}

/**
 * Path of the engine payload shipped inside this build, or `null` when the build has none.
 *
 * The shell seeds the local profile from it, so "install and it works" does not depend on the
 * user knowing where the bundled CLIs live.
 */
export async function bundledEngineDir(): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return invoke<string | null>("bundled_engine");
}

/** What the shell has on disk for the local model route (never the key itself). */
export interface LocalModelConfig {
  readonly configured: boolean;
  readonly dir: string;
  readonly routesFile: string;
  readonly model: string;
  readonly baseUrl: string;
  /** `openai` | `openai-responses` | `anthropic` | `google`, as the engine spells them. */
  readonly protocol?: string;
  /** The protocols this build offers, so the form does not hard-code the list. */
  readonly protocols?: readonly string[];
}

/** Verdict of one live model call, made through the engine rather than an HTTP probe. */
export interface ModelProbeResult {
  readonly ok: boolean;
  /** `OK` / `INFO` / `PROBLEM`, verbatim from `bioharness-host doctor`. */
  readonly status: string;
  /** The engine's own sentence, including the live answer when the model replied. */
  readonly detail: string;
  /** The engine's suggested fix, when it offered one. */
  readonly fix?: string | null;
  /** Other failing checks, so a packaging problem is not blamed on the key. */
  readonly otherProblems?: readonly string[];
  readonly elapsedMs: number;
}

/** State of the local Receptor the shell started, if any. */
export interface LocalReceptorStatus {
  readonly running: boolean;
  readonly url?: string;
  readonly tokenFile?: string;
  readonly port?: number;
  readonly workspace?: string;
  readonly reused?: boolean;
  /** Only present in mixed mode: the derived profile the Receptor is serving. */
  readonly directProfile?: string;
}

/** What this installed build is: the version card in the sidebar and the settings page. */
export interface AppInfo {
  readonly version: string;
  readonly tauriVersion: string;
  readonly platform: string;
  readonly arch: string;
  /** `null` when this build ships no engine payload and falls back to `PATH`. */
  readonly engineDir: string | null;
  readonly configDir: string | null;
  /** Path of the private model route file, never its contents. */
  readonly modelRoutesFile: string | null;
  /** This install's own diagnostics log; the settings page offers to open its folder. */
  readonly logFile?: string | null;
}

/** Version, platform, engine and config locations of the running build. */
export async function appInfo(): Promise<AppInfo> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：版本与路径信息由桌面壳提供";
  }
  return JSON.parse(await invoke<string>("app_info")) as AppInfo;
}

/**
 * Record one renderer-side failure in the install's log.
 *
 * Best effort on purpose: a broken log must never turn a working window into a failing one,
 * so the caller gets no rejection to handle.
 */
export async function appendLog(level: string, message: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("append_log", { level, message });
  } catch {
    // The log is a convenience, not a contract.
  }
}

/** Open the log folder in the platform file manager and return the path it opened. */
export async function openLogDir(): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：日志目录由桌面壳提供";
  }
  return invoke<string>("open_log_dir");
}

/** Read the configured local model route without exposing the key. */
export async function localModelConfig(): Promise<LocalModelConfig> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：本机模型配置必须由桌面壳读取";
  }
  return JSON.parse(await invoke<string>("local_model_config")) as LocalModelConfig;
}

/** Persist one chat route; the shell keeps the route and the key owner-private. */
export async function saveLocalModelConfig(
  baseUrl: string,
  model: string,
  apiKey: string,
  protocol: string,
): Promise<LocalModelConfig> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：本机模型配置必须由桌面壳写入";
  }
  return JSON.parse(
    await invoke<string>("save_local_model_config", { baseUrl, model, apiKey, protocol }),
  ) as LocalModelConfig;
}

/**
 * Make one real model call with the form's values, without saving them.
 *
 * The shell runs the bundled `bioharness-host doctor --ask-advisor` against a throwaway route,
 * so the verdict is the engine's own, in the engine's own words. A failed probe changes nothing
 * on disk: the saved configuration is exactly what it was before.
 */
export async function testLocalModelConfig(
  rawProfile: string,
  baseUrl: string,
  model: string,
  apiKey: string,
  protocol: string,
): Promise<ModelProbeResult> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：连通性测试必须由桌面壳执行";
  }
  return JSON.parse(
    await invoke<string>("test_local_model_config", {
      rawProfile,
      baseUrl,
      model,
      apiKey,
      protocol,
    }),
  ) as ModelProbeResult;
}

/**
 * Start the local Receptor for one workspace and return its loopback address and token file.
 *
 * The shell refuses without a configured model and refuses any non-`local` profile: a service
 * that cannot reach a model would answer nothing while looking alive.
 */
export async function startLocalReceptor(
  rawProfile: string,
  workspace: string,
): Promise<LocalReceptorStatus> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：本机 Receptor 必须由桌面壳拉起";
  }
  return JSON.parse(
    await invoke<string>("local_receptor_start", { rawProfile, workspace }),
  ) as LocalReceptorStatus;
}

/**
 * Start the Receptor in mixed mode: local Cells keep authority, execution runs on the bound
 * remote root. The shell derives the Direct profile from the binding and refuses a workspace
 * that is not the binding's Cell root.
 */
export async function startMixedReceptor(
  rawProfile: string,
  workspace: string,
  rawBinding: string,
  rawHop: string,
): Promise<LocalReceptorStatus> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：混合模式必须由桌面壳拉起";
  }
  return JSON.parse(
    await invoke<string>("local_receptor_mixed_start", {
      rawProfile,
      workspace,
      rawBinding,
      rawHop,
    }),
  ) as LocalReceptorStatus;
}

/**
 * Ask the shell about the Receptor it already owns, without starting one.
 *
 * The panel is a page, and a page that the operator navigated away from is unmounted: without
 * this call a running service becomes invisible and its own "停止" button unreachable, while
 * the process keeps listening.
 */
export async function localReceptorStatus(): Promise<LocalReceptorStatus> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：本机 Receptor 状态由桌面壳提供";
  }
  return JSON.parse(await invoke<string>("local_receptor_status")) as LocalReceptorStatus;
}

/** Stop the Receptor this shell started (a no-op when nothing is running). */
export async function stopLocalReceptor(): Promise<LocalReceptorStatus> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：本机 Receptor 必须由桌面壳停止";
  }
  return JSON.parse(await invoke<string>("local_receptor_stop")) as LocalReceptorStatus;
}

/** One workspace entry as `bh-project file list` reports it. */
export interface ProjectFileEntry {
  readonly name: string;
  /** `dir` or `file` — the owner's own vocabulary. */
  readonly kind: "dir" | "file";
  /** `null` when the owner reported no size (directories). */
  readonly bytes: number | null;
}

/** One `file list` page. */
export interface ProjectFileList {
  readonly path: string;
  readonly entries: ProjectFileEntry[];
  readonly truncated: boolean;
}

/** One `file read` payload: the owner's whole-file digest plus the text it returned. */
export interface ProjectFileRead {
  readonly path: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly truncated: boolean;
  readonly encoding: string | null;
  readonly text: string;
}

/** List one directory inside a Project (`bh-project file list`, read-only). */
export async function projectFileList(
  rawProfile: string,
  root: string,
  path: string | null,
  limit = 200,
  offset = 0,
): Promise<ProjectFileList> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：项目文件必须由桌面壳读取";
  }
  return JSON.parse(
    await invoke<string>("project_file_list", { rawProfile, root, path, limit, offset }),
  ) as ProjectFileList;
}

/** Read one Project file with its digest (`bh-project file read`, read-only). */
export async function projectFileRead(
  rawProfile: string,
  root: string,
  path: string,
  maxBytes = 262_144,
  offset = 0,
): Promise<ProjectFileRead> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：项目文件必须由桌面壳读取";
  }
  return JSON.parse(
    await invoke<string>("project_file_read", { rawProfile, root, path, maxBytes, offset }),
  ) as ProjectFileRead;
}

/**
 * Ask the owner to cancel one run (`bh-receptor client … interrupt`).
 *
 * The shell never kills a process to stop a turn: the owner rewrites the run and the stream
 * then ends with its own `run.ended` reason, which is what the transcript shows.
 */
export async function receptorInterrupt(
  rawProfile: string,
  url: string,
  tokenFile: string,
  runId: string,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：中断需要桌面壳";
  }
  return invoke<string>("receptor_interrupt", { rawProfile, url, tokenFile, runId });
}

/** One conversation's durable Ledger document (`bh-receptor client … ledger`). */
export async function conversationLedger(
  rawProfile: string,
  url: string,
  tokenFile: string,
  conversationId: string,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw "当前在浏览器里预览：会话历史需要桌面壳";
  }
  return invoke<string>("conversation_ledger", { rawProfile, url, tokenFile, conversationId });
}
