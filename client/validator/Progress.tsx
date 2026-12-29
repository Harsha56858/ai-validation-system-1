import { Check, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import type { Stage, Validation } from "../../shared/report.ts";

const STEPS: { stage: Stage; label: string }[] = [
  { stage: "reading", label: "Reading your idea and files" },
  { stage: "researching", label: "Researching the live web" },
  { stage: "writing", label: "Writing your report" },
];

export function Progress({ validation, onCancel }: { validation: Validation; onCancel: () => void }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const seconds = Math.max(0, Math.floor((now - Date.parse(validation.created_at)) / 1000));
  const at = Math.max(0, STEPS.findIndex((s) => s.stage === validation.stage));

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Checking your idea</h2>
          <p className="mt-1 text-slate-600">This takes several minutes. You can leave this page and come back to My reports.</p>
        </div>
        <span className="tabular-nums text-slate-600">
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
        </span>
      </div>
      <ol className="mt-6 space-y-4" aria-live="polite">
        {STEPS.map((s, i) => (
          <li key={s.stage} className={`flex items-center gap-3 ${i > at ? "text-slate-500" : "font-medium"}`}>
            {i < at ? (
              <Check className="size-5 text-emerald-700" aria-label="Done" />
            ) : i === at ? (
              <LoaderCircle className="size-5 animate-spin text-blue-600 motion-reduce:animate-none" aria-label="In progress" />
            ) : (
              <span className="m-1 size-3 rounded-full border-2 border-slate-300" />
            )}
            {s.label}
          </li>
        ))}
      </ol>
      {validation.activity.length > 0 && (
        <ul className="mt-6 space-y-1.5 border-t border-slate-200 pt-4 text-sm text-slate-600">
          {validation.activity.slice(-6).map((line, i) => (
            <li key={`${validation.activity.length}-${i}`} className="truncate">
              {line}
            </li>
          ))}
        </ul>
      )}
      <button type="button" onClick={onCancel} className="mt-6 rounded-lg border border-slate-300 px-4 py-2 font-medium hover:bg-slate-50">
        Cancel
      </button>
    </section>
  );
}
