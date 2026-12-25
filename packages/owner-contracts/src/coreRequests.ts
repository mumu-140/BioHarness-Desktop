//! The requests one workspace custody already holds, as the shell reads them.
//!
//! Core keeps every request as a JSON record under `<state>/requests/` and offers no listing
//! call, so the panel reads the custody directly. The id is the record's own `id` field —
//! Core escapes awkward ids into `~<prefix><sha256>` file names, so the stem is never the id.
//!
//! Parsing stays fail-closed: an entry without a usable id is a broken answer, not an entry
//! the panel quietly drops, because dropping it would silently push the user back to typing.

export interface CoreRequestView {
  readonly requestId: string;
  /** Core's status verbatim (`OPEN`, `DELIVERED`, …); `null` when the record has none. */
  readonly status: string | null;
  readonly updatedAt: string | null;
  readonly question: string | null;
}

const ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

function asRecord(value: unknown, where: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${where} 不是对象`);
  }
  return value as Record<string, unknown>;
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

/**
 * Parse the shell's `core_requests` payload.
 *
 * A request id the owner CLI would refuse on a command line is refused here too: the panel
 * may only offer ids that `request link` will accept verbatim.
 */
export function parseCoreRequests(raw: string): readonly CoreRequestView[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw new Error("请求存档输出不是合法 JSON");
  }
  if (!Array.isArray(parsed)) {
    throw new Error("请求存档输出不是数组");
  }
  return parsed.map((item, index) => {
    const record = asRecord(item, `requests[${index}]`);
    const requestId = record["requestId"];
    if (typeof requestId !== "string" || !ID_PATTERN.test(requestId)) {
      throw new Error(`requests[${index}].requestId 不是可登记的请求 id`);
    }
    return {
      requestId,
      status: asOptionalText(record["status"], `requests[${index}].status`),
      updatedAt: asOptionalText(record["updatedAt"], `requests[${index}].updatedAt`),
      question: asOptionalText(record["question"], `requests[${index}].question`),
    };
  });
}

/** The requests a Cell does not own yet — the ones worth offering to register. */
export function unregisteredRequests(
  requests: readonly CoreRequestView[],
  registered: readonly string[],
): readonly CoreRequestView[] {
  const owned = new Set(registered);
  return requests.filter((request) => !owned.has(request.requestId));
}
