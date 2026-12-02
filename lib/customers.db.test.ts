import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findCustomerByCaller } from "./customers";
import { openDatabase } from "./db";
import { customers } from "./schema";

describe("customer lookup in sqlite", () => {
  it("stores +92 and finds the caller from a leading 0", () => {
    const file = path.join(os.tmpdir(), `agent-line-${process.pid}-${Date.now()}.db`);
    const db = openDatabase(file);
    db.insert(customers)
      .values({
        name: "Ayesha Khan",
        mobile: "+923001234567",
        city: "Lahore",
        orderRef: "KH-1044",
        notes: "",
        createdAt: "2026-12-01T00:00:00.000Z",
      })
      .run();
    const rows = db.select().from(customers).all();
    expect(findCustomerByCaller(rows, "03001234567")?.name).toBe("Ayesha Khan");
    expect(findCustomerByCaller(rows, "03009990000")).toBeNull();
  });
});
