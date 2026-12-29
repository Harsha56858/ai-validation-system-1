import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";
import { createClaudeAnalyzer } from "./claude.ts";
import { createGeminiAnalyzer } from "./gemini.ts";
import type { Analyze } from "./report.ts";
import { createTavilyAnalyzer } from "./tavily.ts";

export interface Provider {
  name: string;
  analyze: Analyze;
  /** False when it can only read text, so images must be refused. */
  readsImages: boolean;
}

const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";

/**
 * Picks the AI from the keys in .env. Keys are passed on explicitly, along with each company's own
 * address, so credentials or proxies that other tools put in the environment are never used.
 */
export function chooseProvider(env: Record<string, string | undefined>, maxSearches: number): Provider | null {
  const tavily = env.TAVILY_API_KEY?.trim();
  const gemini = env.GEMINI_API_KEY?.trim();
  const claude = env.ANTHROPIC_API_KEY?.trim();
  const wanted = env.AI_PROVIDER?.trim().toLowerCase() || (tavily ? "tavily" : gemini ? "gemini" : "claude");
  if (!["tavily", "gemini", "claude"].includes(wanted)) throw new Error("AI_PROVIDER must be tavily, gemini or claude");
  if (!tavily && !gemini && !claude) return null;

  if (wanted === "tavily") {
    if (!tavily) throw new Error("AI_PROVIDER is tavily, but TAVILY_API_KEY is empty");
    const model = env.TAVILY_MODEL?.trim() || "mini";
    if (model !== "mini" && model !== "pro") throw new Error("TAVILY_MODEL must be mini or pro");
    return { name: `Tavily (${model})`, analyze: createTavilyAnalyzer({ apiKey: tavily, model }), readsImages: false };
  }

  if (wanted === "gemini") {
    if (!gemini) throw new Error("AI_PROVIDER is gemini, but GEMINI_API_KEY is empty");
    const model = env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
    const client = new GoogleGenAI({ apiKey: gemini, vertexai: false, httpOptions: { baseUrl: "https://generativelanguage.googleapis.com" } });
    return { name: `Gemini (${model})`, analyze: createGeminiAnalyzer(client, model), readsImages: true };
  }
  if (!claude) throw new Error("AI_PROVIDER is claude, but ANTHROPIC_API_KEY is empty");
  const client = new Anthropic({ apiKey: claude, authToken: null, baseURL: "https://api.anthropic.com" });
  return { name: "Claude", analyze: createClaudeAnalyzer(client, maxSearches), readsImages: true };
}
