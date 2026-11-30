// คัดลอก pdf.js worker ไปไว้ใน public/ ให้เบราว์เซอร์โหลดจากโดเมนเดียวกัน
import fs from "node:fs";
fs.mkdirSync("public", { recursive: true });
fs.copyFileSync("node_modules/pdfjs-dist/build/pdf.worker.min.mjs", "public/pdf.worker.min.mjs");
console.log("copied pdf.worker.min.mjs");
