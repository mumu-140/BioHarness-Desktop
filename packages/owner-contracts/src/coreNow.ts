//! `bioharness-host now` — Core's own answer to "what should happen next".
//!
//! The renderer never derives a phase, an action or an instruction from chat history: either
//! Core said it, or the field stays `null`. A refusal is Core's verdict and keeps its own code
//! and its `knownRequestIds`, so the UI can show exactly which ids Core would have accepted.

export interface CoreProblemView {
  readonly field: string;
  readonly problem: string;
  readonly fix: string;
}

/** Core's own tally of the science layer — never re-worded by the renderer. */
export interface CoreReviewView {
  readonly plan: string | null;
  readonly stepsWithWork: number;
  readonly stepsReviewed: number;
  readonly stepsUnreviewed: readonly string[];
  readonly delivery: string | null;
}

export interface CoreConcernView {
  readonly about: string;
  readonly concern: string;
}

export interface CoreNowGuidance {
  readonly ok: true;
  readonly phase: string;
  readonly action: string;
  readonly mustNotStop: boolean;
  readonly instruction: string;
  readonly tool: string | null;
  /** `null` when the bridge (or Core) published no review summary. */
  readonly review: CoreReviewView | null;
  readonly disclosure: string | null;
  readonly concerns: readonly CoreConcernView[];
}

export interface CoreNowRefusal {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
  readonly problems: readonly CoreProblemView[];
  readonly knownRequestIds: readonly string[];
}

export type CoreNowView = CoreNowGuidance | CoreNowRefusal;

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

function asStringArray(value: unknown, where: string): readonly string[] {
  if (!Array.isArray(value)) {
    throw new Error(`${where} 不是数组`);
  }
  return value.map((item, index) => asText(item, `${where}[${index}]`));
}

/** Parse the bridge's `core_now` payload (`ok` decides which half is required). */
export function parseCoreNow(raw: string): CoreNowView {
  let body: unknown;
  try {
    body = JSON.parse(raw) as unknown;
  } catch {
    throw new Error("core_now 输出不是合法 JSON");
  }
  const record = asRecord(body, "core_now 输出");
  const ok = record["ok"];
  if (ok === false) {
    const problems = record["problems"];
    if (!Array.isArray(problems)) {
      throw new Error("core_now 拒绝缺少 problems 数组");
    }
    return {
      ok: false,
      code: asText(record["code"], "code"),
      message: asText(record["message"], "message"),
      problems: problems.map((item, index) => {
        const problem = asRecord(item, `problems[${index}]`);
        return {
          field: asText(problem["field"], `problems[${index}].field`),
          problem: asText(problem["problem"], `problems[${index}].problem`),
          fix: asText(problem["fix"], `problems[${index}].fix`),
        };
      }),
      knownRequestIds: asStringArray(record["knownRequestIds"], "knownRequestIds"),
    };
  }
  if (ok !== true) {
    throw new Error("core_now 输出缺少 ok 布尔值");
  }
  const mustNotStop = record["mustNotStop"];
  if (typeof mustNotStop !== "boolean") {
    throw new Error("core_now 输出缺少 mustNotStop 布尔值");
  }
  const tool = record["tool"];
  if (tool !== null && typeof tool !== "string") {
    throw new Error("core_now.tool 既不是字符串也不是 null");
  }
  return {
    ok: true,
    phase: asText(record["phase"], "phase"),
    action: asText(record["action"], "action"),
    mustNotStop,
    instruction: asText(record["instruction"], "instruction"),
    tool: tool as string | null,
    review: parseReview(record["review"]),
    disclosure: asOptionalText(record["disclosure"], "disclosure"),
    concerns: parseConcerns(record["concerns"]),
  };
}

function asOptionalText(value: unknown, where: string): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  return asText(value, where);
}

function asCount(value: unknown, where: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error(`${where} 不是非负整数`);
  }
  return value;
}

/** `review` is optional: an older bridge simply does not publish it, and `null` says so. */
function parseReview(value: unknown): CoreReviewView | null {
  if (value === undefined || value === null) {
    return null;
  }
  const review = asRecord(value, "review");
  const unreviewed = review["stepsUnreviewed"];
  if (!Array.isArray(unreviewed)) {
    throw new Error("review.stepsUnreviewed 不是数组");
  }
  return {
    plan: asOptionalText(review["plan"], "review.plan"),
    stepsWithWork: asCount(review["stepsWithWork"], "review.stepsWithWork"),
    stepsReviewed: asCount(review["stepsReviewed"], "review.stepsReviewed"),
    stepsUnreviewed: unreviewed.map((item, index) =>
      asText(item, `review.stepsUnreviewed[${index}]`),
    ),
    delivery: asOptionalText(review["delivery"], "review.delivery"),
  };
}

function parseConcerns(value: unknown): readonly CoreConcernView[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error("concerns 不是数组");
  }
  return value.map((item, index) => {
    const concern = asRecord(item, `concerns[${index}]`);
    return {
      about: asText(concern["about"], `concerns[${index}].about`),
      concern: asText(concern["concern"], `concerns[${index}].concern`),
    };
  });
}
