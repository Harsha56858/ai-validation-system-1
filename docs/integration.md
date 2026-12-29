# Adding this to Tevensa Solve

For the team that has the main app's code.

## 1. Screen

Copy `client/validator/` and `shared/` into the app, and fix the import paths if the folders sit differently. It needs React, Tailwind, `lucide-react` and `zod`. Add a page and a "Validate" item in the bottom bar:

```tsx
<IdeaValidator
  baseUrl="https://your-api/api/validations"
  getHeaders={async () => ({ Authorization: `Bearer ${await getToken()}` })}
/>
```

For a "Validate with AI" button on idea cards, open that page with `initialIdea={idea.description}`. Leave out `client/DemoApp.tsx`.

## 2. Sign-in (required)

In `server/auth.ts`, verify the main app's token and return the user's id, then set `AUTH_CONNECTED = true`. Until then the server only accepts connections from its own computer and won't start with `NODE_ENV=production`.

## 3. API

Run this server beside the main app (`npm start`), or mount `createValidatorRouter(...)` from `server/routes/validations.ts` in an existing Express app. Serve it from the app's own domain, or add CORS rules for that domain.

It needs a normal long-running server. Reports take minutes, which is too long for most serverless functions. Running jobs and daily limits are kept in memory, so run one instance.

| Request | Purpose |
| --- | --- |
| `GET /status` | Is an AI connected? |
| `GET /` | The user's saved reports |
| `POST /` | Start a report. Form fields: `idea`, `market`, `files` |
| `GET /:id` | Progress, then the finished report |
| `POST /:id/cancel` | Stop a running report |
| `DELETE /:id` | Delete a report |

`POST` and `DELETE` need an `X-Requested-With` header. The supplied screens send it.

## 4. Storage

To use your own database, write a class with the four methods of `Store` in `server/storage/store.ts` and pass it in `server/index.ts`.

## 5. When using Gemini

Google's terms require its search suggestions to be shown with the results, and results to be shown only to the user who asked. The dashboard does both, so keep the "Related Google searches" area and don't make reports public. Have someone check the current terms before launch: https://ai.google.dev/gemini-api/terms
