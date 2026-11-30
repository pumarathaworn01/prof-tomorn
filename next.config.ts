import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // หน้าส่วนใหญ่อ่าน cookie (ภาษา ธีม session) จึงให้เรนเดอร์แบบ dynamic ปกติ
  cacheComponents: false,
  // PGlite (โหมดสาธิต) และ postgres driver ต้องรันแบบ Node module ปกติ ไม่ bundle
  serverExternalPackages: ["@electric-sql/pglite", "postgres"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
