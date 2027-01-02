# TamilUlagamSMP modular suite integration

The existing site already implements:
- POST /api/minecraft/leaderboard (Bearer MINECRAFT_PLUGIN_SECRET / QR & Verify plugin secret).
- POST /api/plugin/snapshot, POST /api/plugin/cards and GET /api/plugin/ranks (HMAC using TU_PLUGIN_SIGNING_SECRET, see existing contract).

TUWebSync.jar supports those **native** routes without replacing existing website pages. The optional dedicated suite dashboard introduced by this patch uses /tu-live/index.html and GET/POST /api/v1/minecraft/snapshot, with Firestore persistence on Vercel instead of per-instance temporary files.

## Vercel configuration
Set these server-side environment variables (never VITE_ variables, never commit credentials):
- TU_SYNC_TOKEN — random 32+ character secret used by Minecraft and the API
- TU_SUITE_FIREBASE_SERVICE_ACCOUNT_JSON — JSON of a dedicated Firebase Admin service account with minimal required Firestore IAM permissions
- TU_SUITE_FIRESTORE_DATABASE_ID — the existing project's Firestore database ID
Use Firebase Console/IAM to create a dedicated service account; limit its access, rotate keys, and keep the credential only in Vercel server-side environment. The API uses the Admin SDK; client-side writes are not needed. Do not make the underlying collection public in Firestore rules.

Deploy from the branch containing this patch. Set TUWebSync config mode to suite, enabled true, site-url https://www.tamilulagamsmp.fun, and supply TU_SYNC_TOKEN in the Minecraft process environment (or plugin config if ENV is unavailable). Restart. Visit /tu-live/index.html. Every accepted complete snapshot replaces the preceding snapshot, so opt-out profiles disappear on the next successful push. No player UUIDs, IPs, emails, secrets or login records enter this dedicated snapshot.

Older or duplicate timestamps return HTTP 409 rather than replacing newer records. The API caps a snapshot at 2,000 players and 600KB for Firestore; deploy a chunked datastore if a larger roster is needed.

Native mode remains available for older website installations. Do not enable native-player-cards unless the suite owns those card records (existing social/warps/Discord metadata may otherwise be overwritten). Native leaderboard merge preserves prior records; for authoritative category replacement enable native-leaderboard-authoritative only after coordinating other leaderboard producers. Use the dedicated suite mode for reliable privacy removal.

Run npm run lint and npm run build after applying. To test the validator: node --import tsx --test src/server/tuSuiteSchema.test.ts src/server/tuSuiteRoutes.test.ts.

## Modular suite 1.1.0
Build 278 API target. Install every upgraded TU JAR together; never mix 1.0 and 1.1. The shared Core menu API is now public across isolated plugin classloaders.
The versioned downloadable pack is hosted at /minecraft/packs/TU-COMPLETE-MEDIEVAL-v1.1.zip and its SHA-1 is in /minecraft/packs/manifest.json. TUPack uses this release URL and hash by default. Custom pack URLs remain supported. Set send-on-join: true to offer it automatically.
TUWebSync now requests a snapshot on startup, join/leave, regular intervals and clean shutdown (bounded best-effort final offline snapshot). On a crash no final push is guaranteed. /tuwebsync push, status, reload accept console or authorized staff. Existing settings are preserved: manually change mode to suite if wanted, and enable the sync and configure the matching secret.
