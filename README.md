# Anchor

**Every call starts with knowing who it is.**

Anchor is a calm calling app for people living with dementia. It is itself the
phone app: family members call through it, and the person on the other end
always sees a big photo, a big name and how they know them. **Mira**, a friendly
companion, says it out loud (“Ram, your grandson, is calling”), listens during
the call, quietly helps when they get stuck, and remembers what was talked
about for next time.

Built by team **Aura Interns** for the ILMUcode *Jom Bina* hackathon (YTL AI
Labs), for a real user: a teammate's grandfather.

## Try it

- **Demo (no setup):** open `/demo`, turn your sound on, press *Simulate a call
  from Ram*. Ram calls his grandfather, Ajju. Mira introduces him, Ajju
  forgets where Ram studies and Mira helps live, then Mira remembers the call. The result
  shows up on the family dashboard demo at `/family-demo`.
- **Real use:** on a family member's computer open `/family`, start a family,
  add people. On the elder's phone open `/phone`, enter the family code, and
  add it to the home screen. Calls ring while the app is open.

## What it does

| For the elder (phone) | For the family (web) |
| --- | --- |
| Greeting, date and time for orientation | Add people: photo, name, “your daughter”, phone, notes |
| 2×2 big photo tiles: tap to call | Things to talk about, with a live phone preview |
| Incoming call: big photo + Mira says who it is and what you talked about last time | Call the elder (voice or video) from the browser |
| During the call: name banner, a rotating talking point, “Help me remember” | Recent calls with Mira's one-line summary |
| Mira steps in on “I forget…”, “who is this?”, or a long pause after a question | Switches: Mira listens / remembers / speaks, language |
| Call ended: “That was Ram. I'll remember: …” | Family code to link the elder's phone |
| Fallback: a normal `tel:` call when the person isn't on Anchor | |

### How Mira works

- **Who's calling:** templates from what the family wrote, spoken with ILMU's
  Malaysian TTS (`ilmu-tts-v2.1`), cached so each line is only paid for once.
  Falls back to the browser's own voice.
- **Listening:** each side of the call is recorded in ~7 s chunks; silent
  chunks are skipped, the rest go to ILMU speech to text (`ilmu-asr-v4.2`,
  English, Bahasa Malaysia and Mandarin with code-switching). Audio is never
  stored. Falls back to the browser's speech recognition.
- **Help when stuck:** stuck phrases (EN/BM), a long silence after a question,
  or the help button send the recent transcript plus the family's notes to
  `ilmu-mini-v3.3`, which writes one short whisper (≤ 22 words, facts only).
  Offline fallback: best-matching talking point or memory.
- **Memory:** after the call `ilmu-mini-v3.3` writes a family summary, one
  sentence Mira can say next time, and ideas for next time.
- **Consent:** Mira only listens when the family switch is on *and* the elder
  agreed on their phone at setup. The caller sees “Mira is listening to help”.

## Architecture

```
React PWA (Vite)  ──  WebRTC audio/video  ──  React PWA (family)
     │  Supabase Realtime: call signalling + presence
     │  Supabase Postgres: households, people, calls, memories
     └─ /api (Vercel functions) ── ILMU API (chat, ASR, TTS); key stays server-side
```

- Row-level security scopes every row to a household by the `x-household`
  request header (the 8-character family code).
- Without Supabase configured the app still runs end to end in one browser
  (localStorage + BroadcastChannel between tabs). The demo family always does.
- `/api` has a soft daily request limit (`ILMU_DAILY_LIMIT`), and the hard
  limit is the prepaid ILMU credit (no auto top-up).

## Run locally

```bash
npm install
cp .env.example .env   # optional: fill Supabase + ILMU values
npm run dev            # http://localhost:5173 (the /api functions run inside Vite)
```

## Deploy (free)

1. **Supabase** (free tier): create a project, run `supabase/schema.sql` in the
   SQL editor.
2. **Vercel** (Hobby): import this repo (framework: Vite) and set
   `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `ILMU_API_KEY`, and for
   closed-app ringing `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`
   (`npx web-push generate-vapid-keys`).
   Or **Netlify** (free): import the repo (build settings come from
   `netlify.toml`) and set the same three variables. `netlify/functions/api.mts`
   runs the same `/api` handlers.
3. Optional TURN server for strict mobile networks: `VITE_TURN_URL`,
   `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL`.

## Known limits

- Closed-app ringing uses Web Push: the phone shows a persistent “Ram is
  calling” notification (with vibration), and tapping it opens Anchor, which
  connects the call. It is a notification, not a full-screen phone ring: the
  web cannot take over the lock screen. It needs `VAPID_PUBLIC_KEY` and
  `VAPID_PRIVATE_KEY` on the server and one tap on “Turn on ringing” on the
  elder's phone.
- Without a TURN server, some mobile networks can't connect peer to peer.

## Credits and third-party components

- Built with **ILMUcode**; Mira runs on the **ILMU API** by YTL AI Labs.
- [React](https://react.dev) (MIT), [React Router](https://reactrouter.com) (MIT),
  [Vite](https://vitejs.dev) (MIT), [TypeScript](https://www.typescriptlang.org) (Apache-2.0),
  [supabase-js](https://github.com/supabase/supabase-js) (MIT), Supabase (hosting),
  Vercel (hosting).
- [Atkinson Hyperlegible](https://brailleinstitute.org/freefont) font by the
  Braille Institute (SIL Open Font License), via Google Fonts.
- Google public STUN servers for WebRTC.
- Mira's face, the app icon and the ringtone are original to this project.
- The demo is Ram and his grandfather Ajju, shown with their agreement. The other
  demo people (Asha, Mr Joshi, Dr Mehta) are placeholders. In `/demo`, Ram and Ajju's
  lines are spoken with ILMU's voices (the browser's voices if ILMU is off).
