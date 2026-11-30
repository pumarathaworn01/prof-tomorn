/**
 * ประเมินคุณภาพข้อความไทยที่ดึงจาก PDF (ใช้ได้ทั้งฝั่งเบราว์เซอร์และเซิร์ฟเวอร์)
 *
 * อาการเพี้ยนที่พบบ่อยจากไฟล์จริง:
 *  1) สระบน/ล่างและวรรณยุกต์หายทั้งหมด เช่น "สรปการประเมน" (ควรเป็น "สรุปการประเมิน")
 *  2) คำถูกแยกด้วยช่องว่างตรงตำแหน่งสระที่หาย เช่น "ข อสอบ" "ช วยกน"
 *  3) อักขระ Private Use Area (U+F700–U+F8FF) จากฟอนต์ไทยรุ่นเก่า
 *  4) อักขระแทนที่ (U+FFFD)
 */
export type TextQuality = { quality: "ok" | "garbled" | "empty"; score: number; reasons: string[] };

const THAI = /[ก-๛]/g;
// สระบน/ล่าง ไม้หันอากาศ และวรรณยุกต์ (ตัวที่มักหายเมื่อ text layer เสีย)
const MARKS = /[ัิ-ฺ็-๎]/g;
const PUA = /[-]/g;

export function assessThaiText(raw: string): TextQuality {
  const text = raw ?? "";
  const compact = text.replace(/\s+/g, "");
  if (compact.length < 15) return { quality: "empty", score: 0, reasons: ["ข้อความน้อยเกินไป อาจเป็นหน้าสแกน"] };

  const reasons: string[] = [];
  let score = 1;
  const thai = (compact.match(THAI) ?? []).length;
  const marks = (compact.match(MARKS) ?? []).length;
  const pua = (compact.match(PUA) ?? []).length;
  const repl = (compact.match(/�/g) ?? []).length;

  if (pua / compact.length > 0.005) {
    score -= 0.6;
    reasons.push("พบอักขระฟอนต์ไทยรุ่นเก่า (Private Use Area)");
  }
  if (repl / compact.length > 0.005) {
    score -= 0.5;
    reasons.push("พบอักขระที่ถอดรหัสไม่ได้");
  }
  if (thai >= 30) {
    // ข้อความไทยปกติมีสระบน/ล่าง+วรรณยุกต์ราว 15–30% ของอักษรไทย
    const ratio = marks / thai;
    if (ratio < 0.07) {
      score -= 0.7;
      reasons.push(`สระ/วรรณยุกต์หายผิดปกติ (${(ratio * 100).toFixed(1)}%)`);
    } else if (ratio < 0.1) {
      score -= 0.35;
      reasons.push(`สระ/วรรณยุกต์น้อยกว่าปกติ (${(ratio * 100).toFixed(1)}%)`);
    }
    // ตัวพยัญชนะไทยตัวเดียวโดดๆ ระหว่างช่องว่าง เช่น "ข อ" "ช วย"
    const tokens = text.split(/\s+/).filter((t) => /[ก-๛]/.test(t));
    const singles = tokens.filter((t) => /^[ก-ฮ]$/.test(t)).length;
    if (tokens.length >= 10 && singles / tokens.length > 0.08) {
      score -= 0.3;
      reasons.push("คำถูกแยกเป็นพยัญชนะเดี่ยวผิดปกติ");
    }
  }
  score = Math.max(0, Math.round(score * 100) / 100);
  return { quality: score < 0.6 ? "garbled" : "ok", score, reasons };
}
