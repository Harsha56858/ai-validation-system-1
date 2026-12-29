import { Compass, Home, Lightbulb, Plus, ShieldCheck, Sparkles, Tv, Users } from "lucide-react";
import { IdeaValidator } from "./validator/IdeaValidator.tsx";

const NAV = [
  { label: "Home", icon: Home },
  { label: "Explore", icon: Compass },
  { label: "Top Ideas", icon: Sparkles },
  { label: "Create", icon: Plus },
  { label: "Validate", icon: ShieldCheck },
  { label: "Reels", icon: Tv },
  { label: "Network", icon: Users },
];

/**
 * A stand-in for the main app's header and bottom bar, to show the section in place.
 * Tevensa Solve only needs <IdeaValidator />; this file is not part of the integration.
 */
export function DemoApp() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 print:bg-white">
      <header className="border-b border-slate-200 bg-white print:hidden">
        <div className="flex h-19 items-center gap-3 px-4 sm:px-12">
          <span className="grid size-10 place-items-center rounded-full bg-blue-600 text-white">
            <Lightbulb className="size-5" aria-hidden />
          </span>
          <span className="text-xl font-semibold text-blue-700">TEVENSA SOLVE</span>
        </div>
      </header>

      <main className="mx-auto max-w-[1488px] px-4 pt-6 pb-36 sm:pt-9 print:p-0">
        <IdeaValidator />
      </main>

      <div className="pointer-events-none fixed inset-x-0 bottom-3 flex justify-center px-2 sm:bottom-8 print:hidden" aria-hidden>
        <div className="flex items-center gap-1 rounded-full border border-slate-200 bg-white/95 px-3 py-2 shadow-xl sm:px-6 sm:py-3">
          {NAV.map(({ label, icon: Icon }) =>
            label === "Create" ? (
              <span key={label} className="grid size-11 place-items-center rounded-full bg-blue-600 text-white">
                <Icon className="size-6" />
              </span>
            ) : (
              <span
                key={label}
                className={`flex items-center gap-2 rounded-full px-2.5 py-2 font-medium lg:px-4 ${label === "Validate" ? "bg-blue-50 text-blue-700" : "text-slate-700"}`}
              >
                <Icon className="size-5 lg:size-6" />
                <span className="hidden lg:inline">{label}</span>
              </span>
            ),
          )}
        </div>
      </div>
    </div>
  );
}
