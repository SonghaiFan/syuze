import { NextResponse } from "next/server";
import os from "os";

function scoreInterface(name: string) {
  const lower = name.toLowerCase();
  if (
    lower.includes("utun") ||
    lower.includes("tun") ||
    lower.includes("tap") ||
    lower.includes("vpn") ||
    lower.includes("vmnet") ||
    lower.includes("vbox") ||
    lower.includes("docker") ||
    lower.includes("bridge") ||
    lower.startsWith("br-")
  ) {
    return 0;
  }
  if (
    lower.startsWith("en") ||
    lower.startsWith("eth") ||
    lower.startsWith("wlan") ||
    lower.startsWith("wl")
  ) {
    return 3;
  }
  return 1;
}

export function GET() {
  const nets = os.networkInterfaces();
  const candidates: { ip: string; score: number }[] = [];

  for (const [name, entries] of Object.entries(nets)) {
    for (const net of entries || []) {
      if (net.family !== "IPv4" || net.internal) continue;
      candidates.push({ ip: net.address, score: scoreInterface(name) });
    }
  }

  if (candidates.length > 0) {
    candidates.sort((a, b) => b.score - a.score);
    return NextResponse.json({ ip: candidates[0].ip });
  }

  return NextResponse.json({ ip: "localhost" });
}
