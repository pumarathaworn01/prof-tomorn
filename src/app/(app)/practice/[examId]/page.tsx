import { notFound, redirect } from "next/navigation";
import { MeqPractice } from "@/components/exam/meq-practice";
import { OscePractice } from "@/components/exam/osce-practice";
import type { AttemptState } from "@/components/exam/types";
import { pageMember } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { UUID } from "@/lib/http";
import { findActiveAttempt } from "@/lib/repo/attempts";
import { getPracticeExam } from "@/lib/repo/exams";

export default async function PracticePage({ params }: { params: Promise<{ examId: string }> }) {
  const { examId } = await params;
  if (!UUID.test(examId)) notFound();
  const me = await pageMember();
  const db = await getDb();
  const exam = await getPracticeExam(db, me.groupId, examId).catch(() => null);
  if (!exam) notFound();
  // เปิดหน้าใหม่ / รีเฟรช / แท็บที่สอง: กลับไป attempt เดิมด้วย deadline เดิมจากเซิร์ฟเวอร์
  const active = await findActiveAttempt(db, me.id, examId);
  if (active && "finishedId" in active) redirect(`/results/${active.finishedId}`);
  const resume = (active as AttemptState | null) ?? null;
  const plain = JSON.parse(JSON.stringify({ exam, resume }));
  return plain.exam.format === "OSCE" ? <OscePractice exam={plain.exam} resume={plain.resume} /> : <MeqPractice exam={plain.exam} resume={plain.resume} />;
}
