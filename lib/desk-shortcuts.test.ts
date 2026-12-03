import { describe, expect, it } from "vitest";
import { DISPOSITION_KEYS } from "./desk-shortcuts";

describe("desk-shortcuts", () => {
  it("maps digit keys to dispositions", () => {
    expect(DISPOSITION_KEYS["1"]).toBe("answered");
    expect(DISPOSITION_KEYS["4"]).toBe("order_confirmed");
  });
});