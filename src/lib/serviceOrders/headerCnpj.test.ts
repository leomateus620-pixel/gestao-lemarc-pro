import { describe, expect, it } from "vitest";
import { getOrderHeaderCnpj } from "./headerCnpj";

describe("getOrderHeaderCnpj", () => {
  it("OS #1265: shows unit CNPJ even when client has CNPJ", () => {
    const order = { client: { cnpj: "98248644000106" }, client_unit: { cnpj: "98248644004780" } };
    expect(getOrderHeaderCnpj(order)).toBe("CNPJ 98.248.644/0047-80");
  });
  it("unit without CNPJ → null (no client fallback)", () => {
    expect(getOrderHeaderCnpj({ client: { cnpj: "98248644000106" }, client_unit: { cnpj: null } } as never)).toBeNull();
  });
  it("order without unit → null", () => {
    expect(getOrderHeaderCnpj({ client_unit: null })).toBeNull();
  });
  it("empty or whitespace → null", () => {
    expect(getOrderHeaderCnpj({ client_unit: { cnpj: "" } })).toBeNull();
    expect(getOrderHeaderCnpj({ client_unit: { cnpj: "   " } })).toBeNull();
  });
  it("already masked input formats the same", () => {
    expect(getOrderHeaderCnpj({ client_unit: { cnpj: "98.248.644/0047-80" } })).toBe("CNPJ 98.248.644/0047-80");
  });
});
