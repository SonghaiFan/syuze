const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const next = require("next");
const { Server } = require("socket.io");
const { installProjectSocketAuth } = require("./scripts/socket-auth.cjs");

const dev = process.env.NODE_ENV !== "production";
const hostname = "0.0.0.0"; // Listen on all interfaces so mobile can connect via LAN
const displayHostname = hostname === "0.0.0.0" ? "localhost" : hostname;
const port = parseInt(process.env.PORT || "3000", 10);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

function createHttpServer(requestHandler) {
  const defaultKeyPath = path.join(process.cwd(), "certs", "localhost-key.pem");
  const defaultCertPath = path.join(process.cwd(), "certs", "localhost.pem");
  const keyPath = process.env.SSL_KEY_PATH || defaultKeyPath;
  const certPath = process.env.SSL_CERT_PATH || defaultCertPath;
  const shouldUseHttps =
    process.env.HTTPS === "1" ||
    (process.env.HTTPS !== "0" && fs.existsSync(keyPath) && fs.existsSync(certPath));

  if (!shouldUseHttps) {
    return {
      protocol: "http",
      server: http.createServer(requestHandler),
    };
  }

  try {
    const key = fs.readFileSync(keyPath);
    const cert = fs.readFileSync(certPath);
    return {
      protocol: "https",
      server: https.createServer({ key, cert }, requestHandler),
    };
  } catch (error) {
    console.warn("[Server] HTTPS init failed, fallback to HTTP:", error?.message || error);
    return {
      protocol: "http",
      server: http.createServer(requestHandler),
    };
  }
}

function normalizeSessionId(value) {
  if (typeof value !== "string") return "default";
  const safe = value.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  return safe || "default";
}

app.prepare().then(() => {
  const { protocol, server } = createHttpServer((req, res) => {
    try {
      const parsedUrl = new URL(req.url, `${protocol}://${req.headers.host || "localhost"}`);
      // Simple compatibility layer as Next.js expects parsedUrl.query
      // Note: This simple conversion does not support multi-value query params nicely,
      // but is sufficient for routing. If needed, a more robust query parser can be used.
      const compatibleUrl = {
        pathname: parsedUrl.pathname,
        query: Object.fromEntries(parsedUrl.searchParams),
      };
      handle(req, res, compatibleUrl);
    } catch (err) {
      console.error('Error occurred handling', req.url, err);
      res.statusCode = 500;
      res.end('internal server error');
    }
  });

  const io = new Server(server, {
    cors: { origin: "*" },
    // Sticker payloads are now metadata only; keep transport buffer small.
    maxHttpBufferSize: 1e6, // 1 MB
  });

  installProjectSocketAuth(io, {
    url: process.env.SUPABASE_UPSTREAM_URL,
    key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });

  io.on("connection", (socket) => {
    const sessionId = normalizeSessionId(
      socket.handshake.auth?.sessionId || socket.handshake.query?.sessionId
    );
    socket.data.sessionId = sessionId;
    socket.join(sessionId);

    console.log(`[Socket.IO] Client connected: ${socket.id}, session=${sessionId}`);

    // Database versions are the source of truth. Poll with the member token,
    // then broadcast only an invalidation; never accept client content broadcasts.
    const { createClient } = require("@supabase/supabase-js");
    const memberClient = createClient(process.env.SUPABASE_UPSTREAM_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${socket.handshake.auth.accessToken}` } },
    });
    let cursor = -1;
    let polling = false;
    const relay = setInterval(async () => {
      if (polling) return;
      polling = true;
      try {
        const result = await memberClient.from("projects").select("change_seq").eq("id", sessionId).maybeSingle();
        if (result.error || !result.data) { socket.disconnect(true); return; }
        if (result.data.change_seq !== cursor) {
          cursor = result.data.change_seq;
          socket.emit("board-changed", { projectId: sessionId, cursor });
        }
      } finally { polling = false; }
    }, 1000);
    relay.unref();
    socket.on("disconnect", () => clearInterval(relay));

    socket.on("disconnect", () => {
      console.log(`[Socket.IO] Client disconnected: ${socket.id}`);
    });
  });

  server.listen(port, hostname, () => {
    console.log(`> Ready on ${protocol}://${displayHostname}:${port}`);
    if (process.env.NEXT_PUBLIC_MOBILE_ORIGIN) return;
    // Also show the LAN IP for mobile access
    const os = require("os");
    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) {
      for (const net of nets[name]) {
        if (net.family === "IPv4" && !net.internal) {
          console.log(`> Mobile access: ${protocol}://${net.address}:${port}/mobile`);
        }
      }
    }
  });
});
