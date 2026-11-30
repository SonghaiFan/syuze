const { createClient } = require("@supabase/supabase-js");

function installProjectSocketAuth(io, { url, key }) {
  async function membership(socket) {
    const auth = socket.handshake.auth || {};
    if (typeof auth.accessToken !== "string" || typeof auth.sessionId !== "string" ||
        !/^[0-9a-f-]{36}$/i.test(auth.sessionId) || !url || !key) throw new Error("Authentication required");
    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${auth.accessToken}` } },
    });
    const { data: identity, error } = await client.auth.getUser(auth.accessToken);
    if (error || !identity.user) throw new Error("Authentication required");
    const { data } = await client.from("project_members").select("role")
      .eq("project_id", auth.sessionId).eq("user_id", identity.user.id).is("revoked_at", null).maybeSingle();
    if (!data) throw new Error("Project membership required");
    return data.role;
  }
  io.use(async (socket, next) => {
    try {
      socket.data.role = await membership(socket);
      next();
    } catch { next(new Error("Project authentication failed")); }
  });
  io.on("connection", (socket) => {
    socket.use(async ([event], next) => {
      try {
        const role = await membership(socket);
        if (role === "viewer" && event !== "desktop-sticker-received") throw new Error("Read-only project");
        if (["show-card", "phase-change"].includes(event) && !["owner", "editor"].includes(role)) throw new Error("Editor required");
        next();
      } catch { next(new Error("Project permission denied")); }
    });
    socket.on("error", () => socket.disconnect(true));
    // Re-check passive subscribers too, so revoked sessions stop receiving data.
    const timer = setInterval(() => { void membership(socket).catch(() => socket.disconnect(true)); }, 15_000);
    timer.unref();
    socket.on("disconnect", () => clearInterval(timer));
  });
}
module.exports = { installProjectSocketAuth };
