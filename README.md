# Mutmiz — Operations Hub & Real-Time Admin Platform

Mutmiz is a full-stack operations website and responsive dark-mode admin dashboard featuring Google authentication, real-time WebSocket + Firestore analytics, an admin customizable form builder, account role governance, Discord webhook notifications, and exportable activity reports.

## Architecture
- **Frontend**: React 19, TypeScript, Tailwind CSS v4 (`@custom-variant dark`), Zod schema validation, Lucide React icons
- **Backend**: Express (`server.ts`) + WebSocket server (`/ws`) on port 3000 with Firebase ID token verification, Zod request validation, sliding-window rate limiting, and SSRF-guarded Discord Webhook dispatch
- **Database & Auth**: Firebase Authentication (Google Sign-In) & Cloud Firestore with hardened `firestore.rules`

## Environment Variables
Configure variables in your deployment environment (see `.env.example`):
- `GEMINI_API_KEY`: Runtime Gemini API key
- `APP_URL`: Deployed application URL
- `DISCORD_WEBHOOK_URL` *(optional)*: Default server-side Discord webhook URL fallback (`https://discord.com/api/webhooks/...`)

## Development & Production Commands
```bash
npm install
npm run dev      # Starts Express + Vite middleware + WebSocket server on port 3000
npm run lint     # TypeScript type-checking (tsc --noEmit)
npm run build    # Builds production frontend bundle into dist/
npm start        # Runs production server (node server.ts)
```

## Security & Operations Checklist
- Review `firestore.rules` and `firebase-blueprint.json` before deploying or expanding admin membership.
- Server API endpoints log concise errors to stdout/stderr without exposing secrets or stack traces to clients.
- Use `NODE_ENV=production` in production hosting (Cloud Run / Node host) so `server.ts` serves the compiled `dist/` bundle directly.
