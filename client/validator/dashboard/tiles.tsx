import type { ReactNode } from "react";
import type { Source } from "../../../shared/report.ts";

/** A white dashboard tile with a title, like a Power BI visual. */
export function Tile({ title, note, className = "", children }: { title: string; note?: string; className?: string; children: ReactNode }) {
  return (
    <section className={`rounded-md border border-slate-300 bg-white p-4 sm:p-5 print:break-inside-avoid ${className}`}>
      <h3 className="font-semibold">{title}</h3>
      {note && <p className="mt-0.5 text-sm text-slate-600">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function NumberCard({ label, value, unit, detail }: { label: string; value: ReactNode; unit?: string; detail?: ReactNode }) {
  return (
    <div className="rounded-md border border-slate-300 bg-white p-4 print:break-inside-avoid">
      <p className="text-sm text-slate-600">{label}</p>
      <p className="mt-1 text-3xl font-semibold break-words">
        {value}
        {unit && <span className="ml-1 text-base font-normal text-slate-600">{unit}</span>}
      </p>
      {detail && <p className="mt-1 text-sm text-slate-600">{detail}</p>}
    </div>
  );
}

export function Table({ label, head, rows, empty = "Nothing to show for this filter." }: { label: string; head: string[]; rows: ReactNode[][]; empty?: string }) {
  if (rows.length === 0) return <p className="text-slate-600">{empty}</p>;
  return (
    <div className="overflow-x-auto" tabIndex={0} role="group" aria-label={label}>
      <table className="w-full min-w-md text-left text-[0.95rem] leading-relaxed">
        <thead>
          <tr className="border-b-2 border-slate-300 text-sm">
            {head.map((h) => (
              <th key={h} scope="col" className="py-2 pr-5 font-semibold first:pl-2">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {rows.map((row, i) => (
            <tr key={i} className="align-top even:bg-slate-50 print:break-inside-avoid">
              {row.map((cell, n) => (
                <td key={n} className="py-2.5 pr-5 first:pl-2 last:pr-2">{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Cites({ ids, sources }: { ids: number[]; sources: Source[] }) {
  return ids.map((id) => {
    const s = sources.find((x) => x.id === id);
    return (
      s && (
        <a key={id} href={s.url} target="_blank" rel="noopener noreferrer" title={s.title} aria-label={`Source ${id}: ${s.title}`} className="ml-1 inline-block rounded bg-blue-50 px-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100">
          {id}
        </a>
      )
    );
  });
}
