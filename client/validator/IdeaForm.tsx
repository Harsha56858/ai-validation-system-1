import { FileText, Paperclip, Sparkles, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { LIMITS } from "../../shared/report.ts";

const MB = 1024 * 1024;
const PROMPTS = ["What problem does it solve?", "Who has this problem?", "How will it make money?"];

export interface Draft {
  idea: string;
  market: string;
  files: File[];
}

interface Props {
  draft: Draft;
  onChange: (draft: Draft) => void;
  onSubmit: () => void;
  busy: boolean;
  disabled: boolean;
  /** The connected AI can't read images. */
  noImages: boolean;
  error: string | null;
}

export function IdeaForm({ draft, onChange, onSubmit, busy, disabled, noImages, error }: Props) {
  const images: readonly string[] = LIMITS.imageExtensions;
  const extensions = LIMITS.extensions.filter((e) => !noImages || !images.includes(e));
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const length = draft.idea.trim().length;

  function addFiles(incoming: File[]) {
    const files = [...draft.files];
    let problem: string | null = null;
    for (const f of incoming) {
      const ext = f.name.slice(f.name.lastIndexOf(".")).toLowerCase();
      const max = f.type.startsWith("image/") ? LIMITS.imageBytes : LIMITS.fileBytes;
      if (noImages && images.includes(ext)) problem = `"${f.name}" can't be added. Images aren't supported right now.`;
      else if (!(extensions as string[]).includes(ext)) problem = `"${f.name}" isn't a supported file type.`;
      else if (f.size > max) problem = `"${f.name}" is over ${max / MB} MB.`;
      else if (files.some((x) => x.name === f.name && x.size === f.size)) continue;
      else if (files.length >= LIMITS.files) problem = `You can attach up to ${LIMITS.files} files.`;
      else if (files.reduce((n, x) => n + x.size, f.size) > LIMITS.totalBytes) problem = `Attachments can total up to ${LIMITS.totalBytes / MB} MB.`;
      else files.push(f);
    }
    setFileError(problem);
    onChange({ ...draft, files });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    onSubmit();
  }

  return (
    <form onSubmit={submit} className="rounded-xl border border-slate-200 bg-white p-5 sm:p-7">
      <label htmlFor={`${id}-idea`} className="text-xl font-semibold">
        Describe your idea
      </label>
      <p className="mt-1 text-slate-600">{PROMPTS.join(" ")} Write it the way you'd tell a friend.</p>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          addFiles([...e.dataTransfer.files]);
        }}
        className={`mt-4 rounded-xl border focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-100 ${dragging ? "border-blue-600 bg-blue-50" : "border-slate-300"}`}
      >
        <textarea
          id={`${id}-idea`}
          value={draft.idea}
          onChange={(e) => onChange({ ...draft, idea: e.target.value })}
          onPaste={(e) => {
            if (e.clipboardData.files.length) {
              e.preventDefault();
              addFiles([...e.clipboardData.files]);
            }
          }}
          rows={5}
          maxLength={LIMITS.ideaMax}
          placeholder="Example: An app where students rent cameras and project equipment from each other for a few days, with a deposit to cover damage."
          className="block w-full resize-y rounded-t-xl bg-transparent p-4 text-base leading-relaxed outline-none placeholder:text-slate-500"
        />
        {draft.files.length > 0 && (
          <ul className="flex flex-wrap gap-3 px-4 pb-3">
            {draft.files.map((f, i) => (
              <FileChip key={`${f.name}-${f.size}`} file={f} onRemove={() => onChange({ ...draft, files: draft.files.filter((_, n) => n !== i) })} />
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-200 px-3 py-2">
          <button type="button" onClick={() => picker.current?.click()} className="flex items-center gap-2 rounded-lg px-3 py-2 font-medium text-blue-700 hover:bg-blue-50">
            <Paperclip className="size-5" aria-hidden /> {noImages ? "Add files" : "Add images or files"}
          </button>
          <span className="text-sm text-slate-600">{noImages ? "PDF, Word, PowerPoint, Excel, CSV or text." : "Pitch deck, sketch, survey or budget."} Up to {LIMITS.files} files.</span>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            accept={extensions.join(",")}
            onChange={(e) => {
              addFiles([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
        </div>
      </div>
      {fileError && <p role="alert" className="mt-2 text-sm font-medium text-rose-700">{fileError}</p>}

      <div className="mt-5 flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
        <div className="md:w-96">
          <label htmlFor={`${id}-market`} className="font-medium">
            Where will you launch? <span className="font-normal text-slate-600">(optional)</span>
          </label>
          <input
            id={`${id}-market`}
            value={draft.market}
            onChange={(e) => onChange({ ...draft, market: e.target.value })}
            maxLength={LIMITS.marketMax}
            placeholder="City or country, e.g. Hyderabad, India"
            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 outline-none placeholder:text-slate-500 focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
          />
        </div>
        <button
          type="submit"
          disabled={busy || disabled || length < LIMITS.ideaMin}
          className="flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-6 py-3 font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-600"
        >
          <Sparkles className="size-5" aria-hidden /> {busy ? "Starting…" : "Validate my idea"}
        </button>
      </div>
      {length > 0 && length < LIMITS.ideaMin && <p className="mt-2 text-sm text-slate-600 md:text-right">Add a little more detail to continue.</p>}
      {error && <p role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-rose-800">{error}</p>}
      <p className="mt-5 border-t border-slate-200 pt-4 text-sm text-slate-600">
        Your idea and files are sent to the AI service for analysis. Only you can see the report here, and uploaded files aren't kept on this site afterwards.
      </p>
    </form>
  );
}

function FileChip({ file, onRemove }: { file: File; onRemove: () => void }) {
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!file.type.startsWith("image/")) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <li className="flex max-w-full items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-1.5">
      {preview ? <img src={preview} alt="" className="size-10 rounded object-cover" /> : <FileText className="m-2 size-6 shrink-0 text-blue-700" aria-hidden />}
      <span className="max-w-52 truncate text-sm">{file.name}</span>
      <button type="button" onClick={onRemove} aria-label={`Remove ${file.name}`} className="rounded p-1.5 text-slate-600 hover:bg-slate-200">
        <X className="size-4" aria-hidden />
      </button>
    </li>
  );
}
