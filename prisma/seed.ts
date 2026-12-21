import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

const DEFAULT_PROMPT =
  "Kelompokkan pesan dari pengirim yang sama dalam rentang 5 menit, ekstrak merek/tipe unit, tahun, lokasi/plat nomor, dan konversi harga singkatan seperti '25' atau '13500' menjadi format Rupiah yang jelas (25 berarti 25 juta).";

async function main() {
  await prisma.systemSetting.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      defaultSystemPrompt: DEFAULT_PROMPT,
      geminiModel: "gemini-3.5-flash-lite",
      enableVision: true,
      rateLimitDelayMs: 2000,
      delayMinMs: 1500,
      delayMaxMs: 3500,
      summaryRecipient: "6285175019595@s.whatsapp.net",
    },
  });

  const botMalang = await prisma.session.upsert({
    where: { name: "bot-malang-01" },
    update: {},
    create: {
      name: "bot-malang-01",
      phoneNumber: "6285175019595",
      status: "WORKING",
      engine: "BAILEYS",
      webhookEvents: ["message", "group.update"],
    },
  });
  await prisma.session.upsert({
    where: { name: "cs-utama" },
    update: {},
    create: { name: "cs-utama", status: "STOPPED", engine: "BAILEYS" },
  });

  const groupJualBeli = await prisma.groupConfig.upsert({
    where: { sessionId_groupJid: { sessionId: botMalang.id, groupJid: "120363131790794332@g.us" } },
    update: {},
    create: {
      sessionId: botMalang.id,
      groupJid: "120363131790794332@g.us",
      groupName: "Jual Beli Motor Mobil Malang",
      isAutoSummarize: true,
      scheduleCron: "0 12,20 * * *",
      targetRecipient: "6285175019595@s.whatsapp.net",
      customPrompt: DEFAULT_PROMPT,
    },
  });
  await prisma.groupConfig.upsert({
    where: { sessionId_groupJid: { sessionId: botMalang.id, groupJid: "120363200000000001@g.us" } },
    update: {},
    create: {
      sessionId: botMalang.id,
      groupJid: "120363200000000001@g.us",
      groupName: "Info Loker Malang Raya",
      isAutoSummarize: false,
      scheduleCron: "0 17 * * *",
    },
  });

  const now = new Date();
  const at = (daysAgo: number, h: number, m: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() - daysAgo);
    d.setHours(h, m, 0, 0);
    return d;
  };

  const samples: Array<Parameters<typeof prisma.messageLog.create>[0]["data"]> = [
    {
      sessionId: botMalang.id, groupConfigId: groupJualBeli.id, groupJid: groupJualBeli.groupJid,
      senderNumber: "6285733355811", senderName: "Andik Warung", messageType: "TEXT",
      content: "Dijual Honda Beat 2021 hitam, surat lengkap, pajak hidup. 17,5 nego. Lok Klojen WA 085733355811",
      isSummarized: true, timestamp: at(1, 9, 12),
    },
    {
      sessionId: botMalang.id, groupConfigId: groupJualBeli.id, groupJid: groupJualBeli.groupJid,
      senderNumber: "6285733355811", senderName: "Andik Warung", messageType: "IMAGE",
      content: "Foto Beat dari samping kiri", mediaUrl: null,
      aiVisionNote: "Skuter matik hitam terparkir di dalam ruangan, plat N 6020 EFC berlaku 11.27, logo HONDA di bodi samping.",
      isSummarized: true, timestamp: at(1, 9, 13),
    },
    {
      sessionId: botMalang.id, groupConfigId: groupJualBeli.id, groupJid: groupJualBeli.groupJid,
      senderNumber: "6281234567890", senderName: "Rina Kosmetik", messageType: "TEXT",
      content: "Dijual Yamaha NMAX 2022 hitam doff mulus km 18rb, 25jt pas. Singosari",
      isSummarized: true, timestamp: at(1, 10, 5),
    },
    {
      sessionId: botMalang.id, groupConfigId: groupJualBeli.id, groupJid: groupJualBeli.groupJid,
      senderNumber: "6289876543210", senderName: "Budi Jaya Motor", messageType: "TEXT",
      content: "Avanza G 2019 manual, mesin kering, ban tebal. 13500 nego tipis. Blimbing",
      isSummarized: true, timestamp: at(1, 13, 40),
    },
    {
      sessionId: botMalang.id, groupConfigId: groupJualBeli.id, groupJid: groupJualBeli.groupJid,
      senderNumber: "6285733355811", senderName: "Andik Warung", messageType: "TEXT",
      content: "Beatnya sudah laku gan, terima kasih admin 🙏",
      isSummarized: true, timestamp: at(1, 15, 20),
    },
    {
      sessionId: botMalang.id, groupConfigId: groupJualBeli.id, groupJid: groupJualBeli.groupJid,
      senderNumber: "6287765432109", senderName: "Dewi Lestari", messageType: "TEXT",
      content: "Dijual Vario 160 2023 merah, tangan pertama, 21 nego. Dau",
      isSummarized: false, timestamp: at(0, 8, 15),
    },
    {
      sessionId: botMalang.id, groupConfigId: groupJualBeli.id, groupJid: groupJualBeli.groupJid,
      senderNumber: "6287765432109", senderName: "Dewi Lestari", messageType: "IMAGE",
      content: "Foto Vario 160 dari depan", aiVisionNote: "Skuter matik merah difoto dari depan di halaman rumah, plat N belum terpasang.",
      isSummarized: false, timestamp: at(0, 8, 16),
    },
    {
      sessionId: botMalang.id, groupConfigId: groupJualBeli.id, groupJid: groupJualBeli.groupJid,
      senderNumber: "6281112223334", senderName: "Hendra PS", messageType: "TEXT",
      content: "Dicari PCX 160 budget 28, utamakan hitam plat N",
      isSummarized: false, timestamp: at(0, 9, 2),
    },
    {
      sessionId: botMalang.id, groupConfigId: groupJualBeli.id, groupJid: groupJualBeli.groupJid,
      senderNumber: "6281234567890", senderName: "Rina Kosmetik", messageType: "VIDEO",
      content: "Video test ride NMAX, suara mesin halus",
      isSummarized: false, timestamp: at(0, 10, 30),
    },
  ];

  for (const data of samples) {
    const exists = await prisma.messageLog.findFirst({
      where: { sessionId: data.sessionId, senderNumber: data.senderNumber, timestamp: data.timestamp, content: data.content },
    });
    if (!exists) await prisma.messageLog.create({ data });
  }

  const reportExists = await prisma.summaryReport.count({ where: { groupId: groupJualBeli.id } });
  if (reportExists === 0) {
    const yStart = at(1, 0, 0);
    const yEnd = at(1, 23, 59);
    const rows = [
      { waktu: "09:12", penjual: "Andik Warung", item: "Honda Beat", spesifikasi: "2021, hitam, surat lengkap, pajak hidup, Klojen", harga: "Rp17.500.000 (nego)", media: "Foto" },
      { waktu: "10:05", penjual: "Rina Kosmetik", item: "Yamaha NMAX", spesifikasi: "2022, hitam doff, km 18rb, Singosari", harga: "Rp25.000.000 (pas)", media: "-" },
      { waktu: "13:40", penjual: "Budi Jaya Motor", item: "Toyota Avanza G", spesifikasi: "2019, manual, mesin kering, Blimbing", harga: "Rp135.000.000 (nego tipis)", media: "-" },
      { waktu: "15:20", penjual: "Andik Warung", item: "Honda Beat 2021", spesifikasi: "Status: terjual", harga: "-", media: "-" },
    ];
    await prisma.summaryReport.create({
      data: {
        groupId: groupJualBeli.id,
        periodStart: yStart,
        periodEnd: yEnd,
        structuredData: rows,
        markdownSummary: "Ringkasan Jual Beli Motor Mobil Malang — kemarin:\n\n| Waktu | Penjual | Unit | Harga | Status |\n|---|---|---|---|---|\n| 09:12 | Andik Warung | Honda Beat 2021 hitam | Rp17,5 jt nego | Terjual 15:20 |\n| 10:05 | Rina Kosmetik | Yamaha NMAX 2022 hitam doff, km 18rb | Rp25 jt pas | Tersedia |\n| 13:40 | Budi Jaya Motor | Toyota Avanza G 2019 manual | Rp135 jt nego tipis | Tersedia |",
        sentToWa: true,
      },
    });
  }

  console.log("Seed selesai: sesi, grup, pesan, dan 1 laporan contoh.");
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
