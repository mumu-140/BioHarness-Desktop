//! Owner-facing contracts shared by the desktop renderer.
//!
//! These mirror the documented Core / Projects / Receptor payloads. Parsing is
//! fail-closed: anything unrecognised becomes an explicit `unknown`, never a guess.

export type TransportKind = "local" | "ssh";

export interface ConnectionProfileDraft {
  readonly id: string;
  readonly displayName: string;
  readonly transport: TransportKind;
  readonly host?: string;
  readonly sshPort?: number;
  readonly user?: string;
  readonly identityFile?: string;
  /** Directory holding the local owner CLIs; only meaningful for `local` (Task A5). */
  readonly localBinDir?: string;
}

export interface ProfileRejection {
  readonly ok: false;
  readonly field: string;
  readonly message: string;
}

export interface ProfileAcceptance {
  readonly ok: true;
  readonly profile: ConnectionProfileDraft;
}

export type ProfileCheck = ProfileAcceptance | ProfileRejection;

const ID_PATTERN = /^[a-z0-9._-]{1,64}$/;
const HOST_PATTERN = /^[A-Za-z0-9._-]{1,253}$/;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const DRIVE_ABSOLUTE_PATTERN = /^[A-Za-z]:[\\/]/;

function reject(field: string, message: string): ProfileRejection {
  return { ok: false, field, message };
}

function isShareAbsolute(rest: string): boolean {
  const segments = rest.split(/[\\/]/);
  return (segments[0]?.length ?? 0) > 0 && (segments[1]?.length ?? 0) > 0;
}

/**
 * Mirror `crates/desktop-bridge/src/path_rules.rs`: accept POSIX roots (`/opt/...`),
 * Windows drive roots (`C:\...`, `C:/...`), UNC shares (`\\server\share`), and verbatim
 * prefixes (`\\?\C:\...`, `\\?\UNC\server\share`).
 */
function isAbsolutePath(path: string): boolean {
  if (path.startsWith("/")) {
    return true;
  }
  if (path.startsWith("\\\\?\\UNC\\")) {
    return isShareAbsolute(path.slice("\\\\?\\UNC\\".length));
  }
  if (path.startsWith("\\\\?\\")) {
    const rest = path.slice("\\\\?\\".length);
    return DRIVE_ABSOLUTE_PATTERN.test(rest) || isShareAbsolute(rest);
  }
  if (path.startsWith("\\\\")) {
    return isShareAbsolute(path.slice(2));
  }
  return DRIVE_ABSOLUTE_PATTERN.test(path);
}

function hasParentSegment(path: string): boolean {
  return path.split(/[\\/]/).includes("..");
}

function isSafeAbsolutePath(path: string): boolean {
  return !CONTROL_CHAR_PATTERN.test(path) && isAbsolutePath(path) && !hasParentSegment(path);
}

/**
 * Validate a profile draft the same way the Rust bridge does, so the form can show
 * errors before anything reaches IPC. Keep the two implementations aligned.
 */
export function checkProfile(draft: ConnectionProfileDraft): ProfileCheck {
  if (!ID_PATTERN.test(draft.id)) {
    return reject("id", "标识只能用小写字母、数字、点、下划线或短横线，长度 1–64");
  }
  const name = draft.displayName.trim();
  if (name.length === 0) {
    return reject("displayName", "名称不能为空");
  }
  if (name.length > 120 || CONTROL_CHAR_PATTERN.test(name)) {
    return reject("displayName", "名称不得含控制字符，且不超过 120 字");
  }
  if (draft.transport === "local") {
    const binDir = draft.localBinDir?.trim();
    if (binDir !== undefined && binDir.length > 0) {
      if (!isSafeAbsolutePath(binDir)) {
        return reject("localBinDir", "本机 CLI 目录必须是绝对路径，且不含 ..");
      }
    }
    return { ok: true, profile: { ...draft, displayName: name } };
  }
  const host = draft.host?.trim() ?? "";
  if (!HOST_PATTERN.test(host)) {
    return reject("host", "主机只能是字母、数字、点、下划线或短横线");
  }
  const port = draft.sshPort ?? 22;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return reject("sshPort", "端口需在 1–65535 之间");
  }
  const identity = draft.identityFile?.trim();
  if (identity !== undefined && identity.length > 0) {
    if (!isSafeAbsolutePath(identity)) {
      return reject("identityFile", "私钥路径必须是绝对路径，且不含 ..");
    }
  }
  return { ok: true, profile: { ...draft, displayName: name } };
}

/** Convert a draft to the JSON body the Rust bridge parses (`deny_unknown_fields`). */
export function toBridgeJson(draft: ConnectionProfileDraft): string {
  const body: Record<string, unknown> = {
    id: draft.id,
    display_name: draft.displayName.trim(),
    transport: draft.transport,
  };
  if (draft.transport === "local") {
    const binDir = draft.localBinDir?.trim();
    if (binDir !== undefined && binDir.length > 0) {
      body["local_bin_dir"] = binDir;
    }
  }
  if (draft.transport === "ssh") {
    body["host"] = draft.host?.trim() ?? "";
    body["ssh_port"] = draft.sshPort ?? 22;
    if (draft.user !== undefined && draft.user.trim().length > 0) {
      body["user"] = draft.user.trim();
    }
    const identity = draft.identityFile?.trim();
    if (identity !== undefined && identity.length > 0) {
      body["identity_file"] = identity;
    }
  }
  return JSON.stringify(body);
}

export type OwnerValue<T> = { readonly known: true; readonly value: T } | { readonly known: false };

/** Never invent an owner value: an absent or unparsable field stays `unknown`. */
export function readOwnerValue<T>(
  raw: unknown,
  parse: (input: string) => T | undefined,
): OwnerValue<T> {
  if (typeof raw !== "string" || raw.length === 0) {
    return { known: false };
  }
  const value = parse(raw);
  return value === undefined ? { known: false } : { known: true, value };
}

export const CAPABILITY_AREAS = [
  { id: "console", label: "工作台", surface: "owner-contracts" },
  { id: "canvas", label: "研究画布", surface: "owner-contracts" },
  { id: "workflow", label: "科学工作流", surface: "core-now" },
  { id: "dialogue", label: "对话", surface: "receptor" },
  { id: "trace", label: "执行追踪", surface: "receptor" },
  { id: "evidence", label: "证据与交付", surface: "owner-contracts" },
  { id: "capabilities", label: "能力目录", surface: "owner-contracts" },
  { id: "host", label: "宿主与通道", surface: "local-sandbox" },
  { id: "settings", label: "设置", surface: "local" },
] as const;

export type CapabilityAreaId = (typeof CAPABILITY_AREAS)[number]["id"];

export { parseCellDetail, parseRecordDocument, shortDigest } from "./cellDetail.js";
export type { CellDetailView, RecordDocumentView, RecordRefView } from "./cellDetail.js";

export { locationOf, parseCellViews, parseDiscoveryView, parseLocateAnswer, parseProjectInit } from "./ownerView.js";
export type {
  CellView,
  DiscoveryView,
  LocateAnswer,
  ProjectInitView,
  ProjectRef,
  RootLocation,
} from "./ownerView.js";

export { parseRunFrame, parseRunStream, parseRunStreamEnd, summariseRunEnd } from "./runEvents.js";
export type { RunEndSummary, RunFrame, RunStreamEnd, RunStreamView } from "./runEvents.js";

export type {
  CoreNowGuidance,
  CoreNowRefusal,
  CoreNowView,
  CoreProblemView,
  CoreReviewView,
  CoreConcernView,
} from "./coreNow.js";
export { parseCoreNow } from "./coreNow.js";

export { parseCoreRequests, unregisteredRequests } from "./coreRequests.js";
export type { CoreRequestView } from "./coreRequests.js";

export { parseLocalProbe } from "./localProbe.js";
export type { LocalProbeView, LocalProgramProbe } from "./localProbe.js";
