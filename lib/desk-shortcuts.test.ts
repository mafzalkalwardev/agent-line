import { describe, expect, it } from "vitest";
import { DISPOSITION_KEYS, isEditableTarget } from "./desk-shortcuts";

describe("desk-shortcuts", () => {
  it("maps digit keys to dispositions", () => {
    expect(DISPOSITION_KEYS["1"]).toBe("answered");
    expect(DISPOSITION_KEYS["4"]).toBe("order_confirmed");
  });

  it("detects editable targets", () => {
    const input = document.createElement("input");
    expect(isEditableTarget(input)).toBe(true);
    const div = document.createElement("div");
    expect(isEditableTarget(div)).toBe(false);
  });
});