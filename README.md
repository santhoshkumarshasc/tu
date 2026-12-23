# Tamil Ulagam SMP

Tamil Ulagam Minecraft SMP community hub built with React + Vite, TypeScript, Tailwind CSS, Express, and Firebase (Authentication & Cloud Firestore).

## Updated Community Polls

All existing pages, theme tokens, and UI remain unchanged. Community polls have been updated with:

- **2 to 10 options** per poll (raised from 6) across client validation, server API schemas, `pollConfigStore`, `mapPollDoc`, share formatting, and the Admin Poll Studio (`PollsManagerPanel`).
- **Reliable link sharing** in `PollCard` with an automatic clipboard fallback for iframe/restricted browsers.
- **Hardened `firestore.rules`** for `polls/{pollId}`, `polls/{pollId}/votes/{userId}`, and `polls/{pollId}/results/summary` enforcing read-only polls from the website, one immutable vote per authenticated user while open, and atomic `+1` summary updates using `getAfter`/`existsAfter`.

## Local Checks & Build

```bash
npx eslint firestore.rules
npx tsx --test src/utils/pollVoting.test.ts src/server/pollConfigStore.test.ts src/server/pollVoteStore.test.ts
npm run build
```

## Firebase Notes

- Project: `tamilulagamsmp27`
- Firestore database ID: `ai-studio-tu-9c19810a-1747-4242-b8c3-56520c2ec9b3`
- Publish `firestore.rules` in **Firebase Console → Firestore Database → Rules** (review rules carefully before sharing broadly).
