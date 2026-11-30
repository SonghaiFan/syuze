"use client";

import { useEffect, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";

export function useSocket(sessionId?: string | null) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  useEffect(() => {
    if (!sessionId) return;
    const client = getSupabaseBrowserClient();
    const connection = io({
      transports: ["websocket", "polling"],
      auth: (done) => {
        void client.auth.getSession().then(({ data }) => done({ sessionId, accessToken: data.session?.access_token || "" }))
          .catch(() => done({ sessionId }));
      },
    });
    setSocket(connection);
    connection.on("connect", () => setIsConnected(true));
    connection.on("disconnect", () => setIsConnected(false));
    const { data: listener } = client.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") connection.disconnect();
      if (event === "TOKEN_REFRESHED") connection.disconnect().connect();
    });
    return () => {
      listener.subscription.unsubscribe();
      connection.disconnect();
    };
  }, [sessionId]);
  return { socket, isConnected };
}
