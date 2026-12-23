
import { config } from "dotenv"; config({path:".env.local"}); config({path:".env"});
const { db } = await import("./lib/db");
const rows = await db.aiAuditEvent.findMany({ orderBy: { ts: "desc" }, take: 6, select: { channel: true, outcome: true, reason: true, mode: true, question: true } });
console.log(JSON.stringify(rows, null, 1));
await db.$disconnect(); process.exit(0);
