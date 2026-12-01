import { describe, expect, it } from "vitest";
import { renderGateway } from "./asterisk-files";

describe("renderGateway", () => {
  it("does not invent a caller id and omits the password when the host is empty", () => {
    const empty = renderGateway({ host: "", port: "5060", username: "pbx", password: "super-secret" });
    expect(empty).not.toContain("super-secret");
    expect(empty).not.toContain("callerid");

    const live = renderGateway({ host: "192.168.1.50", port: "5060", username: "pbx", password: "super-secret" });
    expect(live).toContain("contact=sip:192.168.1.50:5060");
    expect(live).toContain("password=super-secret");
    expect(live.toLowerCase()).not.toContain("callerid=");
  });
});
