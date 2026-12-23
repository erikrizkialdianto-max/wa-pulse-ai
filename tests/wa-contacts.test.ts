import { describe, expect, it } from "vitest";
import { contactDigits } from "@/lib/repositories/contacts";

describe("contactDigits (cache identitas lokal)", () => {
  it("mengambil digit dari JID PN, LID, dan format device", () => {
    expect(contactDigits("6285175019595@s.whatsapp.net")).toBe("6285175019595");
    expect(contactDigits("244821960728670@lid")).toBe("244821960728670");
    expect(contactDigits("6285175019595:47@s.whatsapp.net")).toBe("6285175019595");
    expect(contactDigits("")).toBe("");
    expect(contactDigits("bukan-jid")).toBe("");
  });
});
