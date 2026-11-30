"use client";

import { Pencil, Play, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { fmt } from "@/lib/i18n/dict";
import type { BankExam } from "@/lib/repo/exams";
import { WARDS, type Ward } from "@/lib/schemas";
import { usePick, usePrefs } from "../providers";
import { Badge, Button, Card, Input, Segmented, Select } from "../ui";

export function BankView({ exams, synonyms, isOwner, initialFormat, initialWard }: { exams: BankExam[]; synonyms: Record<string, string[]>; isOwner: boolean; initialFormat: "all" | "OSCE" | "MEQ"; initialWard: string }) {
  const { t } = usePrefs();
  const pick = usePick();
  const [q, setQ] = useState("");
  const [format, setFormat] = useState<"all" | "OSCE" | "MEQ">(initialFormat);
  const [ward, setWard] = useState<string>(initialWard);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return exams.filter((e) => {
      if (format !== "all" && e.format !== format) return false;
      if (ward !== "all" && e.ward !== ward) return false;
      if (!needle) return true;
      const hay = [e.title, e.title_en, e.topic_name_th, e.topic_name_en, e.topic_key, ...(synonyms[e.topic_key ?? ""] ?? [])].join(" ").toLowerCase();
      return hay.includes(needle);
    });
  }, [exams, q, format, ward, synonyms]);

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">{t.bank.title}</h1>
      <Card className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden />
          <Input aria-label={t.common.search} placeholder={t.bank.searchPh} value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
        </div>
        <Segmented label={t.bank.format} value={format} onChange={setFormat} options={[{ value: "all", label: t.common.all }, { value: "OSCE", label: "OSCE" }, { value: "MEQ", label: "MEQ" }]} />
        <Select aria-label={t.bank.ward} value={ward} onChange={(e) => setWard(e.target.value)} className="md:w-64">
          <option value="all">{t.bank.ward}: {t.common.all}</option>
          {WARDS.map((w) => <option key={w} value={w}>{t.wardShort[w]} — {t.wards[w]}</option>)}
        </Select>
      </Card>

      {list.length === 0 ? (
        <Card><p className="text-muted">{t.bank.empty}</p></Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {list.map((e) => <ExamCard key={e.id} e={e} isOwner={isOwner} title={pick(e.title, e.title_en)} />)}
        </div>
      )}
    </div>
  );
}

function ExamCard({ e, isOwner, title }: { e: BankExam; isOwner: boolean; title: string }) {
  const { t } = usePrefs();
  // ปี/รอบที่ทราบจากหลักฐาน: แสดงได้แม้ยังไม่ยืนยันรอบ (แต่ไม่นับความถี่)
  const known = e.sources.filter((s) => s.year_be);
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone="primary">{e.format}</Badge>
        <Badge>{t.wardShort[e.ward as Ward]} · {t.wards[e.ward as Ward]}</Badge>
        {e.station_kind && <Badge tone="info">{t.stationKinds[e.station_kind as keyof typeof t.stationKinds]}</Badge>}
        {e.is_demo && <Badge tone="warning">{t.common.demoBadge}</Badge>}
        {e.status === "draft" && <Badge tone="warning">{e.version_status === "ai_draft" ? t.bank.rubricPending : t.bank.draft}</Badge>}
        {e.confirmed_sittings > 0 && <Badge tone="success">{fmt(t.bank.confirmedTimes, { n: e.confirmed_sittings })}</Badge>}
      </div>
      <div>
        <h2 className="font-bold leading-snug">{title}</h2>
        <div className="text-sm text-muted">
          {e.default_minutes} {t.common.min} · {e.format === "MEQ" ? `${e.part_count} ${t.bank.parts} · ` : ""}{e.item_count} {t.bank.items}
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5 text-xs">
        {e.sources.slice(0, 3).map((s, i) => (
          <Badge key={i} tone={s.source_type === "nl3_real" || s.source_type === "nl3_recall" ? "success" : "neutral"}>{t.sourceTypes[s.source_type as keyof typeof t.sourceTypes]}</Badge>
        ))}
        {known.map((s, i) => (
          <Badge key={`y${i}`} tone="info">{s.round_no ? fmt(t.bank.sitting, { year: s.year_be!, round: s.round_no }) : fmt(t.bank.yearOnly, { year: s.year_be! })}</Badge>
        ))}
      </div>
      <div className="mt-auto flex gap-2">
        {e.status === "approved" && <Button asChild size="sm"><Link href={`/practice/${e.id}`}><Play aria-hidden />{t.bank.practice}</Link></Button>}
        {isOwner && <Button asChild size="sm" variant="secondary"><Link href={`/admin/review/${e.id}`}><Pencil aria-hidden />{t.bank.edit}</Link></Button>}
      </div>
    </Card>
  );
}
