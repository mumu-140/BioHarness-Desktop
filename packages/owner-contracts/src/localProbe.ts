//! Local owner-CLI probe (Task A5, `local` transport).
//!
//! Naming a bin directory proves nothing about what is inside it, so `local` mode asks each
//! allowlisted program for `--help` and reports the answer as it came back. A failure keeps
//! the owner's own message; nothing here upgrades "unknown" into "ready".

export interface LocalProgramProbe {
  readonly program: string;
  readonly ok: boolean;
  /** The owner's own failure message; empty when `ok` is true. */
  readonly detail: string;
}

export interface LocalProbeView {
  readonly programs: readonly LocalProgramProbe[];
}

function asRecord(value: unknown, where: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${where} 不是对象`);
  }
  return value as Record<string, unknown>;
}

/** Parse the bridge's local-CLI probe payload. */
export function parseLocalProbe(raw: string): LocalProbeView {
  let body: unknown;
  try {
    body = JSON.parse(raw) as unknown;
  } catch {
    throw new Error("本机探活输出不是合法 JSON");
  }
  const record = asRecord(body, "本机探活输出");
  const programs = record["programs"];
  if (!Array.isArray(programs)) {
    throw new Error("本机探活输出缺少 programs 数组");
  }
  const parsed = programs.map((item, index) => {
    const entry = asRecord(item, `programs[${index}]`);
    const program = entry["program"];
    const ok = entry["ok"];
    const detail = entry["detail"];
    if (typeof program !== "string" || program.length === 0) {
      throw new Error(`programs[${index}].program 缺失`);
    }
    if (typeof ok !== "boolean") {
      throw new Error(`programs[${index}].ok 不是布尔值`);
    }
    if (typeof detail !== "string") {
      throw new Error(`programs[${index}].detail 缺失`);
    }
    return { program, ok, detail };
  });
  return { programs: parsed };
}
