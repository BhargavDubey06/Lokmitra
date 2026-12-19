# LokMitra: WhatsApp complaint bot for BMC and PMC

A working WhatsApp bot for PS15. Citizens file civic complaints in English, Marathi or Hindi, with text, a photo, or both. The platform then:

- works out the **category** (citizen's choice, checked by AI against the text and photo),
- finds the **location** from a shared WhatsApp pin or a typed area or landmark, and maps it to the **BMC / PMC ward**,
- scores the **priority** (P1 to P4) from severity, safety hazards, nearby schools, hospitals and stations, people affected, and repeat reports,
- **assigns** the complaint to the right **agency and officer**:
  - Roads: BMC / PMC, or PWD for highways and flyovers
  - Water supply, sanitation (drains, sewage, public health), waste: BMC / PMC
  - Electricity: Mumbai streetlights → BMC; Mumbai power supply → BEST (island city), Adani Electricity (western suburbs), Tata Power (eastern suburbs, demo mapping); Pune → MSEDCL
- **tracks resolution**: officer updates go to the citizen on WhatsApp, SLA timers auto-escalate overdue complaints, and the citizen rates the fix or reopens it,
- merges **duplicates** (same ward and issue, or pins within 150 m) so one pothole is one ticket with +N reports,
- mirrors every change to a **CPGRAMS adapter** (mocked, same payload as the web demo).

Ticket IDs start with LM-M- (Mumbai) and LM-P- (Pune). All complaints, people, officer names and CPGRAMS reference numbers in the demo are sample data and made up.

![Simulator](docs/simulator.png)

![Admin dashboard](docs/dashboard.png)

## Run it (2 minutes, no accounts needed)

```bash
npm install
npm start
```

Open **http://localhost:3000**. You get a two-phone simulator (citizen and ward officer) next to the live officer dashboard. It is the same bot engine that runs on real WhatsApp, so it is the safest thing to demo on stage.

`npm test` runs the full conversation test (filing, Marathi auto-detect, duplicate merge, location pin, officer start and resolve, rating, reopen, SLA escalation, reassign, language switch).

### Turn on AI

Add `ANTHROPIC_API_KEY=...` to `.env` (copy `.env.example`). Triage then uses Claude (`claude-opus-5-5` by default, `CLAUDE_MODEL` to change) with structured JSON output and photo understanding: translation to English, category check, sub-category, severity, hazards, nearby sites, scope, landmark extraction, a one-line summary and a suggested first action for the field team. Without a key, or if a call fails, the bot falls back to the offline multilingual keyword engine, so the demo never breaks.

## Connect real WhatsApp

You need a public HTTPS URL for the webhook. Locally: `npx ngrok http 3000` and put the URL in `PUBLIC_URL`.

### Option A: Twilio WhatsApp Sandbox (fastest, about 10 minutes)
1. Create a free Twilio account. Open **Messaging → Try it out → Send a WhatsApp message**.
2. From each demo phone, send the sandbox join code (e.g. `join <two-words>`) to +1 415 523 8886.
3. In Sandbox settings, set **When a message comes in** to `https://<your-url>/webhook/twilio` (POST).
4. Put `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `PUBLIC_URL` in `.env` and restart.
5. Add the officer's phone (also joined to the sandbox) to `OFFICER_PHONES`.

Twilio shows menus as numbered lists; citizens reply with the number.

### Option B: WhatsApp Business Cloud API (Meta, native buttons and lists)
1. At developers.facebook.com create an app, add the **WhatsApp** product, and note the test **Phone number ID** and a **temporary access token**. Add your demo phones as test recipients.
2. Webhook URL: `https://<your-url>/webhook/meta`, verify token = `META_VERIFY_TOKEN`. Subscribe to the **messages** field.
3. Put `META_ACCESS_TOKEN`, `META_PHONE_NUMBER_ID`, `META_VERIFY_TOKEN`, `META_APP_SECRET` and `PUBLIC_URL` in `.env` and restart.

Menus become reply buttons (up to 3 options) or list messages (up to 10).

**WhatsApp rule to know:** a business can send free-form messages only within 24 hours of the citizen's last message. Status updates after that (resolved, escalated) need pre-approved **message templates** in production. The sandbox and test numbers are fine for the hackathon.

## How the conversation works

```
Citizen: hi                       → menu: File / Track / My complaints / Language
         File → City → Category (8 + "let AI decide")
              → Describe (text, or photo with caption)
              → Photo (or Skip)
              → Location (📍 pin, or typed area/landmark)
              → AI triage → confirmation card (category, ward, priority + why,
                department, officer, deadline) → Submit / Change category / Cancel
              → Ticket LM-M-1016 + CPGRAMS ref, officer alerted instantly
Shortcut: just send a sentence or a photo. The bot detects language, city and ward
          from the text and asks only for what is missing.
Track:    send "LM-M-1001" any time → status, officer, SLA countdown, timeline
Updates:  started → resolved (with closure photo) → rate 1-5 or "reopen"
```

**Officer on WhatsApp** (numbers in `OFFICER_PHONES`, or the simulator's officer phone): gets an alert for each new, escalated or reopened complaint with **Start work / Mark resolved / Details** buttons. `hi` shows the queue, `start LM-M-1001`, `resolve LM-M-1001` with a photo attached as proof.

**Officer dashboard** (`/dashboard.html`): live queue (past-SLA first, then AI score), KPIs, department load, complaint drawer with photo, map pin, "why this priority" breakdown, timeline, Start / Resolve (with closure photo) / Reassign, and the CPGRAMS payload.

## Priority and SLA

Score (max 100) = severity × 7 + 20 if a safety hazard + 15 if near a school, hospital or station + 0 to 15 for people affected + 5 per repeat report (max 15).
P1 ≥ 70 (24 h), P2 ≥ 50 (72 h), P3 ≥ 30 (7 days), P4 (15 days). Past the deadline the complaint escalates to the Assistant Commissioner of the ward (L1), and at +50 % to the Deputy Commissioner of the zone (L2); the citizen is told each time.

For a live escalation on stage set `SLA_HOUR_MS=10000` (one SLA hour = 10 seconds).

## Project layout

```
src/core/bot.js        conversation state machine, ticketing, duplicates, officer actions, SLA escalation
src/core/data.js       categories, BMC/PMC wards (+ approx. centroids), locality lookup, routing, officers, scoring
src/core/i18n.js       English / Marathi / Hindi strings
src/core/rules.js      offline multilingual triage
src/server/ai.js       Claude triage (vision + structured output) with fallback
src/server/channels/   twilio.js, meta.js (webhook parsing, signature checks, sending)
src/server/index.js    Express server, simulator API, dashboard API, CPGRAMS log
public/                simulator.html, dashboard.html, app.css
scripts/test-flow.mjs  end-to-end conversation test
```

Data is kept in `data/db.json` (delete it, or press **Reset demo**, to start over).

## Honest limits (say these if judges ask)

- Ward detection from a pin uses the nearest ward-office centroid. Production should use the official BMC/PMC ward boundary GeoJSON with a point-in-polygon check.
- Officer names in the directory are placeholders; the sample complaints are made up.
- CPGRAMS is a mock adapter; a live link needs DARPG / state nodal officer onboarding. Aaple Sarkar can plug into the same adapter.
- Storage is a JSON file; use Postgres or MongoDB for real volumes.
- Voice notes are not handled yet. The next step is speech-to-text on WhatsApp audio, feeding the same triage.

## Licence and credits

- LokMitra code: MIT licence, see [LICENSE](LICENSE). Built during the PS15 hackathon (Dec 2026) with AI assistance.
- Open-source packages, all under permissive licences (MIT, ISC, Apache-2.0, BSD-3-Clause, Unlicense): [Express](https://expressjs.com/) (MIT), [Zod](https://zod.dev/) (MIT), [Anthropic TypeScript SDK](https://github.com/anthropics/anthropic-sdk-typescript) (MIT). Run `npx license-checker --summary` for the full list.
- Fonts: Inter and Noto Sans Devanagari from Google Fonts (SIL Open Font License).
- WhatsApp is a trademark of Meta. LokMitra is an independent project and is not affiliated with Meta, CPGRAMS, DARPG, BMC or PMC.
- LokMitra is not related to the Lok Mitra Kendra service centres of Himachal Pradesh.
