import { checkProfile } from "@bioharness/owner-contracts";
import type { LocalReceptorStatus } from "./ipc.js";

/** Local-only settings must fail closed when the selected profile is SSH or unreadable. */
export function isLocalRuntimeProfile(rawProfile: string): boolean {
  try {
    const raw: unknown = JSON.parse(rawProfile);
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return false;
    const profile = raw as Record<string, unknown>;
    const id = profile["id"];
    const displayName = profile["display_name"];
    const localBinDir = profile["local_bin_dir"];
    if (profile["transport"] !== "local" || typeof id !== "string" || typeof displayName !== "string") return false;
    if (localBinDir !== undefined && typeof localBinDir !== "string") return false;
    return checkProfile({ id, displayName, transport: "local", ...(localBinDir === undefined ? {} : { localBinDir }) }).ok;
  } catch {
    return false;
  }
}

export const REMOTE_RUNTIME_NOTICE = "远端 attach 尚未接入已授权 Receptor；配置校验不等于连通。本机控制与探活仅用于有效本机配置，不会代替远端操作。";

export type LocalReceptorAction = "start" | "stop" | "restart";

interface LocalReceptorOperations {
  readonly read: () => Promise<LocalReceptorStatus>;
  readonly stop: () => Promise<LocalReceptorStatus>;
  readonly start: () => Promise<LocalReceptorStatus>;
}

/**
 * Fresh owner scope check before every mutation. This is a renderer safety guard, not an
 * atomic sidecar lease: the owner IPC must eventually expose checked stop/start operations.
 * Null means the view/profile lease expired and no further action may be sent.
 */
export async function runLocalReceptorAction(
  action: LocalReceptorAction,
  workspace: string,
  knownLocal: (status: LocalReceptorStatus) => boolean,
  active: () => boolean,
  ops: LocalReceptorOperations,
): Promise<LocalReceptorStatus | null> {
  if (!active()) return null;
  const status = await ops.read();
  if (!active()) return null;
  if (status.running !== true && status.running !== false) throw new Error("owner 状态回执不完整，拒绝本机操作。");
  if (status.running) {
    if (status.workspace !== workspace) {
      throw new Error("已有其他工作区或未知根目录的 Receptor 运行：拒绝替换或停止它；请先交由 owner 运维。");
    }
    // Never ask Rust to reuse a running service: a mismatched Direct mode could release it.
    if (action === "start") return status;
    if (!knownLocal(status)) {
      throw new Error("无法确认正在运行的 Receptor 属于当前本机模式和宿主；拒绝停止或重启，请由 owner 运维。");
    }
    const stopped = await ops.stop();
    if (!active()) return null;
    if (stopped.running || !("stopped" in stopped) || stopped.stopped !== true) {
      throw new Error("owner 未确认服务停止（可能只是解除接管）；不继续启动或显示已停止。");
    }
    if (action === "stop") return stopped;
    const fresh = await ops.read();
    if (!active()) return null;
    if (fresh.running !== false) throw new Error("重启期间已出现运行中的 Receptor 或状态未知；拒绝替换它。");
  } else if (action === "stop") {
    return status;
  }
  return active() ? ops.start() : null;
}
