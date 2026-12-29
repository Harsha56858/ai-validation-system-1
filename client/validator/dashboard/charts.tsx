import type { ReactNode } from "react";
import { LEVELS, type Dimension, type Level, type Report } from "../../../shared/report.ts";
import { DIMENSION_LABELS } from "../verdicts.ts";

/** Strengths and risks keep these two colours in every chart. */
const STRENGTH = "bg-[#155dfc]";
const RISK = "bg-[#d95926]";

/** Shown on hover and keyboard focus. Everything in it also appears in a table on the same page. */
function Tip({ children }: { children: ReactNode }) {
  return (
    <span role="tooltip" className="pointer-events-none invisible absolute top-full left-0 z-20 mt-1 w-max max-w-[min(20rem,75vw)] rounded-md border border-slate-300 bg-white px-3 py-2 text-left text-sm font-normal shadow-lg group-hover:visible group-focus-visible:visible print:hidden">
      {children}
    </span>
  );
}

const faded = (active: boolean) => (active ? "" : "opacity-35");

interface AreaChart {
  report: Report;
  selected: Dimension | null;
  onSelect: (d: Dimension) => void;
}

export function ScoreChart({ report, selected, onSelect }: AreaChart) {
  return (
    <div className="space-y-1">
      {[...report.scores].sort((a, b) => b.score - a.score).map((s) => (
        <button
          key={s.dimension}
          type="button"
          aria-pressed={selected === s.dimension}
          onClick={() => onSelect(s.dimension)}
          className={`group relative grid w-full grid-cols-[8.5rem_1fr] items-center gap-3 rounded px-1 py-1.5 text-left text-sm hover:bg-slate-50 sm:grid-cols-[11rem_1fr] ${faded(!selected || selected === s.dimension)}`}
        >
          <span>{DIMENSION_LABELS[s.dimension]}</span>
          <span className="flex items-center gap-2 border-l border-slate-400">
            <span className={`h-5 rounded-r ${STRENGTH}`} style={{ width: `${s.score * 8.5}%` }} />
            <span className="font-semibold">{s.score}</span>
          </span>
          <Tip>
            <strong>{s.score} out of 10</strong> {DIMENSION_LABELS[s.dimension]}
            <br />
            {s.reason}
          </Tip>
        </button>
      ))}
    </div>
  );
}

export function BalanceChart({ report, selected, onSelect }: AreaChart) {
  const rows = report.scores.map(({ dimension }) => ({
    dimension,
    strengths: report.positives.filter((p) => p.area === dimension).length,
    risks: report.concerns.filter((c) => c.area === dimension).length,
  }));
  const max = Math.max(1, ...rows.flatMap((r) => [r.strengths, r.risks]));
  const bar = (n: number, color: string) => (
    <span className="flex h-3 items-center gap-2 text-xs">
      <span className={`h-3 rounded-r ${color}`} style={{ width: `${(n / max) * 85}%` }} />
      <span className="font-semibold">{n}</span>
    </span>
  );
  return (
    <div>
      <ul className="mb-3 flex gap-5 text-sm">
        <li className="flex items-center gap-2"><span className={`size-3 rounded-sm ${STRENGTH}`} /> Strengths</li>
        <li className="flex items-center gap-2"><span className={`size-3 rounded-sm ${RISK}`} /> Risks</li>
      </ul>
      {rows.map((r) => (
        <button
          key={r.dimension}
          type="button"
          aria-pressed={selected === r.dimension}
          onClick={() => onSelect(r.dimension)}
          className={`group relative grid w-full grid-cols-[8.5rem_1fr] items-center gap-3 rounded px-1 py-1.5 text-left text-sm hover:bg-slate-50 sm:grid-cols-[11rem_1fr] ${faded(!selected || selected === r.dimension)}`}
        >
          <span>{DIMENSION_LABELS[r.dimension]}</span>
          <span className="space-y-0.5 border-l border-slate-400">
            {bar(r.strengths, STRENGTH)}
            {bar(r.risks, RISK)}
          </span>
          <Tip>
            <strong>{r.strengths}</strong> {r.strengths === 1 ? "strength" : "strengths"}, <strong>{r.risks}</strong> {r.risks === 1 ? "risk" : "risks"}
          </Tip>
        </button>
      ))}
    </div>
  );
}

export function ThreatChart({ competitors }: { competitors: Report["competitors"] }) {
  return (
    <div className="space-y-1">
      {[...competitors].sort((a, b) => b.threat - a.threat).map((c, i) => (
        <div key={i} tabIndex={0} className="group relative grid grid-cols-[8.5rem_1fr] items-center gap-3 rounded px-1 py-1.5 text-sm hover:bg-slate-50 sm:grid-cols-[11rem_1fr]">
          <span className="break-words">{c.name}</span>
          <span className="flex items-center gap-2 border-l border-slate-400">
            <span className={`h-5 rounded-r ${RISK}`} style={{ width: `${c.threat * 8.5}%` }} />
            <span className="font-semibold">{c.threat}</span>
          </span>
          <Tip>
            <strong>{c.threat} out of 10</strong> {c.name}
            <br />
            {c.strength}
          </Tip>
        </div>
      ))}
    </div>
  );
}

export const LEVEL_LABELS: Record<Level, string> = { high: "High", medium: "Medium", low: "Low" };
/** One hue, light to dark, by severity + likelihood. */
const HEAT = ["bg-orange-50", "bg-orange-100", "bg-orange-200", "bg-orange-300", "bg-orange-400"];
export const riskRank = (c: { severity: Level; likelihood: Level }) => 4 - LEVELS.indexOf(c.severity) - LEVELS.indexOf(c.likelihood);

export interface RiskCell {
  severity: Level;
  likelihood: Level;
}

export function RiskMatrix({ concerns, selected, onSelect }: { concerns: Report["concerns"]; selected: RiskCell | null; onSelect: (c: RiskCell) => void }) {
  const across = [...LEVELS].reverse();
  return (
    <div className="grid grid-cols-[4.5rem_repeat(3,1fr)] gap-0.5 text-sm">
      {LEVELS.map((severity) => [
        <span key={severity} className="self-center pr-2">{LEVEL_LABELS[severity]}</span>,
        ...across.map((likelihood) => {
          const found = concerns.filter((c) => c.severity === severity && c.likelihood === likelihood);
          const on = selected?.severity === severity && selected.likelihood === likelihood;
          return (
            <button
              key={severity + likelihood}
              type="button"
              disabled={found.length === 0 && !on}
              aria-pressed={on}
              aria-label={`${LEVEL_LABELS[severity]} damage, ${LEVEL_LABELS[likelihood]} likelihood: ${found.length} risks`}
              onClick={() => onSelect({ severity, likelihood })}
              className={`group relative h-16 rounded text-xl font-semibold text-slate-950 disabled:cursor-default ${HEAT[riskRank({ severity, likelihood })]} ${on ? "ring-2 ring-slate-900" : ""} ${faded(!selected || on)}`}
            >
              {found.length || ""}
              {found.length > 0 && (
                <Tip>
                  {found.map((c, i) => (
                    <span key={i} className="block">{c.point}</span>
                  ))}
                </Tip>
              )}
            </button>
          );
        }),
      ])}
      <span />
      {across.map((l) => (
        <span key={l} className="pt-1 text-center">{LEVEL_LABELS[l]}</span>
      ))}
      <span />
      <span className="col-span-3 text-center text-slate-600">How likely it is</span>
    </div>
  );
}
