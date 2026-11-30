"use client";

/**
 * ดึงข้อความ PDF ในเบราว์เซอร์ของผู้ดูแล (ไม่ต้องอัปโหลดไฟล์ PDF ทั้งก้อนขึ้นเซิร์ฟเวอร์)
 * - text layer ด้วย pdf.js
 * - OCR ไทย+อังกฤษด้วย tesseract.js เมื่อหน้าไม่มีข้อความหรือข้อความเพี้ยน
 */
import type { PDFDocumentProxy } from "pdfjs-dist";
import { assessThaiText } from "./text-quality";

export async function sha256Hex(data: ArrayBuffer | string) {
  const buf = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);
  const hash = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function loadPdf(bytes: ArrayBuffer): Promise<PDFDocumentProxy> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  return pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
}

export async function extractTextLayer(doc: PDFDocumentProxy, pageNo: number) {
  const page = await doc.getPage(pageNo);
  const content = await page.getTextContent();
  let out = "";
  for (const it of content.items) {
    if (!("str" in it)) continue;
    out += it.str + (it.hasEOL ? "\n" : " ");
  }
  return out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

type OcrWorker = { recognize: (img: HTMLCanvasElement) => Promise<{ data: { text: string; confidence: number } }>; terminate: () => Promise<unknown> };
let ocrWorker: Promise<OcrWorker> | null = null;

/** โหลด tesseract ครั้งเดียว (ไฟล์ภาษาไทย+อังกฤษดาวน์โหลดจาก CDN ของ tesseract.js ครั้งแรก) */
export function getOcr() {
  ocrWorker ??= import("tesseract.js").then(({ createWorker }) => createWorker(["tha", "eng"]) as unknown as Promise<OcrWorker>);
  return ocrWorker;
}

export async function ocrPage(doc: PDFDocumentProxy, pageNo: number) {
  const page = await doc.getPage(pageNo);
  const viewport = page.getViewport({ scale: 2.2 });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, viewport }).promise;
  const worker = await getOcr();
  const r = await worker.recognize(canvas);
  canvas.width = canvas.height = 0; // คืนหน่วยความจำ
  // tesseract แยกตัวอักษรไทยด้วยช่องว่าง: รวมกลับเมื่อเป็นอักษรไทยติดกัน
  const text = r.data.text.replace(/(?<=[฀-๿]) (?=[฀-๿])/g, "").trim();
  return { text, confidence: r.data.confidence };
}

export type PageResult = { page_no: number; text: string; method: "text_layer" | "ocr" | "paste"; quality: "ok" | "garbled" | "empty" | "ocr_failed"; quality_score: number };

/** หนึ่งหน้า: ลอง text layer ก่อน ถ้าว่าง/เพี้ยน → OCR ถ้า OCR ยังแย่ → ocr_failed ให้ผู้ดูแลตรวจ */
export async function processPage(doc: PDFDocumentProxy, pageNo: number, onOcr?: () => void): Promise<PageResult> {
  const text = await extractTextLayer(doc, pageNo);
  const q = assessThaiText(text);
  if (q.quality === "ok") return { page_no: pageNo, text, method: "text_layer", quality: "ok", quality_score: q.score };
  onOcr?.();
  try {
    const o = await ocrPage(doc, pageNo);
    const q2 = assessThaiText(o.text);
    if (q2.quality === "ok" && o.confidence >= 55) return { page_no: pageNo, text: o.text, method: "ocr", quality: "ok", quality_score: Math.min(q2.score, o.confidence / 100) };
    // OCR ไม่ดีพอ: เก็บข้อความที่ดีกว่าไว้ และติดสถานะให้ตรวจ
    const keep = o.text.length > text.length ? o.text : text;
    return { page_no: pageNo, text: keep, method: o.text.length > text.length ? "ocr" : "text_layer", quality: "ocr_failed", quality_score: Math.min(q2.score, o.confidence / 100) };
  } catch {
    return { page_no: pageNo, text, method: "text_layer", quality: q.quality === "empty" ? "empty" : "garbled", quality_score: q.score };
  }
}
