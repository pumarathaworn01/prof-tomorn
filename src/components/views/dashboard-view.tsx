"use client";

import { ArrowRight, BookOpen, ClipboardCheck, Flame, Mic, PenLine } from "lucide-react";
import Link from "next/link";
import type { listHistory } from "@/lib/repo/attempts";
import type { FrequencyRow } from "@/lib/repo/frequency";
import { fmtClock } from "@/lib/client";
import { usePick, usePrefs } from "../providers";
import { Badge, Button, Card } from "../ui";
import { FreqBadge } from "./frequent-view";

type Data = {
  name: string;
  isOwner: boolean;
  stats: { attempts: number; avg: number | null; review: number; bank: number };
  recent: Awaited<ReturnType<typeof listHistory>>;
  frequent: FrequencyRow[];
  firstOsce: string | null;
  firstMeq: string | null;
  pendingDrafts: number;
  draftExams: number;
};

export function DashboardView({ data }: { data: Data }) {
  const { t, lang } = usePrefs();
  const pick = usePick();
  const stats = [
    { label: t.dashboard.stats.attempts, value: data.stats.attempts },
    { label: t.dashboard.stats.avg, value: data.stats.avg == null ? "—" : `${data.stats.avg}%` },
    { label: t.dashboard.stats.review, value: data.stats.review },
    { label: t.dashboard.stats.bank, value: data.stats.bank },
  ];
  return (
    <div className="space-y-6">
      <div>
        <p className="text-muted">{t.dashboard.hello}</p>
        <h1 className="text-2xl font-bold sm:text-3xl">{data.name}</h1>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {stats.map((s) => (
          <Card key={s.label} className="p-4">
            <div className="text-sm font-bold text-muted">{s.label}</div>
            <div className="tabular text-3xl font-bold">{s.value}</div>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-lg font-bold"><Mic className="size-5 text-primary" aria-hidden />{t.dashboard.startOsce}</h2>
          <p className="text-sm text-muted">{t.osce.procedureHint}</p>
          <div className="mt-auto flex gap-2">
            <Button asChild><Link href={data.firstOsce ? `/practice/${data.firstOsce}` : "/bank?format=OSCE"}>{t.dashboard.quickStart}<ArrowRight aria-hidden /></Link></Button>
            <Button asChild variant="secondary"><Link href="/bank?format=OSCE"><BookOpen aria-hidden />{t.nav.bank}</Link></Button>
          </div>
        </Card>
        <Card className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-lg font-bold"><PenLine className="size-5 text-primary" aria-hidden />{t.dashboard.startMeq}</h2>
          <p className="text-sm text-muted">{t.meq.clockNote}</p>
          <div className="mt-auto flex gap-2">
            <Button asChild><Link href={data.firstMeq ? `/practice/${data.firstMeq}` : "/bank?format=MEQ"}>{t.dashboard.quickStart}<ArrowRight aria-hidden /></Link></Button>
            <Button asChild variant="secondary"><Link href="/bank?format=MEQ"><BookOpen aria-hidden />{t.nav.bank}</Link></Button>
          </div>
        </Card>
      </div>

      {data.isOwner && (data.pendingDrafts > 0 || data.draftExams > 0) && (
        <Card className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-bold"><ClipboardCheck className="size-5 text-warning" aria-hidden />{t.dashboard.adminTodo}</div>
          <div className="flex flex-wrap gap-2">
            {data.pendingDrafts > 0 && <Badge tone="warning">{t.dashboard.pendingDrafts}: {data.pendingDrafts}</Badge>}
            {data.draftExams > 0 && <Badge tone="warning">{t.bank.rubricPending}: {data.draftExams}</Badge>}
            <Button asChild size="sm" variant="soft"><Link href="/admin/review">{t.nav.review}</Link></Button>
          </div>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <h2 className="mb-3 text-lg font-bold">{t.dashboard.recent}</h2>
          {data.recent.length === 0 ? (
            <p className="text-muted">{t.dashboard.noRecent}</p>
          ) : (
            <ul className="divide-y divide-border">
              {data.recent.map((h) => (
                <li key={h.id}>
                  <Link href={["reading", "in_progress"].includes(h.status) ? `/practice/${h.exam_id}` : `/results/${h.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5 hover:text-primary">
                    <span className="min-w-0">
                      <span className="block truncate font-bold">{pick(h.title, h.title_en)}</span>
                      <span className="text-xs text-muted">{h.format} · {new Date(h.created_at).toLocaleDateString(lang === "th" ? "th-TH" : "en-GB")} · <span className="tabular">{fmtClock(h.time_spent_seconds ?? 0)}</span></span>
                    </span>
                    <span className="flex items-center gap-2">
                      {h.is_simulated && <Badge tone="warning">{t.common.simulated}</Badge>}
                      <Badge tone={h.status === "graded" ? "success" : h.status === "needs_review" ? "warning" : "neutral"}>{t.attemptStatus[h.status as keyof typeof t.attemptStatus]}</Badge>
                      {h.max_score != null && <span className="tabular font-bold">{h.total_score}/{h.max_score}</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="lg:col-span-2">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-bold"><Flame className="size-5 text-primary" aria-hidden />{t.dashboard.topFrequent}</h2>
          {data.frequent.length === 0 ? (
            <p className="text-sm text-muted">{t.dashboard.noFrequent}</p>
          ) : (
            <ol className="space-y-2">
              {data.frequent.map((f, i) => (
                <li key={f.topic_id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate"><span className="tabular mr-2 text-muted">{i + 1}.</span><span className="font-bold">{pick(f.name_th, f.name_en)}</span> <span className="text-xs text-muted">{t.wardShort[f.ward as keyof typeof t.wardShort]}</span></span>
                  <span className="flex items-center gap-1.5"><FreqBadge n={f.sitting_count} /><span className="tabular text-sm font-bold">×{f.sitting_count}</span></span>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </div>
  );
}
