/** @type {import('next').NextConfig} */
const allowedDevOrigins = (process.env.ALLOWED_DEV_ORIGINS || "")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);

const nextConfig = {
  distDir: process.env.FABULA_DIST_DIR || ".next",
  ...(allowedDevOrigins.length > 0 ? { allowedDevOrigins } : {}),
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
