import { describe, expect, it } from "vitest";
import { inboundCallerDigits, parseNumber } from "./numbers";

describe("parseNumber", () => {
  it("stores a Pakistani number as +92 and dials it with a leading 0", () => {
    for (const input of ["+923001234567", "03001234567", "923001234567", "3001234567", "+92 300-1234567"]) {
      const parsed = parseNumber(input);
      expect(parsed.kind).toBe("pakistani");
      expect(parsed.stored).toBe("+923001234567");
      expect(parsed.gateway).toBe("03001234567");
      expect(parsed.needsConfirm).toBe(false);
    }
  });

  it("drops a trunk zero that was typed after +92", () => {
    expect(parseNumber("+9203001234567").stored).toBe("+923001234567");
    expect(parseNumber("+9203001234567").gateway).toBe("03001234567");
  });

  it("leaves short codes unchanged", () => {
    for (const code of ["121", "1122", "0800"]) {
      const parsed = parseNumber(code);
      expect(parsed.kind).toBe("short");
      expect(parsed.stored).toBe(code);
      expect(parsed.gateway).toBe(code);
      expect(parsed.needsConfirm).toBe(false);
    }
  });

  it("keeps a cellular caller and drops a gateway SIP username", () => {
    expect(inboundCallerDigits("03113980246")).toBe("03113980246");
    expect(inboundCallerDigits("<sip:03113980246@agentline.example>")).toBe("03113980246");
    expect(inboundCallerDigits("gw02")).toBe("");
    expect(parseNumber(inboundCallerDigits("03113980246")).stored).toBe("+923113980246");
  });

  it("asks before dialing an international 00 number", () => {
    const parsed = parseNumber("00441234567890");
    expect(parsed.kind).toBe("international");
    expect(parsed.stored).toBe("00441234567890");
    expect(parsed.gateway).toBe("00441234567890");
    expect(parsed.needsConfirm).toBe(true);
  });

  it("asks before dialing a plus number that is not Pakistani", () => {
    const parsed = parseNumber("+441234567890");
    expect(parsed.needsConfirm).toBe(true);
    expect(parsed.gateway).toBe("00441234567890");
  });

  it("rejects an empty value", () => {
    expect(parseNumber("  ").kind).toBe("invalid");
  });

  it("rejects Pakistani numbers with an extra digit", () => {
    expect(parseNumber("030012345678").kind).toBe("invalid");
    expect(parseNumber("03001234567").kind).toBe("pakistani");
  });
});
