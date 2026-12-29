import type { Validation, ValidationSummary } from "../../shared/report.ts";

export interface ApiConfig {
  /** Where the validation routes are mounted. */
  baseUrl?: string;
  /** Extra headers for each call, such as the main app's Authorization header. */
  getHeaders?: () => Promise<Record<string, string>> | Record<string, string>;
}

export interface Status {
  ready: boolean;
  sample: boolean;
  no_images: boolean;
}

export function createApi({ baseUrl = "/api/validations", getHeaders }: ApiConfig) {
  async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = { "X-Requested-With": "idea-validator", ...(await getHeaders?.()) };
    let res: Response;
    try {
      res = await fetch(baseUrl + path, { credentials: "include", ...init, headers });
    } catch {
      throw new Error("Can't reach the server. Check your connection and try again.");
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(body?.error ?? "The server isn't responding. Please try again.");
    }
    return (res.status === 204 ? undefined : await res.json()) as T;
  }

  return {
    status: () => call<Status>("/status"),
    list: () => call<ValidationSummary[]>("/"),
    get: (id: string) => call<Validation>(`/${id}`),
    cancel: (id: string) => call<void>(`/${id}/cancel`, { method: "POST" }),
    remove: (id: string) => call<void>(`/${id}`, { method: "DELETE" }),
    start: (idea: string, market: string, files: File[]) => {
      const body = new FormData();
      body.set("idea", idea);
      body.set("market", market);
      for (const f of files) body.append("files", f);
      return call<Validation>("/", { method: "POST", body });
    },
  };
}

export type Api = ReturnType<typeof createApi>;
export const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
