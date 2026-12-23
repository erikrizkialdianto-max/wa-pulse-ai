import { describe, expect, it } from "vitest";
import { parseSummaryArray } from "@/lib/ai-parse";
import { buildChatContext } from "@/lib/chatbot-context";
import { displaySenderName } from "@/lib/message-grouping";

describe("displaySenderName (unit)", () => {
  it("prefers a real member name over the number", () => {
    expect(displaySenderName("Budi Santoso", "628123456789")).toBe("Budi Santoso");
  });

  it("falls back to the sender number when there is no name", () => {
    expect(displaySenderName("", "628123456789")).toBe("628123456789");
    expect(displaySenderName(null, "628123456789")).toBe("628123456789");
  });

  it("never shows the group JID as a sender", () => {
    expect(displaySenderName("6281357675049-1535704102", "6281357675049-1535704102")).toBe(
      "Anggota grup",
    );
    expect(displaySenderName("", "")).toBe("Anggota grup");
    expect(displaySenderName(undefined, undefined)).toBe("Anggota grup");
  });

  it("shows the group name instead of a new-format group id (120363...)", () => {
    expect(displaySenderName("120363186028575149", "120363186028575149", "Jualbeli Motor")).toBe(
      "Jualbeli Motor",
    );
    expect(displaySenderName("6281357675049-1535704102", "", "Jualbeli Motor")).toBe("Jualbeli Motor");
    // nomor anggota asli tetap ditampilkan apa adanya
    expect(displaySenderName("", "6285175019595", "Jualbeli Motor")).toBe("6285175019595");
  });
});

describe("parseSummaryArray wrapped objects (unit)", () => {
  it("unwraps an object payload with a rows array", () => {
    const parsed = parseSummaryArray('{"rows":[{"waktu":"20.39","penjual":"Budi"}]}');
    expect(parsed).toHaveLength(1);
  });

  it("still parses a fenced plain array", () => {
    const parsed = parseSummaryArray('```json\n[{"waktu":"20.39"}]\n```');
    expect(parsed).toHaveLength(1);
  });

  it("returns empty for non-JSON prose", () => {
    expect(parseSummaryArray("ringkasan bebas tanpa json")).toEqual([]);
  });
});

describe("buildChatContext relevant messages (unit)", () => {
  it("adds a relevant-messages section with cleaned sender labels", () => {
    const context = buildChatContext(
      [],
      [],
      [
        {
          senderName: "6281357675049-1535704102",
          senderNumber: "6281357675049-1535704102",
          content: "Mio 2019 harga 11jt, pajak hidup",
          timestamp: new Date("2026-12-23T13:00:00+07:00"),
        },
      ],
    );
    expect(context).toContain("PESAN RELEVAN DENGAN PERTANYAAN:");
    expect(context).toContain("Anggota grup");
    expect(context).not.toContain("6281357675049-1535704102:");
    expect(context).toContain("Mio 2019");
  });
});
