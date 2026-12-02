import { describe, expect, it } from "vitest";
import { initialBoard, reduceBoard } from "./board";

describe("reduceBoard", () => {
  it("marks the answered channel busy and frees it on hang up", () => {
    let board = reduceBoard(initialBoard(), {
      type: "ringing",
      slot: 3,
      remoteNumber: "03001234567",
      direction: "inbound",
      callId: 9,
    });
    board = reduceBoard(board, {
      type: "answered",
      slot: 3,
      agentName: "Agent 1",
      agentUsername: "agent1",
    });
    expect(board.find((channel) => channel.slot === 3)).toMatchObject({
      state: "busy",
      agentName: "Agent 1",
      callId: 9,
    });
    expect(board.find((channel) => channel.slot === 1)?.state).toBe("idle");

    board = reduceBoard(board, { type: "idle", slot: 3 });
    expect(board.find((channel) => channel.slot === 3)?.state).toBe("idle");
    expect(board.find((channel) => channel.slot === 3)?.agentName).toBeNull();
  });
});
