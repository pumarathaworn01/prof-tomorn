"use client";

import { Lock } from "lucide-react";
import Link from "next/link";
import { fmtClock } from "@/lib/client";
import { fmt } from "@/lib/i18n/dict";
import type { listHistory } from "@/lib/repo/attempts";
import { usePick, usePrefs } from "../providers";
import { Badge, Button, Card } from "../ui";

type Row = Awaited<ReturnType<typeof listHistory>>[number];

export function HistoryView({ rows }: { rows: Row[] }) {
  const { t, lang } = usePrefs();
  const pick = usePick();
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">{t.history.title}</h1>
        <p className="flex items-center gap-1.5 text-sm text-muted"><Lock className="size-4" aria-hidden />{t.history.privacy}</p>
      </div>
      {rows.length === 0 ? (
        <Card><p className="text-muted">{t.history.empty}</p></Card>
      ) : (
        <Card glass={false} className="overflow-x-auto p-0">
          <table className="w-full min-w-[700px] text-left text-[15px]">
            <thead className="bg-solid-2 text-sm text-muted">
              <tr>
                <th className="px-4 py-3">{t.history.date}</th>
                <th className="px-3 py-3">{t.history.exam}</th>
                <th className="px-3 py-3">{t.results.timeUsed}</th>
                <th className="px-3 py-3">{t.common.status}</th>
                <th className="px-3 py-3 text-right">{t.history.result}</th>
                <th className="px-3 py-3" />
              </tr>
            </thead>
            <tbody>
              {rows.map((h) => {
                const active = h.status === "reading" || h.status === "in_progress";
                return (
                  <tr key={h.id} className="border-t border-border">
                    <td className="tabular px-4 py-3 text-sm">{new Date(h.created_at).toLocaleString(lang === "th" ? "th-TH" : "en-GB", { dateStyle: "medium", timeStyle: "short" })}</td>
                    <td className="px-3 py-3">
                      <div className="font-bold">{pick(h.title, h.title_en)}</div>
                      <div className="flex flex-wrap gap-1 text-xs">
                        <Badge tone="primary">{h.format}</Badge>
                        <Badge>{fmt(t.results.rubricVersion, { v: h.exam_version })}</Badge>
                        {h.is_demo && <Badge tone="warning">{t.common.demoBadge}</Badge>}
                        {h.is_simulated && <Badge tone="warning">{t.common.simulated}</Badge>}
                      </div>
                    </td>
                    <td className="tabular px-3 py-3 text-sm">
                      {fmtClock(h.time_spent_seconds ?? 0)} / {fmtClock(h.duration_seconds)}
                      {h.is_overtime && <Badge tone="danger" className="ml-1">{t.results.overtime}</Badge>}
                    </td>
                    <td className="px-3 py-3"><Badge tone={h.status === "graded" ? "success" : h.status === "needs_review" ? "warning" : h.status === "error" ? "danger" : "neutral"}>{t.attemptStatus[h.status as keyof typeof t.attemptStatus]}</Badge></td>
                    <td className="tabular px-3 py-3 text-right font-bold">
                      {h.max_score != null ? `${h.total_score}/${h.max_score}` : "—"}
                      {h.passed != null && <div><Badge tone={h.passed ? "success" : "danger"}>{h.passed ? t.results.passed : t.results.failed}</Badge></div>}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <Button asChild size="sm" variant={active ? "primary" : "secondary"}>
                        <Link href={active ? `/practice/${h.exam_id}` : `/results/${h.id}`}>{active ? t.history.resume : t.history.open}</Link>
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
