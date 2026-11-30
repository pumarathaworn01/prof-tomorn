"use client";

import { AlertTriangle, CheckCircle2, ClipboardPaste, FileText, Loader2, RefreshCw, ScanText, Upload, XCircle } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, errText } from "@/lib/client";
import { assessThaiText } from "@/lib/import/text-quality";
import { SOURCE_TYPES, type SourceType } from "@/lib/schemas";
import { usePrefs } from "../providers";
import { Alert, Badge, Button, Card, Input, Label, Progress, Select, Textarea, cn } from "../ui";

type ChunkView = { id: string; page_from: number; page_to: number; status: string; error?: string | null };
type Item = {
  key: string;
  name: string;
  file: File | null;
  pasted: string | null;
  sourceType: SourceType;
  link: string;
  stage: "queued" | "extracting" | "analyzing" | "done" | "failed";
  pageCount: number;
  pagesDone: number;
  ocrPages: number;
  badPages: number;
  chunks: ChunkView[];
  fileId?: string;
  duplicate?: boolean;
  error?: string;
  simulated?: boolean;
};
type Overview = { files: { id: string; file_name: string; page_count: number; status: string; declared_source_type: string; pages_done: number; pages_bad: number; chunks_total: number; chunks_done: number; chunks_failed: number }[] };

const PAGE_BATCH = 5;

export function ImportView({ aiEnabled }: { aiEnabled: boolean }) {
  const { t } = usePrefs();
  const [items, setItems] = useState<Item[]>([]);
  const [defaultType, setDefaultType] = useState<SourceType>("unknown");
  const [pasteName, setPasteName] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [running, setRunning] = useState(false);
  const [ocrNote, setOcrNote] = useState(false);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const jobId = useRef<string | null>(null);

  const patch = (key: string, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const refresh = useCallback(() => apiFetch<Overview>("/api/admin/import").then(setOverview).catch(() => {}), []);
  useEffect(() => void refresh(), [refresh]);

  function addFiles(list: FileList | null) {
    if (!list) return;
    const add = [...list].filter((f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
    setItems((xs) => [...xs, ...add.map((f) => ({ key: `${f.name}-${f.size}-${f.lastModified}`, name: f.name, file: f, pasted: null, sourceType: defaultType, link: "", stage: "queued" as const, pageCount: 0, pagesDone: 0, ocrPages: 0, badPages: 0, chunks: [] }))]);
  }
  function addPaste() {
    if (!pasteText.trim()) return;
    const name = pasteName.trim() || `pasted-${new Date().toISOString().slice(0, 16)}`;
    setItems((xs) => [...xs, { key: `paste-${Date.now()}`, name, file: null, pasted: pasteText, sourceType: defaultType, link: "", stage: "queued", pageCount: 0, pagesDone: 0, ocrPages: 0, badPages: 0, chunks: [] }]);
    setPasteText("");
    setPasteName("");
  }

  async function ensureJob() {
    jobId.current ??= (await apiFetch<{ jobId: string }>("/api/admin/import/jobs", { method: "POST", json: { label: new Date().toLocaleString() } })).jobId;
    return jobId.current;
  }

  /** ประมวลผลหนึ่งไฟล์: ลงทะเบียนด้วย hash → ดึงเฉพาะหน้าที่ยังไม่มี → แบ่งงานย่อย → วิเคราะห์งานย่อยที่ยังไม่เสร็จ */
  async function processItem(it: Item) {
    patch(it.key, { stage: "extracting", error: undefined });
    try {
      const { sha256Hex, loadPdf, processPage } = await import("@/lib/import/pdf-client");
      const job = await ensureJob();
      let pages: { page_no: number; text: string; method: string; quality: string; quality_score: number }[] = [];
      let sha: string;
      let pageCount: number;
      let doc: Awaited<ReturnType<typeof loadPdf>> | null = null;
      if (it.pasted != null) {
        sha = await sha256Hex(it.pasted);
        // ข้อความที่วาง: แบ่งเป็น "หน้า" ละ ~3000 ตัวอักษร (ตัดที่บรรทัดว่าง) เพื่อให้แบ่งงานย่อยได้
        const blocks = it.pasted.split(/\f|\n{3,}/).reduce<string[]>((acc, b) => {
          const last = acc[acc.length - 1];
          if (last && last.length + b.length < 3000) acc[acc.length - 1] = `${last}\n\n${b}`;
          else acc.push(b);
          return acc;
        }, []);
        pages = blocks.map((text, i) => {
          const q = assessThaiText(text);
          return { page_no: i + 1, text, method: "paste", quality: q.quality === "ok" ? "ok" : q.quality, quality_score: q.score };
        });
        pageCount = pages.length;
      } else {
        const bytes = await it.file!.arrayBuffer();
        sha = await sha256Hex(bytes); // คำนวณก่อน pdf.js รับ buffer ไป
        doc = await loadPdf(bytes);
        pageCount = doc.numPages;
      }
      patch(it.key, { pageCount });
      const reg = await apiFetch<{ fileId: string; duplicate: boolean; donePages: { page_no: number; quality: string }[] }>(`/api/admin/import/jobs/${job}/files`, {
        method: "POST",
        json: { file_name: it.name, sha256: sha, page_count: pageCount, source_url: it.link.trim() || null, declared_source_type: it.sourceType },
      });
      const done = new Set(reg.donePages.map((p) => p.page_no));
      patch(it.key, { fileId: reg.fileId, duplicate: reg.duplicate, pagesDone: done.size, badPages: reg.donePages.filter((p) => p.quality !== "ok" && p.quality !== "fixed").length });

      // ส่งหน้าทีละชุด เพื่อแสดงความคืบหน้าและทำต่อได้ถ้าหลุดกลางทาง
      let buf: typeof pages = [];
      let ocr = 0;
      let bad = reg.donePages.filter((p) => p.quality !== "ok" && p.quality !== "fixed").length;
      let count = done.size;
      const flush = async () => {
        if (!buf.length) return;
        await apiFetch(`/api/admin/import/files/${reg.fileId}/pages`, { method: "PUT", json: { pages: buf } });
        count += buf.length;
        patch(it.key, { pagesDone: count, ocrPages: ocr, badPages: bad });
        buf = [];
      };
      for (let n = 1; n <= pageCount; n++) {
        if (done.has(n)) continue;
        const r = doc
          ? await processPage(doc, n, () => { ocr++; setOcrNote(true); })
          : pages[n - 1];
        if (r.quality !== "ok") bad++;
        buf.push(r);
        if (buf.length >= PAGE_BATCH) await flush();
      }
      await flush();
      setOcrNote(false);

      patch(it.key, { stage: "analyzing" });
      const { chunks } = await apiFetch<{ chunks: ChunkView[] }>(`/api/admin/import/files/${reg.fileId}/chunks`, { method: "POST" });
      patch(it.key, { chunks });
      let failed = 0;
      for (const c of chunks) {
        if (c.status === "done") continue;
        setItems((xs) => xs.map((x) => (x.key === it.key ? { ...x, chunks: x.chunks.map((y) => (y.id === c.id ? { ...y, status: "running" } : y)) } : x)));
        try {
          const r = await apiFetch<{ simulated: boolean }>(`/api/admin/import/chunks/${c.id}/analyze`, { method: "POST" });
          patch(it.key, { simulated: r.simulated });
          setItems((xs) => xs.map((x) => (x.key === it.key ? { ...x, chunks: x.chunks.map((y) => (y.id === c.id ? { ...y, status: "done" } : y)) } : x)));
        } catch (e) {
          failed++;
          setItems((xs) => xs.map((x) => (x.key === it.key ? { ...x, chunks: x.chunks.map((y) => (y.id === c.id ? { ...y, status: "failed", error: errText(t, e) } : y)) } : x)));
        }
      }
      patch(it.key, { stage: failed ? "failed" : "done", error: failed ? `${failed} ${t.admin.import.chunks} ${t.admin.import.failed}` : undefined });
    } catch (e) {
      patch(it.key, { stage: "failed", error: errText(t, e) });
    }
  }

  async function runAll() {
    setRunning(true);
    setError(null);
    for (const it of items) if (it.stage === "queued" || it.stage === "failed") await processItem(it);
    setRunning(false);
    void refresh();
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">{t.admin.import.title}</h1>
        <p className="text-muted">{t.admin.import.intro}</p>
      </div>
      {!aiEnabled && <Alert tone="warning"><AlertTriangle aria-hidden />{t.admin.import.simulatedAi}</Alert>}
      <Alert tone="info">{t.admin.import.noYearGuess}</Alert>
      {error && <Alert tone="danger">{error}</Alert>}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-3">
          <h2 className="flex items-center gap-2 font-bold"><Upload className="size-5 text-primary" aria-hidden />{t.admin.import.pickFiles}</h2>
          <div className="space-y-1.5">
            <Label htmlFor="src-type">{t.admin.import.sourceType}</Label>
            <Select id="src-type" value={defaultType} onChange={(e) => setDefaultType(e.target.value as SourceType)}>
              {SOURCE_TYPES.map((s) => <option key={s} value={s}>{t.sourceTypes[s]}</option>)}
            </Select>
          </div>
          <Input type="file" accept="application/pdf,.pdf" multiple onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} className="h-auto py-2" aria-label={t.admin.import.pickFiles} />
        </Card>
        <Card className="space-y-3">
          <h2 className="flex items-center gap-2 font-bold"><ClipboardPaste className="size-5 text-primary" aria-hidden />{t.admin.import.paste}</h2>
          <Input placeholder={t.admin.import.pasteName} value={pasteName} onChange={(e) => setPasteName(e.target.value)} aria-label={t.admin.import.pasteName} />
          <Textarea placeholder={t.admin.import.pastePh} value={pasteText} onChange={(e) => setPasteText(e.target.value)} className="min-h-32" aria-label={t.admin.import.paste} />
          <Button variant="secondary" onClick={addPaste} disabled={!pasteText.trim()}>{t.admin.import.paste}</Button>
        </Card>
      </div>

      {items.length > 0 && (
        <Card className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold">{items.length} {t.admin.import.files}</h2>
            <Button onClick={runAll} disabled={running}>{running ? <Loader2 className="animate-spin" aria-hidden /> : <ScanText aria-hidden />}{t.admin.import.startImport}</Button>
          </div>
          {ocrNote && <Alert tone="info"><Loader2 className="animate-spin" aria-hidden />{t.admin.import.ocrLoading}</Alert>}
          <ul className="space-y-3">
            {items.map((it) => (
              <li key={it.key} className="solid rounded-xl p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2 font-bold"><FileText className="size-4 shrink-0 text-primary" aria-hidden /><span className="truncate">{it.name}</span></span>
                  <StageBadge stage={it.stage} />
                </div>
                {it.stage === "queued" && (
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <Select aria-label={t.admin.import.sourceType} value={it.sourceType} onChange={(e) => patch(it.key, { sourceType: e.target.value as SourceType })}>
                      {SOURCE_TYPES.map((s) => <option key={s} value={s}>{t.sourceTypes[s]}</option>)}
                    </Select>
                    <Input placeholder={t.admin.import.driveLink} aria-label={t.admin.import.driveLink} value={it.link} onChange={(e) => patch(it.key, { link: e.target.value })} />
                  </div>
                )}
                {it.pageCount > 0 && (
                  <div className="mt-2 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="tabular">{it.pagesDone}/{it.pageCount} {t.admin.import.pages}</span>
                      {it.ocrPages > 0 && <Badge tone="info">{t.admin.import.ocr}: {it.ocrPages}</Badge>}
                      {it.badPages > 0 && <Badge tone="warning">{t.admin.import.problemPages}: {it.badPages}</Badge>}
                      {it.duplicate && <Badge tone="info">{t.admin.import.duplicate}</Badge>}
                      {it.simulated && <Badge tone="warning">{t.common.simulated}</Badge>}
                    </div>
                    <Progress value={(it.pagesDone / Math.max(1, it.pageCount)) * 100} label={t.admin.import.pages} />
                  </div>
                )}
                {it.chunks.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {it.chunks.map((c) => (
                      <Badge key={c.id} tone={c.status === "done" ? "success" : c.status === "failed" ? "danger" : c.status === "running" ? "info" : "neutral"} title={c.error ?? undefined}>
                        {c.status === "running" && <Loader2 className="animate-spin" aria-hidden />}p.{c.page_from}–{c.page_to}: {c.status === "pending" ? t.admin.import.queued : (t.admin.import[c.status as "done"] ?? c.status)}
                      </Badge>
                    ))}
                  </div>
                )}
                {it.error && <div className="mt-2 text-sm text-danger">{it.error}</div>}
                <div className="mt-2 flex flex-wrap gap-2">
                  {it.stage === "failed" && <Button size="sm" variant="secondary" onClick={() => processItem(it)}><RefreshCw aria-hidden />{t.common.retry}</Button>}
                  {it.fileId && it.badPages > 0 && it.stage !== "extracting" && <ProblemPages fileId={it.fileId} onFixed={() => processItem({ ...it })} />}
                  {it.stage === "done" && <Button asChild size="sm" variant="soft"><Link href="/admin/review">{t.nav.review}</Link></Button>}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {overview && overview.files.length > 0 && (
        <Card glass={false} className="overflow-x-auto p-0">
          <h2 className="px-4 pt-4 font-bold">{t.admin.import.recent}</h2>
          <table className="mt-2 w-full min-w-[640px] text-left text-sm">
            <tbody>
              {overview.files.map((f) => (
                <tr key={f.id} className="border-t border-border">
                  <td className="px-4 py-2 font-bold">{f.file_name}</td>
                  <td className="px-3 py-2">{t.sourceTypes[f.declared_source_type as SourceType]}</td>
                  <td className="tabular px-3 py-2">{f.pages_done}/{f.page_count} {t.admin.import.pages}</td>
                  <td className="px-3 py-2">{f.pages_bad > 0 && <Badge tone="warning">{t.admin.import.problemPages}: {f.pages_bad}</Badge>}</td>
                  <td className="tabular px-3 py-2">{f.chunks_done}/{f.chunks_total} {t.admin.import.chunks}{f.chunks_failed > 0 && <Badge tone="danger" className="ml-1">{f.chunks_failed} {t.admin.import.failed}</Badge>}</td>
                  <td className="px-3 py-2">{f.pages_bad > 0 && <ProblemPages fileId={f.id} onFixed={refresh} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

function StageBadge({ stage }: { stage: Item["stage"] }) {
  const { t } = usePrefs();
  const map = {
    queued: { tone: "neutral" as const, text: t.admin.import.queued, icon: null },
    extracting: { tone: "info" as const, text: t.admin.import.extract, icon: <Loader2 className="animate-spin" aria-hidden /> },
    analyzing: { tone: "info" as const, text: t.admin.import.analyze, icon: <Loader2 className="animate-spin" aria-hidden /> },
    done: { tone: "success" as const, text: t.admin.import.done, icon: <CheckCircle2 aria-hidden /> },
    failed: { tone: "danger" as const, text: t.admin.import.failed, icon: <XCircle aria-hidden /> },
  }[stage];
  return <Badge tone={map.tone}>{map.icon}{map.text}</Badge>;
}

/** หน้าที่อ่านไม่สำเร็จ: ให้ผู้ดูแลแก้ข้อความเอง แล้ววิเคราะห์ใหม่ (upsert หน้าเดิม ไม่สร้างซ้ำ) */
function ProblemPages({ fileId, onFixed }: { fileId: string; onFixed: () => void }) {
  const { t } = usePrefs();
  const [open, setOpen] = useState(false);
  const [pages, setPages] = useState<{ page_no: number; text: string; quality: string }[] | null>(null);
  const [edits, setEdits] = useState<Record<number, string>>({});
  async function load() {
    setOpen((o) => !o);
    if (!pages) setPages((await apiFetch<{ pages: { page_no: number; text: string; quality: string }[] }>(`/api/admin/import/files/${fileId}/pages`)).pages);
  }
  async function save(no: number) {
    await apiFetch(`/api/admin/import/files/${fileId}/pages`, { method: "PUT", json: { pages: [{ page_no: no, text: edits[no] ?? "", method: "manual", quality: "fixed", quality_score: 1 }] } });
    // ให้วิเคราะห์ chunk ที่มีหน้านี้ใหม่
    const { chunks } = await apiFetch<{ chunks: ChunkView[] }>(`/api/admin/import/files/${fileId}/chunks`, { method: "POST" });
    const c = chunks.find((x) => x.page_from <= no && no <= x.page_to);
    if (c) await apiFetch(`/api/admin/import/chunks/${c.id}/analyze`, { method: "POST" }).catch(() => {});
    setPages((ps) => ps?.filter((p) => p.page_no !== no) ?? null);
    onFixed();
  }
  return (
    <div className="w-full">
      <Button size="sm" variant="secondary" onClick={load}><AlertTriangle aria-hidden />{t.admin.import.problemPages}</Button>
      {open && pages && (
        <div className="mt-2 space-y-3">
          {pages.map((p) => (
            <div key={p.page_no} className="space-y-1.5 rounded-xl border border-warning/40 bg-warning-soft/40 p-3">
              <div className="flex items-center gap-2 text-sm font-bold">
                {t.frequent.page} {p.page_no}
                <Badge tone="warning">{p.quality === "garbled" ? t.admin.import.garbled : p.quality === "empty" ? t.admin.import.empty : t.admin.import.ocrFailed}</Badge>
              </div>
              <Textarea className={cn("min-h-28 text-sm")} defaultValue={p.text} onChange={(e) => setEdits((x) => ({ ...x, [p.page_no]: e.target.value }))} aria-label={t.admin.import.fixPage} />
              <Button size="sm" onClick={() => save(p.page_no)}>{t.admin.import.saveFix}</Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
