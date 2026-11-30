"use client";

import { useEffect, useState } from "react";
import type { Socket } from "socket.io-client";
import { type Phase } from "@/domain/board/types";

export interface StoryFeedItem {
  id: string;
  type: "voice" | "photo";
  phase: Phase;
  phaseLabel: string;
  cardName: string;
  prompt?: string;
  textPreview?: string;
  audio?: string;
  audioMimeType?: string;
  image?: string;
  createdAt: number;
}

interface UseWhiteboardSocketParams {
  socket: Socket | null;
  sessionId: string | null;
  setConnected: (connected: boolean) => void;
}

function isLocalHostname(hostname: string) {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "0.0.0.0"
  );
}

export function useWhiteboardSocket({
  socket,
  sessionId,
  setConnected,
}: UseWhiteboardSocketParams) {
  const [mobileUrl, setMobileUrl] = useState("");

  useEffect(() => {
    if (!socket) return;
    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    setConnected(socket.connected);

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
    };
  }, [socket, setConnected]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!sessionId) {
      setMobileUrl("");
      return;
    }
    const port = window.location.port;
    const protocol = window.location.protocol;
    const host = window.location.hostname;
    const encodedSessionId = encodeURIComponent(sessionId);
    const mobileOrigin = process.env.NEXT_PUBLIC_MOBILE_ORIGIN;
    if (mobileOrigin) {
      const url = new URL("/mobile", mobileOrigin);
      url.searchParams.set("session", sessionId);
      setMobileUrl(url.toString());
      return;
    }
    const buildUrl = (targetHost: string) =>
      `${protocol}//${targetHost}${port ? `:${port}` : ""}/mobile?session=${encodedSessionId}`;

    if (host && !isLocalHostname(host)) {
      setMobileUrl(buildUrl(host));
      return;
    }

    fetch("/api/lan-ip")
      .then(async (res) => {
        const json = await res.json();
        const ip = typeof json?.ip === "string" ? json.ip : host;
        setMobileUrl(buildUrl(ip));
      })
      .catch(() => {
        setMobileUrl(buildUrl(host || "localhost"));
      });
  }, [sessionId]);

  useEffect(() => {
    if (!socket) return;
    const changed = () => window.dispatchEvent(new Event("fabula:board-changed"));
    socket.on("board-changed", changed);
    socket.on("connect", changed);
    return () => { socket.off("board-changed", changed); socket.off("connect", changed); };
  }, [socket]);

  return {
    mobileUrl,
  };
}
