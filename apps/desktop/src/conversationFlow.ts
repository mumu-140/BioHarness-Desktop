// Workbench admission, scope, and process-local guards. No IPC or owner writes.
import type { LedgerSummary } from "./conversationView.js";
import type { LocalReceptorStatus, StartTurnRequest } from "./ipc.js";
import { isLocalRuntimeProfile } from "./localRuntime.js";

export type WorkbenchMode = "chat" | "research";

export function intakeScope(
  mode: WorkbenchMode, root: string | null, cellId: string | null,
): Pick<StartTurnRequest, "mode" | "projectRoot" | "cellId"> | null {
  if (mode === "chat") return { mode: "chat" };
  if (!root?.trim() || !cellId?.trim()) return null;
  return { mode: "research", projectRoot: root, cellId };
}

function isId(value: unknown): value is string {
  return typeof value === "string" && value !== "" && value.trim() === value;
}

export interface AdmissionReceipt {
  readonly runId: string;
  readonly conversationId: string;
  readonly duplicate: boolean;
}

export function admissionReceipt(raw: unknown, expectedConversation: string | null): AdmissionReceipt | null {
  let parsed = raw;
  if (typeof raw === "string") {
    try { parsed = JSON.parse(raw); } catch { return null; }
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const receipt = parsed as Record<string, unknown>;
  const { run_id, conversation_id, state, duplicate, ok } = receipt;
  if (ok === false || state !== "accepted" || !isId(run_id) || !isId(conversation_id) ||
      (duplicate !== undefined && typeof duplicate !== "boolean") ||
      (expectedConversation !== null && expectedConversation !== conversation_id)) return null;
  return { runId: run_id, conversationId: conversation_id, duplicate: duplicate === true };
}

export function ledgerMatches(
  summary: LedgerSummary, conversationId: string, mode: WorkbenchMode,
  root: string | null, cellId: string | null,
): boolean {
  return summary.conversationId === conversationId && summary.mode === mode &&
    (mode === "chat"
      ? summary.projectRoot === null && summary.cellId === null
      : root !== null && cellId !== null && summary.projectRoot === root && summary.cellId === cellId);
}

export interface ReceptorEndpoint { readonly url: string; readonly tokenFile: string; }

interface LocalStartProof extends ReceptorEndpoint {
  readonly rawProfile: string;
  readonly root: string;
}

// The present Rust status hides its direct (mixed) identity, even for a same-root
// sidecar. Only a successful explicit basic-local start receipt establishes proof
// in this window. Neither status nor a transport/profile change can create it.
let localStartProof: LocalStartProof | null = null;

function endpointFrom(status: LocalReceptorStatus, root: string): ReceptorEndpoint | null {
  return status.running === true && status.workspace === root && status.directProfile === undefined &&
    typeof status.url === "string" && status.url !== "" && typeof status.tokenFile === "string" && status.tokenFile !== ""
    ? { url: status.url, tokenFile: status.tokenFile } : null;
}

/** Call only after an explicit basic startLocalReceptor succeeds. Never call with status/attach. */
export function recordLocalStart(rawProfile: string, root: string, receipt: LocalReceptorStatus): ReceptorEndpoint | null {
  clearLocalStart();
  if (!isLocalRuntimeProfile(rawProfile)) return null;
  const endpoint = endpointFrom(receipt, root);
  if (endpoint === null) return null;
  localStartProof = { ...endpoint, root, rawProfile };
  return endpoint;
}

/** Forget evidence before issuing a stop, restart, or changing host profile. */
export function clearLocalStart(): void {
  localStartProof = null;
}

/** Presentation only: a rendered status snapshot must not invalidate newer proof. */
export function peekMatchingService(status: LocalReceptorStatus, root: string, rawProfile: string): ReceptorEndpoint | null {
  const proof = localStartProof;
  if (proof === null || proof.rawProfile !== rawProfile || proof.root !== root) return null;
  const endpoint = endpointFrom(status, root);
  return endpoint !== null && endpoint.url === proof.url && endpoint.tokenFile === proof.tokenFile ? endpoint : null;
}

/** Require a fresh status matching every field of the established basic-start proof. */
export function matchingService(status: LocalReceptorStatus, root: string, rawProfile: string): ReceptorEndpoint | null {
  const proof = localStartProof;
  if (proof === null || proof.rawProfile !== rawProfile) return null;
  const endpoint = endpointFrom(status, proof.root);
  if (endpoint === null || endpoint.url !== proof.url || endpoint.tokenFile !== proof.tokenFile) {
    clearLocalStart();
    return null;
  }
  return root === proof.root ? endpoint : null;
}

/** A write's receipt may outlive the visible scope. Unknown is intentionally sticky until exact
 * owner receipt reconciliation exists (#57); switching sessions must not unlock blind replay. */
export class SubmissionGate {
  private active: symbol | null = null;
  private unresolved = false;
  get status(): "ready" | "pending" | "uncertain" {
    return this.unresolved ? "uncertain" : this.active === null ? "ready" : "pending";
  }
  begin(): symbol | null {
    if (this.status !== "ready") return null;
    this.active = Symbol();
    return this.active;
  }
  release(token: symbol): void {
    if (token === this.active && !this.unresolved) this.active = null;
  }
  uncertain(token: symbol): void {
    if (token === this.active) this.unresolved = true;
  }
}
