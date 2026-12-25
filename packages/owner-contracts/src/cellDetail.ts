//! One Cell, as the owner itself describes it.
//!
//! Every field that the owner may leave unset stays `null` here: an empty
//! `expectedDelivery` must render as「未声明」, never as a blank that reads like "no delivery
//! needed". Digests are carried verbatim so the evidence view can show exactly what the owner
//! registered (FI-04).

export interface RecordRefView {
  readonly recordId: string;
  readonly sha256: string;
}

export interface CellDetailView {
  readonly cellId: string;
  readonly projectId: string;
  readonly name: string;
  readonly question: string | null;
  readonly purpose: string | null;
  readonly scope: string | null;
  readonly expectedDelivery: string | null;
  readonly parentCellId: string | null;
  readonly workdir: string | null;
  readonly capabilityRefs: readonly string[];
  readonly requestIds: readonly string[];
  readonly sessionRefs: readonly string[];
  readonly recordRefs: readonly RecordRefView[];
  readonly hasHandoff: boolean;
}

/** One T3 as the owner returns it after its own digest check. */
export interface RecordDocumentView {
  readonly recordId: string;
  readonly sha256: string;
  readonly text: string;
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

function asOptionalText(value: unknown, where: string): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "string") {
    throw new Error(`${where} 不是字符串`);
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function asStringArray(value: unknown, where: string): readonly string[] {
  if (!Array.isArray(value)) {
    throw new Error(`${where} 不是数组`);
  }
  return value.map((item, index) => asText(item, `${where}[${index}]`));
}

function parseJson(raw: string, where: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new Error(`${where} 不是合法 JSON`);
  }
}

/** Parse the bridge's `cell show` payload. */
export function parseCellDetail(raw: string): CellDetailView {
  const body = asRecord(parseJson(raw, "cell show 输出"), "cell show 输出");
  const refs = body["recordRefs"];
  if (!Array.isArray(refs)) {
    throw new Error("cell show 输出缺少 recordRefs 数组");
  }
  return {
    cellId: asText(body["cellId"], "cellId"),
    projectId: asText(body["projectId"], "projectId"),
    name: asText(body["name"], "name"),
    question: asOptionalText(body["question"], "question"),
    purpose: asOptionalText(body["purpose"], "purpose"),
    scope: asOptionalText(body["scope"], "scope"),
    expectedDelivery: asOptionalText(body["expectedDelivery"], "expectedDelivery"),
    parentCellId: asOptionalText(body["parentCellId"], "parentCellId"),
    workdir: asOptionalText(body["workdir"], "workdir"),
    capabilityRefs: asStringArray(body["capabilityRefs"], "capabilityRefs"),
    requestIds: asStringArray(body["requestIds"], "requestIds"),
    sessionRefs: asStringArray(body["sessionRefs"], "sessionRefs"),
    recordRefs: refs.map((item, index) => {
      const record = asRecord(item, `recordRefs[${index}]`);
      return {
        recordId: asText(record["recordId"], `recordRefs[${index}].recordId`),
        sha256: asText(record["sha256"], `recordRefs[${index}].sha256`),
      };
    }),
    hasHandoff: body["hasHandoff"] === true,
  };
}

/**
 * Parse the bridge's `record-read` payload.
 *
 * The bridge already normalised the owner's `snake_case`/`ref`-wrapped answer into the flat
 * camelCase contract, so a `ref` object here means the two sides drifted apart — refuse it
 * rather than reading through it.
 */
export function parseRecordDocument(raw: string): RecordDocumentView {
  const body = asRecord(parseJson(raw, "record-read 输出"), "record-read 输出");
  if (body["ref"] !== undefined) {
    throw new Error("record-read 输出仍是 owner 原始形状（含 ref），桥接未做规范化");
  }
  return {
    recordId: asText(body["recordId"], "recordId"),
    sha256: asText(body["sha256"], "sha256"),
    text: asText(body["text"], "text"),
  };
}

/** Short form for a digest, never shortened silently: the full value stays available. */
export function shortDigest(sha256: string): string {
  return sha256.length <= 12 ? sha256 : `${sha256.slice(0, 12)}…`;
}
