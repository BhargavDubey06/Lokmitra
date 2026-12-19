# LokMitra

LokMitra is a WhatsApp bot that lets people in Mumbai and Pune report civic problems like potholes, water cuts, garbage or broken streetlights. We built it for the PS15 hackathon.

You just message the bot in English, Marathi or Hindi. Send a few words, a photo, or both. The bot figures out what the problem is, where it is, how urgent it is, and which department should fix it. Then it sends the complaint to the right officer and keeps you posted until it's done.

![Simulator](docs/simulator.png)

## What it does

- Works out the type of problem from your message and photo.
- Finds the location from a WhatsApp pin or a place name you type, and matches it to the BMC or PMC ward.
- Gives each complaint a priority from P1 (most urgent) to P4.
- Sends it to the right department and officer. For example, potholes go to BMC or PMC, highways go to PWD, and power cuts in Pune go to MSEDCL.
- Tells you when the officer starts work and when it's fixed. You can rate the fix or reopen the complaint.
- If nobody acts in time, it escalates to a senior officer.
- If ten people report the same pothole, it stays one complaint with ten reports instead of ten separate ones.
- Sends a copy of every complaint to CPGRAMS (this part is a mock for the demo).

All the complaints, names and reference numbers you see in the demo are made up.

![Officer dashboard](docs/dashboard.png)

## Try it on your laptop

You need Node.js 20 or newer. No accounts needed.

```bash
npm install
npm start
```

Then open http://localhost:3000. You'll see two phones side by side, one for a citizen and one for an officer, plus the officer dashboard. This runs the same bot that works on real WhatsApp, so it's the safest thing to show on stage.

To run the tests: `npm test`

### Turning on AI

Copy `.env.example` to `.env` and add your `ANTHROPIC_API_KEY`. The bot will then use Claude to read the message and photo and decide the category, urgency and a short summary. If there's no key, or the AI call fails, the bot uses simple keyword rules instead, so the demo still works.

## Connecting real WhatsApp

WhatsApp needs a public web address to send messages to. On your laptop, run `npx ngrok http 3000` and put the address it gives you in `PUBLIC_URL` in your `.env` file.

### Easiest way: Twilio Sandbox (about 10 minutes)

1. Make a free Twilio account and open Messaging, then Try it out, then Send a WhatsApp message.
2. From each phone you'll use, send the join code Twilio shows you to +1 415 523 8886.
3. In the sandbox settings, set "When a message comes in" to `https://<your-address>/webhook/twilio`.
4. Add `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `PUBLIC_URL` to `.env` and restart.
5. Put the officer's phone number in `OFFICER_PHONES`.

With Twilio, menus show up as numbered lists and people reply with a number.

### With proper buttons: Meta WhatsApp Cloud API

1. Go to developers.facebook.com, make an app and add WhatsApp to it. Note down the phone number ID and the temporary access token, and add your phones as test numbers.
2. Set the webhook to `https://<your-address>/webhook/meta`, use your `META_VERIFY_TOKEN`, and subscribe to "messages".
3. Add `META_ACCESS_TOKEN`, `META_PHONE_NUMBER_ID`, `META_VERIFY_TOKEN`, `META_APP_SECRET` and `PUBLIC_URL` to `.env` and restart.

One thing to know: WhatsApp only lets a business message someone freely for 24 hours after that person's last message. In a real launch, later updates would need approved message templates. For the hackathon this doesn't matter.

## How a chat goes

A citizen says "hi" and picks "File a complaint". The bot asks for the city, the type of problem, a description, a photo and the location. It shows a summary with the ward, priority, department and deadline. Once they confirm, they get a ticket number like LM-M-1016 and the officer is alerted right away.

You can also skip the menu and just send a sentence or a photo. The bot picks out what it can and only asks for what's missing.

To check on a complaint, send the ticket number at any time.

Officers get each new complaint on WhatsApp with buttons to start work or mark it resolved. They can also use the dashboard at `/dashboard.html`, which shows the queue, the map, why each complaint got its priority, and the full history.

## How priority works

Each complaint gets a score out of 100. It goes up with how serious the problem is, whether it's a safety risk, whether it's near a school, hospital or station, how many people it affects, and how many times it's been reported.

| Priority | Score | Deadline |
|---|---|---|
| P1 | 70 or more | 24 hours |
| P2 | 50 to 69 | 3 days |
| P3 | 30 to 49 | 7 days |
| P4 | below 30 | 15 days |

If the deadline passes, the complaint goes to the ward's Assistant Commissioner, and later to the zone's Deputy Commissioner. The citizen is told each time.

Tip for the demo: set `SLA_HOUR_MS=10000` so one hour lasts 10 seconds and you can show an escalation live.

## Where things are

- `src/core/` has the bot's logic, ward and department data, translations and the keyword rules.
- `src/server/` has the web server, the AI code and the Twilio and Meta connections.
- `public/` has the simulator and dashboard pages.
- `scripts/test-flow.mjs` is the test.

Complaints are saved in `data/db.json`. Delete it, or press Reset demo, to start fresh.

## What's not done yet

- Ward matching uses the nearest ward office, not the real ward boundaries.
- Officer names are placeholders.
- The CPGRAMS link is a mock. A real one needs approval from DARPG or the state nodal officer.
- Data is stored in a simple file. A real launch would need a proper database.
- Voice notes don't work yet. That's next.

## Licence and credits

The code is under the MIT licence (see [LICENSE](LICENSE)). It was built for the PS15 hackathon in December 2026 with help from AI.

It uses Express, Zod and the Anthropic SDK, all MIT licensed, and the Inter and Noto Sans Devanagari fonts from Google Fonts.

WhatsApp is a trademark of Meta. LokMitra is an independent project and isn't connected to Meta, CPGRAMS, DARPG, BMC or PMC, or to the Lok Mitra Kendra centres in Himachal Pradesh.
