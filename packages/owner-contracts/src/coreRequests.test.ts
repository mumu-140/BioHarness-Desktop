import { describe, expect, it } from "vitest";

import { parseCoreRequests, unregisteredRequests } from "./coreRequests.js";

describe("parseCoreRequests", () => {
  it("reads each record's own id and blank-field downgrades", () => {
    const view = parseCoreRequests(
      JSON.stringify([
        {
          requestId: "sci-20261225-df3301",
          status: "OPEN",
          updatedAt: "2026-12-25T10:00:00+00:00",
          question: "PPGR 在低氮条件下是否仍可复现？",
        },
        { requestId: "sci-20261225.9f21_ab-cd", status: null, updatedAt: null, question: null },
      ]),
    );

    expect(view.map((request) => request.requestId)).toEqual([
      "sci-20261225-df3301",
      "sci-20261225.9f21_ab-cd",
    ]);
    expect(view[0]?.question).toBe("PPGR 在低氮条件下是否仍可复现？");
    expect(view[1]?.status).toBeNull();
  });

  it("refuses an id the owner CLI would refuse on its command line", () => {
    expect(() =>
      parseCoreRequests(JSON.stringify([{ requestId: "sci 20261225 df3301", status: "OPEN" }])),
    ).toThrow(/可登记的请求 id/);
    expect(() => parseCoreRequests(JSON.stringify([{ status: "OPEN" }]))).toThrow(
      /可登记的请求 id/,
    );
    expect(() => parseCoreRequests(JSON.stringify([{ requestId: "a".repeat(129) }]))).toThrow(
      /可登记的请求 id/,
    );
    // A `~<prefix><sha256>` file stem is not an id the owner CLI takes, so it is refused
    // rather than offered as a button that would always fail.
    expect(() =>
      parseCoreRequests(JSON.stringify([{ requestId: "~sci-2026-9f21abc0d1" }])),
    ).toThrow(/可登记的请求 id/);
  });

  it("treats an unreadable answer as an error, not as an empty shelf", () => {
    expect(() => parseCoreRequests("not json")).toThrow(/合法 JSON/);
    expect(() => parseCoreRequests(JSON.stringify({ requests: [] }))).toThrow(/不是数组/);
    expect(() => parseCoreRequests(JSON.stringify(["sci-1"]))).toThrow(/不是对象/);
    // Blank text is "no value", not a broken record: the row still renders.
    expect(
      parseCoreRequests(JSON.stringify([{ requestId: "sci-1", status: "  ", question: null }])),
    ).toEqual([{ requestId: "sci-1", status: null, updatedAt: null, question: null }]);
  });

  it("accepts an empty custody", () => {
    expect(parseCoreRequests("[]")).toEqual([]);
  });
});

describe("unregisteredRequests", () => {
  it("offers only the requests the Cell does not own", () => {
    const requests = parseCoreRequests(
      JSON.stringify([
        { requestId: "sci-owned" },
        { requestId: "sci-free" },
        { requestId: "sci-other" },
      ]),
    );

    expect(unregisteredRequests(requests, ["sci-owned", "sci-other"]).map((r) => r.requestId)).toEqual(
      ["sci-free"],
    );
    expect(unregisteredRequests(requests, [])).toHaveLength(3);
  });
});
