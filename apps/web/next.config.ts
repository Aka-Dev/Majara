import dotenv from "dotenv";
import path from "node:path";
import type { NextConfig } from "next";

// Load repo-root .env during local development
dotenv.config({ path: path.resolve(import.meta.dirname, "../../.env") });

const nextConfig: NextConfig = {
  transpilePackages: ["@newsletter/core", "@newsletter/db"],
  experimental: {
    staleTimes: {
      dynamic: 30,
    },
    optimizePackageImports: ["recharts", "lucide-react"],
  },
  serverExternalPackages: [
    "@newsletter/agent",
    "jsdom",
    "nodemailer",
    "@mozilla/readability",
    "@opentelemetry/sdk-trace-node",
    "@opentelemetry/api",
    "@langfuse/otel",
    "@langfuse/tracing",
    "rss-parser",
  ],
};

export default nextConfig;
