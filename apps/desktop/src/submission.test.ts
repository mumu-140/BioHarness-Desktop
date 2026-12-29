import { describe, expect, it } from "vitest";
import { SubmissionGate } from "./submission.js";

describe("logical submission identity", () => {
  it("blocks the second click synchronously; subsequent check gets a new ID", () => {
    const gate = new SubmissionGate();
    const first = gate.begin();
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(gate.begin()).toBeNull();
    gate.end();
    expect(gate.begin(2)).toBeNull();
    expect(gate.begin(0)).not.toBe(first);
  });
  it("separate client lifetimes do not derive identity from the message", () => {
    expect(new SubmissionGate().begin()).not.toBe(new SubmissionGate().begin());
  });
});
