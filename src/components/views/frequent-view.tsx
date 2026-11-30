"use client";

import { ExternalLink, Flame, Play, Star } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { fmt } from "@/lib/i18n/dict";
import type { DocFrequencyRow, FrequencyRow } from "@/lib/repo/frequency";
import { WARDS, type Ward } from "@/lib/schemas";
import { usePick, usePrefs } from "../providers";
import { Badge, Button, Card, Segmented } from "../ui";

// ต้องตรงกับ MUST_KNOW_MIN / HIGH_YIELD_MIN ใน lib/repo/frequency.ts
export function FreqBadge({ n, must = 3, high = 2 }: { n: number; must?: number; high?: number }) {
  const { t } = usePrefs();
  if (n >= must) return <Badge tone="danger"><Flame aria-hidden />{t.frequent.mustKnow}</Badge>;
  if (n >= high) return <Badge tone="warning"><Star aria-hidden />{t.frequent.highYield}</Badge>;
  return null;
}

// ป้ายของแท็บ "เจอบ่อยในเอกสาร" นับเป็นจำนวนไฟล์
const DOC_MUST = 4;
const DOC_HIGH = 3;

export function FrequentView({ rows, docRows, must, high }: { rows: FrequencyRow[]; docRows: DocFrequencyRow[]; must: number; high: number }) {
  const { t } = usePrefs();
  const [tab, setTab] = useState<"docs" | "confirmed">("docs");
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">{t.frequent.title}</h1>
      </div>
      <Segmented label={t.frequent.title} value={tab} onChange={setTab} options={[{ value: "docs", label: `${t.frequent.tabDocs} (${docRows.length})` }, { value: "confirmed", label: `${t.frequent.tabConfirmed} (${rows.length})` }]} />
      {tab === "docs" ? <DocFrequency rows={docRows} /> : <ConfirmedFrequency rows={rows} must={must} high={high} />}
    </div>
  );
}

function DocFrequency({ rows }: { rows: DocFrequencyRow[] }) {
  const { t } = usePrefs();
  const pick = usePick();
  const [view, setView] = useState<"overall" | "ward">("overall");
  const groups = view === "overall" ? [{ ward: null as Ward | null, rows }] : WARDS.map((w) => ({ ward: w as Ward | null, rows: rows.filter((r) => r.ward === w) })).filter((g) => g.rows.length);
  return (
    <div className="space-y-5">
      <p className="text-muted">{t.frequent.docsSubtitle}</p>
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <Segmented label={t.frequent.byWard} value={view} onChange={setView} options={[{ value: "overall", label: t.frequent.overall }, { value: "ward", label: t.frequent.byWard }]} />
        <p className="text-sm text-muted">{fmt(t.frequent.docsCriteria, { must: DOC_MUST, high: DOC_HIGH })}</p>
      </Card>
      {rows.length === 0 && <Card><p className="text-muted">{t.frequent.docsEmpty}</p></Card>}
      {groups.map((g) => (
        <section key={g.ward ?? "all"} className="space-y-2">
          {g.ward && <h2 className="text-lg font-bold">{t.wardShort[g.ward]} — {t.wards[g.ward]}</h2>}
          <Card glass={false} className="overflow-x-auto p-0">
            <table className="w-full min-w-[640px] text-left text-[15px]">
              <thead className="bg-solid-2 text-sm text-muted">
                <tr>
                  <th className="px-4 py-3">#</th>
                  <th className="px-3 py-3">{t.bank.title}</th>
                  <th className="px-3 py-3 text-right">{t.frequent.hits}</th>
                  <th className="px-3 py-3">{t.frequent.years}</th>
                  <th className="px-3 py-3">{t.frequent.evidence}</th>
                </tr>
              </thead>
              <tbody>
                {g.rows.map((r, i) => (
                  <tr key={r.topic_id} className="border-t border-border align-top">
                    <td className="tabular px-4 py-3 text-muted">{i + 1}</td>
                    <td className="px-3 py-3">
                      <div className="font-bold">{pick(r.name_th, r.name_en)}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <Badge>{t.wardShort[r.ward as Ward]}</Badge>
                        <FreqBadge n={r.hit_count} must={DOC_MUST} high={DOC_HIGH} />
                        <span className="text-xs text-muted">{r.exam_count} {t.frequent.questions}</span>
                      </div>
                      {r.practice_exam_id && (
                        <Button asChild size="sm" variant="soft" className="mt-2"><Link href={`/practice/${r.practice_exam_id}`}><Play aria-hidden />{t.frequent.practice}</Link></Button>
                      )}
                    </td>
                    <td className="tabular px-3 py-3 text-right text-lg font-bold">{r.hit_count}</td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1">
                        {[...r.years].sort().reverse().map((y) => <Badge key={y} tone="info" className="tabular">{y}</Badge>)}
                        {r.undated_count > 0 && <Badge className="tabular">{fmt(t.frequent.undated, { n: r.undated_count })}</Badge>}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-sm">
                      <ul className="space-y-1">
                        {r.files.slice(0, 8).map((f, k) => (
                          <li key={k}>
                            {f.year_be ? <span className="tabular font-bold">{f.year_be}{f.round_no ? `/${f.round_no}` : ""} · </span> : null}
                            <span className="break-all">{f.file_name.split("/").pop()}</span>
                          </li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </section>
      ))}
    </div>
  );
}

function ConfirmedFrequency({ rows, must, high }: { rows: FrequencyRow[]; must: number; high: number }) {
  const { t } = usePrefs();
  const pick = usePick();
  const [view, setView] = useState<"overall" | "ward">("overall");
  const groups = view === "overall" ? [{ ward: null as Ward | null, rows }] : WARDS.map((w) => ({ ward: w as Ward | null, rows: rows.filter((r) => r.ward === w) })).filter((g) => g.rows.length);

  return (
    <div className="space-y-5">
      <p className="text-muted">{t.frequent.subtitle}</p>
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <Segmented label={t.frequent.title} value={view} onChange={setView} options={[{ value: "overall", label: t.frequent.overall }, { value: "ward", label: t.frequent.byWard }]} />
        <p className="text-sm text-muted">{fmt(t.frequent.criteria, { must, high })}</p>
      </Card>

      {rows.length === 0 && <Card><p className="text-muted">{t.frequent.empty}</p></Card>}

      {groups.map((g) => (
        <section key={g.ward ?? "all"} className="space-y-2">
          {g.ward && <h2 className="text-lg font-bold">{t.wardShort[g.ward]} — {t.wards[g.ward]}</h2>}
          <Card glass={false} className="overflow-x-auto p-0">
            <table className="w-full min-w-[640px] text-left text-[15px]">
              <thead className="bg-solid-2 text-sm text-muted">
                <tr>
                  <th className="px-4 py-3">#</th>
                  <th className="px-3 py-3">{t.bank.title}</th>
                  <th className="px-3 py-3 text-right">{t.frequent.rounds}</th>
                  <th className="px-3 py-3">{t.frequent.years}</th>
                  <th className="px-3 py-3">{t.frequent.evidence}</th>
                </tr>
              </thead>
              <tbody>
                {g.rows.map((r, i) => (
                  <tr key={r.topic_id} className="border-t border-border align-top">
                    <td className="tabular px-4 py-3 text-muted">{i + 1}</td>
                    <td className="px-3 py-3">
                      <div className="font-bold">{pick(r.name_th, r.name_en)}</div>
                      <div className="mt-1 flex flex-wrap gap-1"><Badge>{t.wardShort[r.ward as Ward]}</Badge><FreqBadge n={r.sitting_count} must={must} high={high} /></div>
                    </td>
                    <td className="tabular px-3 py-3 text-right text-lg font-bold">{r.sitting_count}</td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1">{[...r.sittings].sort().reverse().map((s) => <Badge key={s} tone="info" className="tabular">{s}</Badge>)}</div>
                    </td>
                    <td className="px-3 py-3 text-sm">
                      <ul className="space-y-1">
                        {r.evidence.map((e, k) => (
                          <li key={k}>
                            <span className="tabular font-bold">{e.year_be}/{e.round_no}</span> · {e.source_url ? <a href={e.source_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">{e.file_name}<ExternalLink className="size-3" aria-hidden /></a> : e.file_name}
                            {e.page_from ? ` · ${t.frequent.page} ${e.page_from}` : ""} · <span className="text-muted">{t.sourceTypes[e.source_type as keyof typeof t.sourceTypes]}</span>
                            {e.quote && <div className="text-muted">“{e.quote.slice(0, 120)}”</div>}
                          </li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </section>
      ))}
    </div>
  );
}
