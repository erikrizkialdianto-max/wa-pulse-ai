import { NextResponse } from "next/server";
import { getQrGateState } from "@/lib/qr-gate";

export async function GET() {
  const state = await getQrGateState();
  return NextResponse.json(state);
}
