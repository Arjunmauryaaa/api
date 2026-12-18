"use client";
/** Step 1: drag & drop / paste / link. Parsing happens on the server; formats are detected from content. */
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { FileJson, FileUp, Link2, Loader2, Sparkles, UploadCloud, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { FORMAT_HELP, uploadImport, type ImportData } from "@/lib/imports";
import { FormError, Tabs } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";

type Mode = "upload" | "paste" | "link";
const ACCEPT = ".json,.yaml,.yml,.har,.csv,.txt,.tsv";
export const SAMPLE_SPEC_URL = "http://127.0.0.1:8099/openapi.json";

export function BringStep({ onParsed, busy, setBusy }: { onParsed: (d: ImportData) => void; busy: boolean; setBusy: (b: boolean) => void }) {
  const reduce = useReducedMotion();
  const [mode, setMode] = useState<Mode>("upload");
  const [drag, setDrag] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [env, setEnv] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<unknown>(null);
  const input = useRef<HTMLInputElement>(null);
  const envInput = useRef<HTMLInputElement>(null);
  const dropId = useId();

  async function run(fn: () => Promise<{ data: ImportData }>) {
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      onParsed(r.data);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  const parseFile = (f: File, e?: File | null) => run(() => uploadImport(f, e));
  const pick = (f: File | undefined | null) => {
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) {
      setError(new Error("That file is larger than 5 MB. Export a smaller part, such as one folder."));
      return;
    }
    setFile(f);
    parseFile(f, env);
  };

  return (
    <div className="flex flex-col gap-5">
      <Tabs<Mode>
        value={mode}
        onChange={(m) => {
          setMode(m);
          setError(null);
        }}
        tabs={[
          { id: "upload", label: "Upload a file" },
          { id: "paste", label: "Paste" },
          { id: "link", label: "From a link" },
        ]}
      />

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={mode}
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
          transition={{ duration: 0.18 }}
        >
          {mode === "upload" && (
            <div className="flex flex-col gap-3">
              <label
                htmlFor={dropId}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDrag(true);
                }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDrag(false);
                  pick(e.dataTransfer.files?.[0]);
                }}
                className={cn(
                  "group relative flex min-h-[220px] cursor-pointer flex-col items-center justify-center overflow-hidden rounded-[14px] border-2 border-dashed px-6 py-10 text-center transition-[border-color,background-color,transform] duration-200",
                  drag ? "scale-[1.01] border-accent bg-accent-soft/70" : "border-line-strong bg-bg/50 hover:border-accent/60 hover:bg-accent-soft/30",
                  busy && "pointer-events-none",
                )}
              >
                <input
                  ref={input}
                  id={dropId}
                  type="file"
                  accept={ACCEPT}
                  className="sr-only"
                  disabled={busy}
                  onChange={(e) => {
                    pick(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                {!reduce && (
                  <span aria-hidden className="pointer-events-none absolute inset-0 opacity-60">
                    <span className="absolute -left-10 top-6 size-40 rounded-full bg-accent/10 blur-2xl transition-transform duration-700 group-hover:translate-x-6" />
                    <span className="absolute -right-10 bottom-0 size-40 rounded-full bg-teal/10 blur-2xl transition-transform duration-700 group-hover:-translate-x-6" />
                  </span>
                )}
                <AnimatePresence mode="wait" initial={false}>
                  {busy ? (
                    <motion.div key="busy" className="relative flex flex-col items-center" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
                      <span className="relative grid size-14 place-items-center rounded-[14px] border border-line bg-surface shadow-[var(--shadow-card)]">
                        <Loader2 className="size-6 animate-spin text-accent" aria-hidden />
                      </span>
                      <p className="mt-3 text-[14px] font-semibold text-ink" role="status">
                        Reading {file?.name ?? "your file"}…
                      </p>
                      <p className="mt-1 text-[12.5px] text-muted">Finding the APIs, how they log in, and example answers.</p>
                    </motion.div>
                  ) : (
                    <motion.div key="idle" className="relative flex flex-col items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                      <motion.span
                        className="grid size-14 place-items-center rounded-[14px] border border-line bg-surface shadow-[var(--shadow-card)]"
                        animate={drag && !reduce ? { y: -6, rotate: -4 } : { y: 0, rotate: 0 }}
                        transition={{ type: "spring", stiffness: 400, damping: 20 }}
                      >
                        <UploadCloud className={cn("size-6 transition-colors", drag ? "text-accent" : "text-muted group-hover:text-accent")} aria-hidden />
                      </motion.span>
                      <p className="mt-3 text-[15px] font-semibold text-ink">{drag ? "Drop it here" : "Drag a file here, or click to choose"}</p>
                      <p className="mt-1 text-[12.5px] text-muted">Postman, Insomnia, Swagger / OpenAPI, HAR, CSV or text · up to 5 MB</p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </label>
              <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
                <input ref={envInput} type="file" accept=".json" className="sr-only" aria-label="Postman environment file" onChange={(e) => setEnv(e.target.files?.[0] ?? null)} />
                {env ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-1 text-accent">
                    <FileJson className="size-3.5" aria-hidden /> Environment: {env.name}
                    <button type="button" onClick={() => setEnv(null)} aria-label="Remove environment file" className="rounded-full hover:text-ink">
                      <X className="size-3.5" />
                    </button>
                  </span>
                ) : (
                  <button type="button" onClick={() => envInput.current?.click()} className="font-medium text-accent hover:underline">
                    + Add a Postman environment file (optional: it holds values like the website address)
                  </button>
                )}
                {file && env && !busy && (
                  <Button size="sm" variant="secondary" onClick={() => parseFile(file, env)}>
                    Read again with this file
                  </Button>
                )}
              </div>
            </div>
          )}

          {mode === "paste" && (
            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!text.trim()) return setError(new Error("Paste some cURL commands, links or text first."));
                run(() => api<ImportData>("/imports/parse", { body: { text } }));
              }}
            >
              <Field label="Paste cURL commands, a list of links, or text from a document" hint="We pick out every web address. Lines like “POST https://…” keep their method.">
                {(p) => (
                  <Textarea
                    {...p}
                    rows={9}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder={"curl https://api.example.com/v1/orders -H \"Accept: application/json\"\n\nOrders list – https://api.example.com/v1/orders\nPOST https://api.example.com/v1/orders"}
                    className="font-mono text-[12.5px]"
                  />
                )}
              </Field>
              <div className="flex justify-end">
                <Button type="submit" loading={busy}>
                  <Sparkles className="size-4" /> Find APIs
                </Button>
              </div>
            </form>
          )}

          {mode === "link" && (
            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!/^https?:\/\//i.test(url.trim())) return setError(new Error("Enter a link that starts with http:// or https://"));
                run(() => api<ImportData>("/imports/parse", { body: { url: url.trim() } }));
              }}
            >
              <Field label="Link to the API description" hint="Usually ends in openapi.json, swagger.json or .yaml. Your developer can give you this.">
                {(p) => (
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <div className="relative flex-1">
                      <Link2 className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
                      <Input {...p} type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://api.example.com/openapi.json" className="pl-9" />
                    </div>
                    <Button type="submit" loading={busy}>
                      Read link
                    </Button>
                  </div>
                )}
              </Field>
            </form>
          )}
        </motion.div>
      </AnimatePresence>

      {error != null && <FormError error={error} />}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-dashed border-accent/40 bg-accent-soft/40 px-4 py-3">
        <p className="text-[13px] text-ink">
          <span className="font-semibold">Just exploring?</span> <span className="text-muted">Load a sample shop API to see how it works.</span>
        </p>
        <Button
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => {
            setMode("link");
            setUrl(SAMPLE_SPEC_URL);
            run(() => api<ImportData>("/imports/parse", { body: { url: SAMPLE_SPEC_URL } }));
          }}
        >
          <Sparkles className="size-3.5" /> Try a sample
        </Button>
      </div>

      <section aria-labelledby="where-title">
        <h3 id="where-title" className="mb-2.5 text-[13px] font-semibold text-ink">
          Where do I get these?
        </h3>
        <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          {FORMAT_HELP.map((f, i) => (
            <motion.li
              key={f.id}
              initial={reduce ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: reduce ? 0 : 0.04 * i, ease: [0.16, 1, 0.3, 1] }}
              className="surface-lift rounded-[10px] border border-line bg-surface px-3.5 py-3"
            >
              <p className="flex items-center justify-between gap-2 text-[13px] font-semibold text-ink">
                <span className="flex items-center gap-1.5">
                  <FileUp className="size-3.5 text-accent" aria-hidden /> {f.title}
                </span>
                <span className="font-mono text-[11px] font-medium text-muted">{f.ext}</span>
              </p>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{f.how}</p>
            </motion.li>
          ))}
        </ul>
      </section>
    </div>
  );
}
