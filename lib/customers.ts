import { parseNumber } from "./numbers";

export interface CustomerRecord {
  id: number;
  name: string;
  mobile: string;
  city: string;
  orderRef: string;
  notes: string;
}

export function findCustomerByCaller<T extends { mobile: string }>(customers: T[], rawNumber: string): T | null {
  const parsed = parseNumber(rawNumber);
  if (parsed.kind === "invalid") return null;
  return customers.find((customer) => parseNumber(customer.mobile).stored === parsed.stored) ?? null;
}
