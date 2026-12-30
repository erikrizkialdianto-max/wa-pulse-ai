export type SessionStatus = "STARTING" | "SCAN_QR_CODE" | "WORKING" | "STOPPED" | "FAILED";
export type EngineType = "BAILEYS" | "WEBJS" | "FONNTE";
export type MessageType = "TEXT" | "IMAGE" | "VIDEO" | "ALBUM" | "AUDIO" | "DOCUMENT";

export interface SessionPublic {
  id: string;
  name: string;
  bridgeSessionId: string | null;
  phoneNumber: string | null;
  status: SessionStatus;
  engine: EngineType;
  webhookUrl: string | null;
  webhookEvents: string[];
  hasFonnteToken?: boolean;
  qrCode?: string | null;
  qrDataUrl?: string | null;
  createdAt?: string;
  _count?: { messages: number; groupConfigs: number };
}

export interface GroupConfig {
  id: string;
  sessionId: string;
  groupJid: string;
  groupName: string;
  isMonitored?: boolean;
  isAutoSummarize: boolean;
  scheduleCron: string;
  targetRecipient: string | null;
  customPrompt: string | null;
  lastSummarizedAt: string | null;
  session?: { id: string; name: string; engine: EngineType; status: SessionStatus };
  _count?: { messages: number; reports: number };
}

export interface RemoteGroup {
  id: string;
  name: string;
  participants: number;
  configured?: boolean;
}

export interface MessageLogRow {
  id: string;
  externalId: string | null;
  sessionId: string;
  groupJid: string;
  senderNumber: string;
  senderName: string;
  messageType: MessageType;
  content: string;
  mediaUrl: string | null;
  aiVisionNote: string | null;
  isSummarized: boolean;
  timestamp: string;
  session?: { id: string; name: string };
}

export interface SummaryRow {
  waktu: string;
  penjual: string;
  penjualDisplay?: string;
  item: string;
  spesifikasi: string;
  harga: string;
  media: string;
}

export interface TabulasiRow {
  id: string;
  timestamp: string;
  senderName: string;
  senderNumber: string;
  messageType: string;
  content: string;
  aiVisionNote: string | null;
}

export interface SummaryReport {
  id: string;
  groupId: string;
  periodStart: string;
  periodEnd: string;
  structuredData: SummaryRow[];
  markdownSummary: string;
  sentToWa: boolean;
  destination: string | null;
  sentAt: string | null;
  messageCount: number;
  estimatedTokens: number;
  conclusion: string | null;
  tabulasi?: TabulasiRow[];
  createdAt: string;
  group?: { groupName: string; groupJid: string };
}

export interface KpiSyncRecordRow {
  id: string;
  sourceSystem: string;
  periode: string;
  batch: string;
  nik: string;
  nama: string;
  perusahaan: string;
  idempotencyKey: string;
  hariKerjaHadir: number;
  hariDinasLuar: number;
  totalMenitTerlambat: number;
  rataRataKpiHarian: number;
  skorKpiFinal: number;
  statusApproval: string;
  createdAt: string;
  updatedAt: string;
}

export interface StatusResponse {
  ok: boolean;
  kpi: {
    activeSessions: string;
    messagesToday: number;
    summariesGenerated: number;
    webhookDeliveryRate: number;
    webhookExecutedReports?: number;
    webhookSentReports?: number;
  };
  sessions: SessionPublic[];
  chart: Array<{ date: string; inbound: number; outbound: number }>;
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: "same-origin", ...init });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}
