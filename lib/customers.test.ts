import { describe, expect, it } from "vitest";
import { findCustomerByCaller, type CustomerRecord } from "./customers";

const ayesha: CustomerRecord = {
  id: 7,
  name: "Ayesha Khan",
  mobile: "+923001234567",
  city: "Lahore",
  orderRef: "KH-1044",
  notes: "Prefers evening delivery",
};

describe("findCustomerByCaller", () => {
  it("finds a +92 customer from 03, 92, and +92 presentations", () => {
    for (const raw of ["03001234567", "923001234567", "+923001234567", "+92 300 1234567"]) {
      expect(findCustomerByCaller([ayesha], raw)?.id).toBe(7);
    }
  });

  it("returns nothing for an unknown number", () => {
    expect(findCustomerByCaller([ayesha], "03009998887")).toBeNull();
  });

  it("matches a short code only when it is the same code", () => {
    const help = { ...ayesha, id: 8, mobile: "121" };
    expect(findCustomerByCaller([help], "121")?.id).toBe(8);
    expect(findCustomerByCaller([help], "112")).toBeNull();
  });
});
