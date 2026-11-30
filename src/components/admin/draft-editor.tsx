"use client";

import { Plus, Trash2 } from "lucide-react";
import { SOURCE_TYPES, WARDS, type ExamDraft, type SourceType, type Ward } from "@/lib/schemas";
import { usePrefs } from "../providers";
import { Badge, Button, Input, Label, Select, Textarea } from "../ui";

const nums = (s: string) => s.split(/[,/\s]+/).map(Number).filter((n) => Number.isFinite(n));
const list = (s: string) => s.split(/[;\n]/).map((x) => x.trim()).filter(Boolean);
const numOrNull = (s: string) => (s.trim() === "" ? null : Number(s));

/** ฟอร์มแก้โจทย์ + Rubric + พาร์ท MEQ + เงื่อนไขลำดับ + แหล่งที่มา (ใช้ทั้งร่างนำเข้าและแก้ข้อสอบเดิม) */
export function DraftEditor({ value, onChange, lockSources = false }: { value: ExamDraft; onChange: (d: ExamDraft) => void; lockSources?: boolean }) {
  const { t } = usePrefs();
  const f = t.admin.review.fields;
  const set = (p: Partial<ExamDraft>) => onChange({ ...value, ...p });
  const setItem = (i: number, p: Partial<ExamDraft["items"][number]>) => set({ items: value.items.map((x, k) => (k === i ? { ...x, ...p } : x)) });
  const setPart = (i: number, p: Partial<ExamDraft["parts"][number]>) => set({ parts: value.parts.map((x, k) => (k === i ? { ...x, ...p } : x)) });
  const setSrc = (i: number, p: Partial<ExamDraft["sources"][number]>) => set({ sources: value.sources.map((x, k) => (k === i ? { ...x, ...p } : x)) });

  return (
    <div className="space-y-5">
      <div className="grid gap-3 md:grid-cols-2">
        <Field label={f.title}><Input value={value.title} onChange={(e) => set({ title: e.target.value })} /></Field>
        <Field label={`${f.title} (EN)`}><Input value={value.title_en ?? ""} onChange={(e) => set({ title_en: e.target.value || null })} /></Field>
        <Field label={t.bank.format}>
          <Select value={value.format} onChange={(e) => set({ format: e.target.value as "OSCE" | "MEQ" })}><option>OSCE</option><option>MEQ</option></Select>
        </Field>
        <Field label={t.bank.ward}>
          <Select value={value.ward} onChange={(e) => set({ ward: e.target.value as Ward })}>{WARDS.map((w) => <option key={w} value={w}>{t.wardShort[w]} — {t.wards[w]}</option>)}</Select>
        </Field>
        <Field label={f.stationKind}>
          <Select value={value.station_kind ?? ""} onChange={(e) => set({ station_kind: (e.target.value || null) as ExamDraft["station_kind"] })}>
            <option value="">—</option>
            {(["history", "procedure", "counselling", "mixed"] as const).map((k) => <option key={k} value={k}>{t.stationKinds[k]}</option>)}
          </Select>
        </Field>
        <Field label={f.minutes}><Input type="number" min={1} max={120} value={value.default_minutes} onChange={(e) => set({ default_minutes: Number(e.target.value) })} className="tabular" /></Field>
        <Field label={f.topicKey}><Input value={value.topic.key} onChange={(e) => set({ topic: { ...value.topic, key: e.target.value.toLowerCase() } })} /></Field>
        <Field label={f.topicName}><Input value={value.topic.name_th} onChange={(e) => set({ topic: { ...value.topic, name_th: e.target.value } })} /></Field>
        <Field label={f.synonyms}><Input value={value.topic.synonyms.join(", ")} onChange={(e) => set({ topic: { ...value.topic, synonyms: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) } })} /></Field>
        <Field label={f.passScore}>
          <div className="flex gap-2">
            <Input type="number" value={value.pass_score ?? ""} onChange={(e) => { const v = numOrNull(e.target.value); set({ pass_score: v, pass_score_origin: v == null ? null : (value.pass_score_origin ?? "admin") }); }} className="tabular" />
            {value.pass_score_origin && <Badge tone={value.pass_score_origin === "source" ? "success" : "info"} className="self-center">{t.admin.review.origin[value.pass_score_origin]}</Badge>}
          </div>
        </Field>
      </div>
      <Field label={f.stem}><Textarea className="min-h-32" value={value.stem} onChange={(e) => set({ stem: e.target.value })} /></Field>
      <Field label={`${f.stem} — ${f.translation}`}><Textarea className="min-h-20" value={value.stem_en ?? ""} onChange={(e) => set({ stem_en: e.target.value || null })} /></Field>

      {value.format === "MEQ" && (
        <section className="space-y-2">
          <h3 className="font-bold">{f.parts}</h3>
          {value.parts.map((p, i) => (
            <div key={i} className="solid space-y-2 rounded-xl p-3">
              <div className="flex items-center justify-between"><span className="font-bold">{t.meq.part} {p.part_no}</span>
                <Button size="sm" variant="ghost" onClick={() => set({ parts: value.parts.filter((_, k) => k !== i).map((x, k) => ({ ...x, part_no: k + 1 })) })} aria-label={f.remove}><Trash2 aria-hidden /></Button>
              </div>
              <Field label={f.reveal}><Textarea className="min-h-16" value={p.reveal_text ?? ""} onChange={(e) => setPart(i, { reveal_text: e.target.value || null })} /></Field>
              <Field label={t.meq.question}><Textarea className="min-h-16" value={p.question} onChange={(e) => setPart(i, { question: e.target.value })} /></Field>
              <Field label={`${t.meq.question} (EN)`}><Input value={p.question_en ?? ""} onChange={(e) => setPart(i, { question_en: e.target.value || null })} /></Field>
            </div>
          ))}
          <Button size="sm" variant="secondary" onClick={() => set({ parts: [...value.parts, { part_no: value.parts.length + 1, reveal_text: null, question: "" }] })}><Plus aria-hidden />{f.addPart}</Button>
        </section>
      )}

      <section className="space-y-2">
        <h3 className="font-bold">{f.items}</h3>
        {value.items.map((it, i) => (
          <div key={i} className="solid grid gap-2 rounded-xl p-3 md:grid-cols-12">
            <div className="md:col-span-2"><Field label="Code"><Input value={it.code} onChange={(e) => setItem(i, { code: e.target.value })} /></Field></div>
            {value.format === "MEQ" && <div className="md:col-span-1"><Field label={t.meq.part}><Input type="number" min={1} value={it.part_no ?? ""} onChange={(e) => setItem(i, { part_no: numOrNull(e.target.value) })} className="tabular" /></Field></div>}
            <div className={value.format === "MEQ" ? "md:col-span-6" : "md:col-span-7"}><Field label={t.results.criteria}><Textarea className="min-h-11" value={it.text} onChange={(e) => setItem(i, { text: e.target.value })} /></Field></div>
            <div className="md:col-span-2"><Field label={f.allowed}><Input value={it.allowed_scores.join("/")} onChange={(e) => setItem(i, { allowed_scores: nums(e.target.value) })} className="tabular" /></Field></div>
            <div className="flex items-end justify-between gap-1 md:col-span-1">
              <Badge tone={it.origin === "source" ? "success" : it.origin === "ai_draft" ? "warning" : "info"}>{t.admin.review.origin[it.origin]}</Badge>
              <Button size="icon" variant="ghost" onClick={() => set({ items: value.items.filter((_, k) => k !== i) })} aria-label={f.remove}><Trash2 aria-hidden /></Button>
            </div>
            <div className="md:col-span-6"><Field label={f.keyPoints}><Input value={it.key_points.join("; ")} onChange={(e) => setItem(i, { key_points: list(e.target.value) })} /></Field></div>
            <div className="md:col-span-6"><Field label={f.translation}><Input value={it.text_en ?? ""} onChange={(e) => setItem(i, { text_en: e.target.value || null })} /></Field></div>
            {it.source_ref && <div className="text-xs text-muted md:col-span-12">{t.bank.sources}: {it.source_ref}</div>}
          </div>
        ))}
        <Button size="sm" variant="secondary" onClick={() => set({ items: [...value.items, { code: `N${value.items.length + 1}`, part_no: value.format === "MEQ" ? 1 : null, text: "", allowed_scores: [2, 1, 0], key_points: [], origin: "admin", source_ref: null }] })}><Plus aria-hidden />{f.addItem}</Button>
      </section>

      <section className="space-y-2">
        <h3 className="font-bold">{f.rules}</h3>
        {value.order_rules.map((r, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[8rem_8rem_1fr_auto]">
            <Input aria-label="before" value={r.before_code} onChange={(e) => set({ order_rules: value.order_rules.map((x, k) => (k === i ? { ...x, before_code: e.target.value } : x)) })} />
            <Input aria-label="after" value={r.after_code} onChange={(e) => set({ order_rules: value.order_rules.map((x, k) => (k === i ? { ...x, after_code: e.target.value } : x)) })} />
            <Input aria-label={f.rules} value={r.rule_text} onChange={(e) => set({ order_rules: value.order_rules.map((x, k) => (k === i ? { ...x, rule_text: e.target.value } : x)) })} />
            <Button size="icon" variant="ghost" onClick={() => set({ order_rules: value.order_rules.filter((_, k) => k !== i) })} aria-label={f.remove}><Trash2 aria-hidden /></Button>
          </div>
        ))}
        <Button size="sm" variant="secondary" onClick={() => set({ order_rules: [...value.order_rules, { before_code: value.items[0]?.code ?? "", after_code: value.items[1]?.code ?? "", rule_text: "" }] })}><Plus aria-hidden />{f.rules}</Button>
      </section>

      <section className="space-y-2">
        <h3 className="font-bold">{t.bank.sources}</h3>
        {value.sources.map((s, i) => (
          <div key={i} className="solid grid gap-2 rounded-xl p-3 sm:grid-cols-4">
            <div className="sm:col-span-4 text-sm font-bold">{s.file_name}{s.page_from ? ` · ${t.frequent.page} ${s.page_from}${s.page_to && s.page_to !== s.page_from ? `–${s.page_to}` : ""}` : ""}</div>
            <Field label={t.admin.import.sourceType}>
              <Select disabled={lockSources} value={s.source_type} onChange={(e) => setSrc(i, { source_type: e.target.value as SourceType })}>{SOURCE_TYPES.map((x) => <option key={x} value={x}>{t.sourceTypes[x]}</option>)}</Select>
            </Field>
            <Field label={t.admin.sittings.year}><Input disabled={lockSources} type="number" value={s.year_be ?? ""} onChange={(e) => setSrc(i, { year_be: numOrNull(e.target.value) })} className="tabular" /></Field>
            <Field label={t.admin.sittings.round}><Input disabled={lockSources} type="number" min={1} max={4} value={s.round_no ?? ""} onChange={(e) => setSrc(i, { round_no: numOrNull(e.target.value) })} className="tabular" /></Field>
            <div className="sm:col-span-4 text-sm text-muted">{s.quote ? `“${s.quote}”` : ""} {s.evidence_note ?? ""}</div>
          </div>
        ))}
      </section>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="block">{label}</Label>
      {children}
    </div>
  );
}
