import { describe, expect, it } from "vitest";
import { admissionReceipt, intakeScope, ledgerMatches, matchingService, peekMatchingService, recordLocalStart, clearLocalStart, SubmissionGate } from "./conversationFlow.js";

describe("workbench owner boundaries", () => {
  it("never includes science scope in a chat start even if a Project and Cell are selected", () => {
    expect(intakeScope("chat", "/p", "cell")).toEqual({ mode: "chat" });
    expect(intakeScope("research", "/p", "cell")).toEqual({ mode: "research", projectRoot: "/p", cellId: "cell" });
    expect(intakeScope("research", "/p", null)).toBeNull();
  });

  it("requires exact owner conversation and accepted run IDs", () => {
    const ack = { state: "accepted", run_id: "run-a", conversation_id: "c", duplicate: false };
    expect(admissionReceipt(ack, "c")).toEqual({ runId: "run-a", conversationId: "c", duplicate: false });
    expect(admissionReceipt(JSON.stringify({ ...ack, duplicate: true }), "c")?.duplicate).toBe(true);
    expect(admissionReceipt(ack, "foreign")).toBeNull();
    expect(admissionReceipt({ ...ack, run_id: "" }, null)).toBeNull();
    expect(admissionReceipt({ ...ack, state: "PENDING" }, null)).toBeNull();
  });

  it("rejects scope-mismatched owner history and a foreign/mixed local service", () => {
    const summary = { conversationId: "c", mode: "chat", projectRoot: null, cellId: null, runCount: 1, lastRunState: "FINISHED", eventCount: 2 };
    expect(ledgerMatches(summary, "c", "chat", "/p", "cell")).toBe(true);
    expect(ledgerMatches(summary, "foreign", "chat", "/p", null)).toBe(false);
    expect(ledgerMatches(summary, "c", "research", "/p", "cell")).toBe(false);
    expect(ledgerMatches({ ...summary, projectRoot: "/p" }, "c", "chat", "/p", null)).toBe(false);
    const service = { running: true, url: "http://localhost", tokenFile: "/token", workspace: "/p" };
    const profile = '{"id":"local","display_name":"Local","transport":"local"}';
    const otherProfile = '{"id":"other","display_name":"Local","transport":"local"}';
    clearLocalStart();
    try {
      // local_receptor_status currently omits its direct sidecar identity, so absent
      // directProfile is not proof of a plain local service.
      expect(matchingService(service, "/p", profile)).toBeNull();
      expect(recordLocalStart(profile, "/p", { ...service, directProfile: "mixed" })).toBeNull();
      expect(matchingService(service, "/p", profile)).toBeNull();
      expect(recordLocalStart(profile, "/p", service)).toEqual({ url: service.url, tokenFile: service.tokenFile });
      expect(matchingService(service, "/p", profile)).toEqual({ url: service.url, tokenFile: service.tokenFile });
      expect(peekMatchingService({ running: false }, "/p", profile)).toBeNull();
      expect(peekMatchingService(service, "/p", profile)).not.toBeNull();
      expect(matchingService(service, "/other", profile)).toBeNull();
      expect(matchingService(service, "/p", otherProfile)).toBeNull();
      expect(matchingService({ ...service, directProfile: "mixed" }, "/p", profile)).toBeNull();
      expect(matchingService(service, "/p", profile)).toBeNull();
      expect(recordLocalStart(profile, "/p", service)).not.toBeNull();
      expect(matchingService({ ...service, tokenFile: "/other-token" }, "/p", profile)).toBeNull();
      expect(matchingService(service, "/p", profile)).toBeNull();
      expect(recordLocalStart(profile, "/p", service)).not.toBeNull();
      expect(matchingService({ running: false }, "/p", profile)).toBeNull();
      expect(matchingService(service, "/p", profile)).toBeNull();
      expect(recordLocalStart(profile, "/p", service)).not.toBeNull();
      clearLocalStart();
      expect(matchingService(service, "/p", profile)).toBeNull();
    } finally {
      clearLocalStart();
    }
  });

  it("synchronously rejects double submit and never unlocks an unknown dispatched receipt", () => {
    const gate = new SubmissionGate();
    const first = gate.begin()!;
    expect(gate.begin()).toBeNull();
    gate.release(first); // a known receipt, or proven pre-dispatch.
    const second = gate.begin()!;
    gate.release(first); // a late earlier callback must not unlock another intake.
    expect(gate.begin()).toBeNull();
    gate.uncertain(second);
    expect(gate.status).toBe("uncertain");
    gate.release(second);
    expect(gate.begin()).toBeNull();
  });
});
