import { notFound } from "next/navigation";
import { ExamEditView } from "@/components/admin/exam-edit-view";
import { pageOwner } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { UUID } from "@/lib/http";
import { getExamAsDraft } from "@/lib/repo/exams";

export default async function ExamEditPage({ params }: { params: Promise<{ examId: string }> }) {
  const { examId } = await params;
  if (!UUID.test(examId)) notFound();
  const me = await pageOwner();
  const data = await getExamAsDraft(await getDb(), me.groupId, examId).catch(() => null);
  if (!data) notFound();
  return <ExamEditView data={JSON.parse(JSON.stringify(data))} />;
}
