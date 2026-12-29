# AI Idea Validation

A founder types a business idea and can add images or files. An AI researches it on the live web and returns a dashboard: a verdict, scores, strengths, risks, market figures, competitors, an action plan and sources.

Built to sit inside Tevensa Solve, and also runs on its own.

## Start

You need Node.js 22.9 or newer.

```
git clone https://github.com/Harsha56858/ai-validation-system-1.git
cd ai-validation-system-1
npm install
npm run dev:sample
```

Open http://127.0.0.1:5180. Sample mode needs no key and shows a made-up report, labelled as a sample.

### Real reports: paste your own API key

**No API key comes with this project. You need to add your own.** A free Tavily key is enough.

1. Copy `.env.example` to `.env` (skip this if `.env` exists).
2. Paste your own key after the `=` sign for one of these. Or run `npm run set-key`, which asks for your Tavily key and saves it for you:
   - `TAVILY_API_KEY` from https://app.tavily.com (free plan, no card)
   - or `GEMINI_API_KEY` from https://aistudio.google.com/apikey
   - or `ANTHROPIC_API_KEY` from https://platform.claude.com
3. Run `npm run dev`. The terminal says which AI is in use. Restart after changing `.env`.

Keep your key private. `.env` is ignored by git, so never put a key in `.env.example` or any other file.

**Tavily credits.** The free plan has 1,000 credits a month and stops when they run out. A `mini` report uses 4 to 110 credits, and the same test idea took 43 credits before the research was shortened and 31 after, so expect roughly 30 reports a month. The research prompt in `server/ai/prompts.ts` and `output_length` in `server/ai/tavily.ts` control this. Tavily searches and writes the report itself, with no other AI. The app sends it the text of PDF, Word, PowerPoint, Excel, CSV and text files. It can't read images, so the form refuses them, and pictures or scanned pages inside a PDF are not read.

**Gemini billing.** As of December 2026, Google's pricing page lists no free Google Search for Gemini 3 and newer models, so live research needs billing turned on in Google AI Studio.

## Folders

```
client/                  Screens (React + Tailwind)
  validator/             The section to add to the main app
    IdeaValidator.tsx      Whole section: tabs, form, progress, saved reports
    IdeaForm.tsx           Idea box and uploads
    Progress.tsx           Live progress
    dashboard/             Report dashboard: pages, charts, tiles
    api.ts                 Calls to the server
  DemoApp.tsx            Imitation of the main app's header and bar, for preview only
server/                  API (Express)
  index.ts               Starts the server
  auth.ts                Sign-in: connect this before going live
  routes/validations.ts  Endpoints, limits, running jobs
  ai/
    provider.ts            Picks the AI from .env
    tavily.ts, gemini.ts, claude.ts  One file per AI
    prompts.ts             Instructions given to the AI
    report.ts              Source checks and score calculation
    sample.ts              Made-up report for sample mode
  files/                 Checks uploads and reads their text
  storage/store.ts       Saves reports as files in data/
shared/report.ts         Report format and upload limits, used by both sides
scripts/set-key.mjs      Saves a Tavily key in .env
tests/                   Automated tests
docs/integration.md      How to add this to Tevensa Solve
```

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev:sample` | Run with a made-up report |
| `npm run dev` | Run with real AI |
| `npm test` | Run the tests (no key or cost) |
| `npm run build` | Check types and build the screens |
| `npm start` | Serve the API and built screens |

## How a report is made

1. The server checks each upload by its content and reads it: images, PDF, Word, PowerPoint, Excel, CSV and text. Up to 5 files, 10 MB each (images 5 MB), 18 MB in total.
2. The AI searches the web and writes notes tied to the pages it found.
3. The AI turns the notes into a report. Tavily does steps 2 and 3 in one request. The server removes citations to pages that weren't found, drops market figures with no source, and calculates the overall score. The weights are in `server/ai/report.ts`.

If the search finds nothing usable, the founder sees an error, not a guess.

## Settings in `.env`

| Setting | Meaning |
| --- | --- |
| `TAVILY_MODEL` | `mini` (cheaper) or `pro` (deeper research) |
| `GEMINI_MODEL` | Gemini model to use |
| `AI_PROVIDER` | `tavily`, `gemini` or `claude`, needed only when more than one key is filled in |
| `MAX_REPORTS_PER_DAY` | Reports each user can start in 24 hours |
| `MAX_CONCURRENT_REPORTS` | Reports running at once, all users together |
| `MAX_SEARCHES` | Web searches per report (Claude only) |
| `API_PORT` | Port for the API |

## Privacy

- The idea and files are sent to the AI company you choose. The AI is told to keep names and file contents out of searches, but that is an instruction, not a guarantee.
- **Tavily:** the idea and file text go to Tavily. Read its privacy policy before using real founders' ideas.
- **Gemini, unpaid use:** Google's terms let it use what you send to improve its products, and people may review it. Don't use this for real founders' ideas.
- **Gemini, paid use:** Google says it doesn't use the content to improve its products. With Google Search it keeps prompts and results for 30 days.
- **Claude:** the model used here requires 30-day data retention.
- Uploads are never written to disk here. The idea text, file names and report stay in `data/` until the user deletes them.
