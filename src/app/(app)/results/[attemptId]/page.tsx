import { notFound } from "next/navigation";
import { ResultView } from "@/components/results/result-view";
import { pageMember } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { UUID } from "@/lib/http";
import { getResultBundle } from "@/lib/repo/attempts";

export default async function ResultPage({ params }: { params: Promise<{ attemptId: string }> }) {
  const { attemptId } = await params;
  if (!UUID.test(attemptId)) notFound();
  const me = await pageMember();
  // ผลของคนอื่น: getResultBundle โยน NOT_FOUND → แสดง 404 (ไม่บอกว่ามีอยู่)
  const bundle = await getResultBundle(await getDb(), me.id, attemptId).catch(() => null);
  if (!bundle) notFound();
  return <ResultView data={JSON.parse(JSON.stringify(bundle))} />;
}
