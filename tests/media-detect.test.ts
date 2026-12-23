import { describe, expect, it } from "vitest";
import { detectMedia } from "@/lib/media-detect";

describe("detectMedia (/aiapp: album & stub)", () => {
  it("pesan album terdeteksi sebagai IMAGE dengan caption album", () => {
    const detected = detectMedia({
      albumMessage: { caption: "Dijual Vario 125 2020", images: [{}, {}] },
    });
    expect(detected.type).toBe("IMAGE");
    expect(detected.caption).toBe("Dijual Vario 125 2020");
  });

  it("teks biasa tetap TEXT dengan caption dari conversation", () => {
    const detected = detectMedia({ conversation: "halo kak" });
    expect(detected.type).toBe("TEXT");
    expect(detected.caption).toBe("halo kak");
  });

  it("stub protocol tanpa isi menghasilkan TEXT kosong (disaring pemanggil)", () => {
    const detected = detectMedia({
      protocolMessage: { type: "REVOKE", key: { remoteJid: "628x@g.us", id: "ABC" } },
    });
    expect(detected.type).toBe("TEXT");
    expect(detected.caption).toBe("");
  });
});
