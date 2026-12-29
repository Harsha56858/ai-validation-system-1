import { ArrowLeft, FilterX, Printer } from "lucide-react";
import { useState, type ReactNode } from "react";
import { DIMENSIONS, type Dimension, type Report, type Validation } from "../../../shared/report.ts";
import { DIMENSION_LABELS, VERDICTS } from "../verdicts.ts";
import { BalanceChart, LEVEL_LABELS, RiskMatrix, riskRank, ScoreChart, ThreatChart, type RiskCell } from "./charts.tsx";
import { Cites, NumberCard, Table, Tile } from "./tiles.tsx";

const PAGES = ["Overview", "Risks", "Market", "Action plan", "Sources"] as const;
type Page = (typeof PAGES)[number];
const FILTERED: Page[] = ["Overview", "Risks", "Action plan"];

export function Dashboard({ validation, report: r, onNew }: { validation: Validation; report: Report; onNew: () => void }) {
  const [page, setPage] = useState<Page>("Overview");
  const [area, setArea] = useState<Dimension | null>(null);
  const [cell, setCell] = useState<RiskCell | null>(null);

  const verdict = VERDICTS[r.verdict];
  const cite = (ids: number[]) => <Cites ids={ids} sources={r.sources} />;
  const inArea = <T extends { area: Dimension }>(items: T[]) => (area ? items.filter((i) => i.area === area) : items);
  const toggleArea = (d: Dimension) => {
    setArea(area === d ? null : d);
    setCell(null);
  };
  const toggleCell = (c: RiskCell) => setCell(cell?.severity === c.severity && cell.likelihood === c.likelihood ? null : c);

  const positives = inArea(r.positives);
  const concerns = inArea(r.concerns).sort((a, b) => riskRank(b) - riskRank(a));
  const shownRisks = cell ? concerns.filter((c) => c.severity === cell.severity && c.likelihood === cell.likelihood) : concerns;
  const steps = inArea(r.next_steps);
  const urgent = concerns.filter((c) => riskRank(c) >= 3).length;
  const areaScore = r.scores.find((s) => s.dimension === area);
  const date = new Date(validation.finished_at ?? validation.created_at).toLocaleDateString(undefined, { dateStyle: "long" });
  const strong = (text: string) => <strong className="font-semibold">{text}</strong>;

  const pages: Record<Page, ReactNode> = {
    Overview: (
      <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <NumberCard label={area ? DIMENSION_LABELS[area] : "Overall score"} value={areaScore ? areaScore.score : r.overall_score} unit={area ? "/ 10" : "/ 100"} />
          <NumberCard label="Strengths" value={positives.length} />
          <NumberCard label="Risks" value={concerns.length} detail={urgent > 0 ? `${urgent} to deal with first` : "None urgent"} />
          <NumberCard label="Tests to run" value={steps.length} />
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          <Tile title="Score by area" note="Out of 10. Select a bar to filter the dashboard.">
            <ScoreChart report={r} selected={area} onSelect={toggleArea} />
          </Tile>
          <Tile title="Strengths and risks by area" note="Number of points found in each area.">
            <BalanceChart report={r} selected={area} onSelect={toggleArea} />
          </Tile>
        </div>
        <div className="grid items-start gap-3 lg:grid-cols-2">
          <Tile title="What works in your favour">
            <Points items={positives.map((p) => ({ title: p.point, body: <>{p.detail}{cite(p.source_ids)}</> }))} />
          </Tile>
          <Tile title="What could go wrong">
            <Points items={concerns.map((c) => ({ title: c.point, body: <>{c.detail}{cite(c.source_ids)}</> }))} />
          </Tile>
        </div>
        <Tile title="Why each area scored this way">
          <Table
            label="Score reasons"
            head={["Area", "Score", "Reason"]}
            rows={r.scores.filter((s) => !area || s.dimension === area).map((s) => [strong(DIMENSION_LABELS[s.dimension]), <span className="tabular-nums">{s.score}/10</span>, <>{s.reason}{cite(s.source_ids)}</>])}
          />
        </Tile>
      </>
    ),
    Risks: (
      <>
        <div className="grid items-start gap-3 lg:grid-cols-[26rem_1fr]">
          <Tile title="Risk map" note="Rows show the damage if it happens. Select a square to filter the table.">
            <RiskMatrix concerns={concerns} selected={cell} onSelect={toggleCell} />
          </Tile>
          <Tile title="Risks and how to handle them" note="Most serious first.">
            <Table
              label="Risks"
              head={["Risk", "Damage", "Likelihood", "What to do"]}
              rows={shownRisks.map((c) => [<>{strong(c.point)}<br />{c.detail}{cite(c.source_ids)}</>, LEVEL_LABELS[c.severity], LEVEL_LABELS[c.likelihood], c.fix])}
            />
          </Tile>
        </div>
        {r.legal_and_risk.length > 0 && (
          <Tile title="Rules and legal points" note="Not affected by filters.">
            <Table label="Legal points" head={["Topic", "What to know"]} rows={r.legal_and_risk.map((l) => [strong(l.topic), <>{l.detail}{cite(l.source_ids)}</>])} />
          </Tile>
        )}
      </>
    ),
    Market: (
      <>
        {r.market_facts.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {r.market_facts.map((f, i) => (
              <NumberCard key={i} label={f.label} value={f.value} detail={<>{f.context}{cite(f.source_ids)}</>} />
            ))}
          </div>
        )}
        <div className="grid items-start gap-3 lg:grid-cols-[2fr_3fr]">
          <Tile title="How hard each competitor makes it" note="Out of 10. This is the AI's judgement.">
            {r.competitors.length ? <ThreatChart competitors={r.competitors} /> : <p className="text-slate-600">No competitors were found.</p>}
          </Tile>
          <Tile title="Competitor details">
            <Table
              label="Competitors"
              empty="No competitors were found."
              head={["Competitor", "What they do", "Strong at", "The gap for you"]}
              rows={r.competitors.map((c) => [strong(c.name), <>{c.what_they_do}{cite(c.source_ids)}</>, c.strength, c.gap])}
            />
          </Tile>
        </div>
        <div className="grid items-start gap-3 lg:grid-cols-2">
          <Tile title="Who will buy it">
            <Table label="Customers" empty="No clear customer group was found." head={["Customer", "What they need", "How to reach them"]} rows={r.target_customers.map((c) => [strong(c.segment), c.need, c.how_to_reach])} />
          </Tile>
          <Tile title="Ways to earn">
            <Table label="Ways to earn" empty="No clear way to earn was found." head={["Model", "How it works", "Watch out for"]} rows={r.revenue_options.map((o) => [strong(o.model), o.how_it_works, o.watch_out])} />
          </Tile>
        </div>
      </>
    ),
    "Action plan": (
      <Tile title="Test it before you build it" note="Most important first.">
        <Table
          label="Next steps"
          head={["Step", "How to do it", "Keep going if", "Time and cost"]}
          rows={steps.map((s) => [strong(s.step), s.how, s.success_signal, s.effort])}
        />
      </Tile>
    ),
    Sources: (
      <>
        <div className="grid items-start gap-3 lg:grid-cols-2">
          <Tile title="Pages this report used">
            <ol className="space-y-2.5">
              {r.sources.map((s) => (
                <li key={s.id} className="flex gap-3">
                  <span className="w-6 shrink-0 text-right text-slate-600 tabular-nums">{s.id}</span>
                  <span className="min-w-0">
                    <a href={s.url} target="_blank" rel="noopener noreferrer" className="font-medium break-words text-blue-700 underline-offset-2 hover:underline">{s.title}</a>
                    <span className="block truncate text-sm text-slate-600">{siteName(s.url)}{s.page_age && ` · ${s.page_age}`}</span>
                  </span>
                </li>
              ))}
            </ol>
          </Tile>
          <div className="space-y-3">
            <Tile title="What we couldn't confirm">
              {r.unknowns.length ? <ul className="list-disc space-y-2 pl-5">{r.unknowns.map((u, i) => <li key={i}>{u}</li>)}</ul> : <p className="text-slate-600">Nothing was flagged.</p>}
            </Tile>
            {r.attachment_findings.length > 0 && (
              <Tile title="From your files">
                <Points items={r.attachment_findings.map((a) => ({ title: a.file, body: a.finding }))} />
              </Tile>
            )}
          </div>
        </div>
        <p className="text-sm text-slate-600">AI can misread sources. Open the ones that matter before you spend money, and check legal or financial points with a professional.</p>
      </>
    ),
  };

  return (
    <article className="space-y-4">
      <div className="flex flex-wrap justify-between gap-3 print:hidden">
        <button type="button" onClick={onNew} className="flex items-center gap-2 rounded-lg px-3 py-2 font-medium text-blue-700 hover:bg-blue-50">
          <ArrowLeft className="size-5" aria-hidden /> Validate another idea
        </button>
        <button type="button" onClick={() => window.print()} className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium hover:bg-slate-50">
          <Printer className="size-5" aria-hidden /> Print or save as PDF
        </button>
      </div>
      {validation.sample && (
        <p className="rounded-xl border border-amber-300 bg-amber-50 px-5 py-3 font-medium text-amber-900">
          Sample report. This is made-up data to show the layout. It doesn't assess your idea.
        </p>
      )}

      <div className="rounded-xl border border-slate-300 bg-slate-100 print:border-0 print:bg-white">
        <header className="rounded-t-xl border-b border-slate-300 bg-white p-4 sm:p-6">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl font-semibold text-balance">{r.title}</h2>
            <span className={`rounded-full border px-3 py-1 font-semibold ${verdict.badge}`}>{verdict.label}</span>
          </div>
          <p className="mt-2 max-w-4xl text-lg font-medium">{r.headline}</p>
          <p className="mt-2 max-w-4xl leading-relaxed text-slate-700">{r.summary}</p>
          <p className="mt-3 max-w-4xl text-sm text-slate-600">
            {LEVEL_LABELS[r.confidence]} confidence. {r.confidence_reason} {date}
            {validation.market && ` · ${validation.market}`}
          </p>
        </header>

        <nav aria-label="Report pages" className="flex overflow-x-auto border-b border-slate-300 bg-white px-2 print:hidden">
          {PAGES.map((p) => (
            <button
              key={p}
              type="button"
              aria-current={page === p ? "page" : undefined}
              onClick={() => setPage(p)}
              className={`shrink-0 border-b-3 px-4 py-3 font-medium focus-visible:-outline-offset-2 ${page === p ? "border-blue-600 text-blue-700" : "border-transparent text-slate-700 hover:bg-slate-50"}`}
            >
              {p}
            </button>
          ))}
        </nav>

        <div className="space-y-3 p-3 sm:p-4 print:p-0">
          {FILTERED.includes(page) && (
            <div className="flex flex-wrap items-center gap-3 print:hidden">
              <label className="flex items-center gap-2 text-sm font-medium">
                Area
                <select
                  value={area ?? ""}
                  onChange={(e) => {
                    setArea((e.target.value || null) as Dimension | null);
                    setCell(null);
                  }}
                  className="rounded-md border border-slate-300 bg-white px-3 py-2 text-base font-normal"
                >
                  <option value="">All areas</option>
                  {DIMENSIONS.map((d) => (
                    <option key={d} value={d}>{DIMENSION_LABELS[d]}</option>
                  ))}
                </select>
              </label>
              {(area || (cell && page === "Risks")) && (
                <button
                  type="button"
                  onClick={() => {
                    setArea(null);
                    setCell(null);
                  }}
                  className="flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50"
                >
                  <FilterX className="size-4" aria-hidden /> Clear filters
                </button>
              )}
            </div>
          )}
          {(area || cell) && <p className="hidden text-sm print:block">Filters were on when this was printed, so some points are left out.</p>}
          {/* Every page stays in the document so that printing gives the full report. */}
          {PAGES.map((p) => (
            <div key={p} className={`space-y-3 ${page === p ? "" : "hidden print:block"}`}>
              <h3 className="hidden pt-4 text-xl font-semibold print:block">{p}</h3>
              {pages[p]}
            </div>
          ))}
          {!!r.search_suggestions?.length && (
            <section className="print:hidden">
              <h3 className="text-sm font-medium">Related Google searches</h3>
              {r.search_suggestions.map((html, i) => (
                // The HTML comes from outside, so it runs without scripts or access to this page.
                <iframe key={i} title={`Google search suggestions ${i + 1}`} srcDoc={`<base target="_blank">${html}`} sandbox="allow-popups allow-popups-to-escape-sandbox" className="mt-1 h-16 w-full" />
              ))}
            </section>
          )}
        </div>
      </div>
    </article>
  );
}

/** Gemini links pass through a Google address, so its host name says nothing about the page. */
function siteName(url: string) {
  const host = new URL(url).hostname;
  return host === "vertexaisearch.cloud.google.com" ? "Opens through Google" : host;
}

function Points({ items }: { items: { title: string; body: ReactNode }[] }) {
  if (items.length === 0) return <p className="text-slate-600">Nothing to show for this filter.</p>;
  return (
    <ul className="divide-y divide-slate-200">
      {items.map((item, i) => (
        <li key={i} className="py-3 leading-relaxed first:pt-0 last:pb-0 print:break-inside-avoid">
          <h4 className="font-semibold break-words">{item.title}</h4>
          <p className="text-slate-700">{item.body}</p>
        </li>
      ))}
    </ul>
  );
}
