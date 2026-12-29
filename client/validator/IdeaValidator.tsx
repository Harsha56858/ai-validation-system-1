import { FolderOpen, Globe, Lightbulb, ShieldCheck, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Validation, ValidationSummary } from "../../shared/report.ts";
import { createApi, errorText, type ApiConfig, type Status } from "./api.ts";
import { IdeaForm, type Draft } from "./IdeaForm.tsx";
import { Progress } from "./Progress.tsx";
import { Dashboard } from "./dashboard/Dashboard.tsx";
import { VERDICTS } from "./verdicts.ts";

export interface IdeaValidatorProps extends ApiConfig {
  /** Pre-fills the form, e.g. from a "Validate with AI" button on an idea card. */
  initialIdea?: string;
}

const EMPTY: Draft = { idea: "", market: "", files: [] };
const POLL_MS = 1500;

/** The whole AI validation section. Drop it into any page of the main app. */
export function IdeaValidator({ initialIdea = "", ...config }: IdeaValidatorProps) {
  const latest = useRef(config);
  latest.current = config;
  // One client for the component's lifetime that always reads the newest props.
  const [api] = useState(() => createApi({ baseUrl: config.baseUrl, getHeaders: () => latest.current.getHeaders?.() ?? {} }));

  const [tab, setTab] = useState<"new" | "reports">("new");
  const [draft, setDraft] = useState<Draft>({ ...EMPTY, idea: initialIdea });
  const [open, setOpen] = useState<Validation | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [reports, setReports] = useState<ValidationSummary[] | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const list = await api.list();
    setReports(list);
    return list;
  }, [api]);

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const [s, list] = await Promise.all([api.status(), refresh()]);
        if (!live) return;
        setStatus(s);
        setError(null);
        // Pick a running report back up after a page reload.
        const running = list.find((r) => r.status === "running");
        if (running) {
          const v = await api.get(running.id);
          if (live) setOpen((o) => o ?? v);
        }
      } catch (e) {
        if (!live) return;
        setError(errorText(e));
        timer = setTimeout(load, 4000);
      }
    };
    void load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, refresh]);

  const runningId = open?.status === "running" ? open.id : null;
  useEffect(() => {
    if (!runningId) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const v = await api.get(runningId);
        if (!live) return;
        setError(null);
        setOpen(v);
        if (v.status !== "running") {
          if (v.status === "done") setDraft(EMPTY);
          void refresh().catch(() => {});
          return;
        }
      } catch (e) {
        if (!live) return;
        setError(errorText(e));
      }
      timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, refresh, runningId]);

  async function attempt(action: () => Promise<void>) {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function start() {
    setStarting(true);
    await attempt(async () => {
      setOpen(await api.start(draft.idea, draft.market, draft.files));
      window.scrollTo({ top: 0 });
    });
    setStarting(false);
  }

  function show(next: "new" | "reports") {
    setTab(next);
    setError(null);
    setOpen((o) => (next === "new" && o?.status === "running" ? o : null));
    if (next === "reports") void attempt(async () => void (await refresh()));
  }

  const openReport = (id: string) =>
    attempt(async () => {
      setOpen(await api.get(id));
      setTab("new");
      window.scrollTo({ top: 0 });
    });

  const removeReport = (r: ValidationSummary) => {
    if (!window.confirm(`Delete "${r.title ?? r.idea}"? This can't be undone.`)) return;
    void attempt(async () => {
      await api.remove(r.id);
      if (open?.id === r.id) setOpen(null);
      await refresh();
    });
  };

  const tabs = [
    { key: "new" as const, label: "Validate an idea", icon: Lightbulb },
    { key: "reports" as const, label: "My reports", icon: FolderOpen },
  ];

  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 p-5 text-white sm:p-9 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid size-12 place-items-center rounded-lg bg-white/20">
              <ShieldCheck className="size-6 text-amber-300" aria-hidden />
            </span>
            <span className="rounded-full bg-white/20 px-4 py-1.5 font-semibold tracking-wide">AI IDEA VALIDATION</span>
          </div>
          <span className="flex items-center gap-2 font-medium">
            <Globe className="size-5" aria-hidden /> Live web research
          </span>
        </div>
        <h1 className="mt-6 text-2xl font-semibold sm:text-3xl">Will your idea work? Find out before you build.</h1>
        <p className="mt-2 text-lg text-blue-50">Get a clear verdict, the good and the bad, and what to do next, backed by sources you can open.</p>
        <div className="mt-6 flex flex-wrap gap-3 border-t border-white/20 pt-4">
          {tabs.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              aria-pressed={tab === key}
              onClick={() => show(key)}
              className={`flex items-center gap-2 rounded-lg px-5 py-2.5 font-semibold focus-visible:outline-white ${tab === key ? "bg-white text-blue-700" : "bg-white/15 hover:bg-white/25"}`}
            >
              <Icon className="size-5" aria-hidden /> {label}
            </button>
          ))}
        </div>
      </section>

      {status?.sample && !open?.report && (
        <Notice>Sample mode: the report will be made-up data to show the layout. It won't assess your idea.</Notice>
      )}
      {status && !status.ready && <Notice>AI validation isn't connected yet. The site owner needs to add an API key.</Notice>}
      {error && (tab === "reports" || open) && <ErrorBox>{error}</ErrorBox>}

      {tab === "reports" ? (
        <Reports reports={reports} onOpen={openReport} onRemove={removeReport} onNew={() => show("new")} />
      ) : open?.status === "running" ? (
        <Progress
          validation={open}
          onCancel={() => void attempt(() => api.cancel(open.id))}
        />
      ) : open?.report ? (
        <Dashboard key={open.id} validation={open} report={open.report} onNew={() => setOpen(null)} />
      ) : (
        <>
          {open?.status === "failed" && <ErrorBox>{open.error}</ErrorBox>}
          <IdeaForm draft={draft} onChange={setDraft} onSubmit={start} busy={starting} disabled={status?.ready === false} noImages={status?.no_images ?? false} error={open ? null : error} />
        </>
      )}
    </div>
  );
}

function Reports({ reports, onOpen, onRemove, onNew }: { reports: ValidationSummary[] | null; onOpen: (id: string) => void; onRemove: (r: ValidationSummary) => void; onNew: () => void }) {
  if (!reports) return <p className="p-6 text-slate-600">Loading your reports…</p>;
  if (reports.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8">
        <h2 className="text-xl font-semibold">No reports yet</h2>
        <p className="mt-1 text-slate-600">Your validated ideas will be saved here.</p>
        <button type="button" onClick={onNew} className="mt-4 rounded-lg bg-blue-600 px-5 py-2.5 font-semibold text-white hover:bg-blue-700">
          Validate an idea
        </button>
      </div>
    );
  }
  return (
    <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
      {reports.map((r) => (
        <li key={r.id} className="flex items-center gap-2 p-2 sm:p-3">
          <button type="button" onClick={() => onOpen(r.id)} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2 rounded-lg p-3 text-left hover:bg-slate-50">
            <span className="min-w-0 flex-1 basis-60">
              <span className="block truncate font-semibold">{r.title ?? r.idea}</span>
              <span className="text-sm text-slate-600">{new Date(r.created_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</span>
            </span>
            {r.verdict ? (
              <>
                <span className={`rounded-full border px-3 py-1 text-sm font-semibold ${VERDICTS[r.verdict].badge}`}>{VERDICTS[r.verdict].label}</span>
                <span className="font-semibold tabular-nums">{r.overall_score}/100</span>
              </>
            ) : (
              <span className="text-sm text-slate-600">{{ running: "In progress", failed: "Didn't finish", cancelled: "Cancelled", done: "" }[r.status]}</span>
            )}
          </button>
          <button type="button" onClick={() => onRemove(r)} aria-label={`Delete ${r.title ?? r.idea}`} className="rounded-lg p-3 text-slate-600 hover:bg-rose-50 hover:text-rose-700">
            <Trash2 className="size-5" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

const Notice = ({ children }: { children: React.ReactNode }) => (
  <p className="rounded-xl border border-amber-300 bg-amber-50 px-5 py-3 text-amber-900 print:hidden">{children}</p>
);
const ErrorBox = ({ children }: { children: React.ReactNode }) => (
  <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-3 text-rose-800 print:hidden">{children}</p>
);
