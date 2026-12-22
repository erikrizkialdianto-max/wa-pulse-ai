import fs from "node:fs";
import path from "node:path";

/**
 * Baca commit hash terakhir dari direktori .git (portabel, tanpa exec git).
 * Mengembalikan null bila tidak ditemukan — health tetap menjawab tanpa hash.
 */
export function readCommitHash(gitDir: string): string | null {
  try {
    const head = fs.readFileSync(path.join(gitDir, "HEAD"), "utf8").trim();
    if (!head.startsWith("ref:")) {
      return head.length >= 7 ? head : null; // detached HEAD
    }
    const ref = head.replace("ref:", "").trim();
    const hash = fs.readFileSync(path.join(gitDir, ref), "utf8").trim();
    return hash.length >= 7 ? hash : null;
  } catch {
    return null;
  }
}
