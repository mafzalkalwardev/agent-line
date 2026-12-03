import { describe, expect, it } from "vitest";
import { DISPOSITION_KEYS, isEditableTarget } from "./desk-shortcuts";

describe("desk-shortcuts", () => {
  it("maps digit keys to dispositions", () => {
    expect(DISPOSITION_KEYS["1"]).toBe("answered");
    expect(DISPOSITION_KEYS["4"]).toBe("order_confirmed");
  });

  it("detects editable targets", () => {
    class FakeInput extends EventTarget {
      tagName = "INPUT";
      isContentEditable = false;
    }
    class FakeDiv extends EventTarget {
      tagName = "DIV";
      isContentEditable = false;
    }
    Object.setPrototypeOf(FakeInput.prototype, HTMLElement.prototype);
    Object.setPrototypeOf(FakeDiv.prototype, HTMLElement.prototype);
    const input = new FakeInput() as unknown as HTMLElement;
    const div = new FakeDiv() as unknown as HTMLElement;
    expect(isEditableTarget(input)).toBe(true);
    expect(isEditableTarget(div)).toBe(false);
  });
});