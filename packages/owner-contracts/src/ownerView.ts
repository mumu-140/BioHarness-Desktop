//! Read-only views of what the owner already knows.
//!
//! The Rust bridge parses `bh-project` stdout and hands these shapes over as JSON. Here we
//! only re-validate them for the renderer: a field that is missing or the wrong type is an
//! error, never a silent default, because a blank name must not read as "no project".

export interface ProjectRef {
  readonly root: string;
  readonly store: string;
}

export interface DiscoveryView {
  readonly projects: readonly ProjectRef[];
  readonly scanErrors: readonly (readonly [string, string])[];
}

export interface CellView {
  readonly cellId: string;
  readonly projectId: string;
  readonly name: string;
  readonly question: string | null;
  readonly parentCellId: string | null;
  readonly recordCount: number;
}

function asRecord(value: unknown, where: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${where} 不是对象`);
  }
  return value as Record<string, unknown>;
}

function asText(value: unknown, where: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${where} 缺失或不是非空字符串`);
  }
  return value;
}

function parseJson(raw: string, where: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new Error(`${where} 不是合法 JSON`);
  }
}

/** Parse the bridge's discovery payload. */
export function parseDiscoveryView(raw: string): DiscoveryView {
  const body = asRecord(parseJson(raw, "discover 输出"), "discover 输出");
  const projects = body["projects"];
  if (!Array.isArray(projects)) {
    throw new Error("discover 输出缺少 projects 数组");
  }
  const parsedProjects = projects.map((item, index) => {
    const record = asRecord(item, `projects[${index}]`);
    return {
      root: asText(record["root"], `projects[${index}].root`),
      store: asText(record["store"], `projects[${index}].store`),
    };
  });

  const rawErrors = body["scanErrors"] ?? [];
  if (!Array.isArray(rawErrors)) {
    throw new Error("discover 输出的 scanErrors 不是数组");
  }
  const scanErrors = rawErrors.map((item, index) => {
    if (!Array.isArray(item) || item.length !== 2) {
      throw new Error(`scanErrors[${index}] 不是 [键, 值] 二元组`);
    }
    return [
      asText(item[0], `scanErrors[${index}].0`),
      asText(item[1], `scanErrors[${index}].1`),
    ] as const;
  });

  return { projects: parsedProjects, scanErrors };
}

/** Parse the bridge's cell-list payload. */
export function parseCellViews(raw: string): readonly CellView[] {
  const body = parseJson(raw, "cell list 输出");
  if (!Array.isArray(body)) {
    throw new Error("cell list 输出不是数组");
  }
  return body.map((item, index) => {
    const record = asRecord(item, `cells[${index}]`);
    const question = record["question"];
    const parent = record["parentCellId"];
    if (parent !== null && parent !== undefined && typeof parent !== "string") {
      throw new Error(`cells[${index}].parentCellId 既不是字符串也不是 null`);
    }
    const count = record["recordCount"];
    return {
      cellId: asText(record["cellId"], `cells[${index}].cellId`),
      projectId: asText(record["projectId"], `cells[${index}].projectId`),
      name: asText(record["name"], `cells[${index}].name`),
      question: typeof question === "string" && question.length > 0 ? question : null,
      parentCellId: typeof parent === "string" && parent.length > 0 ? parent : null,
      recordCount: typeof count === "number" && Number.isFinite(count) ? count : 0,
    };
  });
}
