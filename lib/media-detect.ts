export type DetectedMediaType = "TEXT" | "IMAGE" | "VIDEO" | "AUDIO" | "DOCUMENT";

export interface DetectedMedia {
  type: DetectedMediaType;
  mimeType: string | null;
  caption: string;
}

/**
 * Lepas pembungkus pesan sementara (ephemeral), sekali lihat (viewOnce),
 * dan dokumen ber-caption (documentWithCaption) sampai isi aslinya.
 */
export function unwrapMessageContent(message: Record<string, any> | undefined | null): Record<string, any> {
  let current: Record<string, any> = message ?? {};
  for (let depth = 0; depth < 5; depth++) {
    const inner =
      current.ephemeralMessage?.message ??
      current.viewOnceMessage?.message ??
      current.viewOnceMessageV2?.message ??
      current.viewOnceMessageV2Extension?.message ??
      current.documentWithCaptionMessage?.message;
    if (!inner || typeof inner !== "object") break;
    current = inner as Record<string, any>;
  }
  return current;
}

/**
 * Deteksi jenis pesan Baileys dari objek message mentah (fungsi murni).
 * Stiker adalah gambar WebP → IMAGE. Pesan teks biasa → TEXT tanpa media.
 */
export function detectMedia(rawMessage: Record<string, any> | undefined | null): DetectedMedia {
  const msg = unwrapMessageContent(rawMessage);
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

  // Album foto (beberapa gambar dalam satu giliran): caption ada di level album.
  if (msg.albumMessage) {
    const album = from("albumMessage");
    return {
      type: "IMAGE",
      mimeType: "image/jpeg",
      caption: typeof album.caption === "string" ? album.caption : "",
    };
  }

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
