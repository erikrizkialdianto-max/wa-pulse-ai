export type DetectedMediaType = "TEXT" | "IMAGE" | "VIDEO" | "AUDIO" | "DOCUMENT";

export interface DetectedMedia {
  type: DetectedMediaType;
  mimeType: string | null;
  caption: string;
}

/**
 * Deteksi jenis pesan Baileys dari objek message mentah (fungsi murni).
 * Stiker adalah gambar WebP → IMAGE. Pesan teks biasa → TEXT tanpa media.
 */
export function detectMedia(message: Record<string, any> | undefined | null): DetectedMedia {
  const msg = message ?? {};
  const from = (key: string) => (msg[key] ?? {}) as Record<string, any>;

  const oneOf = (keys: Record<string, DetectedMediaType>): DetectedMedia | null => {
    for (const [key, type] of Object.entries(keys)) {
      if (msg[key]) {
        const part = from(key);
        return {
          type,
          mimeType: typeof part.mimetype === "string" ? part.mimetype : null,
          caption: typeof part.caption === "string" ? part.caption : "",
        };
      }
    }
    return null;
  };

  return (
    oneOf({ imageMessage: "IMAGE", stickerMessage: "IMAGE" }) ??
    oneOf({ videoMessage: "VIDEO" }) ??
    oneOf({ audioMessage: "AUDIO" }) ??
    oneOf({ documentMessage: "DOCUMENT" }) ?? {
      type: "TEXT",
      mimeType: null,
      caption:
        (typeof msg.conversation === "string" ? msg.conversation : "") ||
        (typeof from("extendedTextMessage").text === "string" ? (from("extendedTextMessage").text as string) : ""),
    }
  );
}
