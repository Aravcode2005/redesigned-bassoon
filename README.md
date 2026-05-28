# RecruiterOS

> A fully automated recruiting pipeline that handles candidate outreach — from the moment a resume lands in your inbox to the moment a qualified candidate receives an interview booking link — with zero manual effort.

---

## Table of Contents

- [What It Does](#what-it-does)
- [How It Works](#how-it-works)
- [Project Structure](#project-structure)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Environment Setup](#environment-setup)
- [Google OAuth Setup](#google-oauth-setup)
- [Running the App](#running-the-app)
- [The Full Candidate Journey](#the-full-candidate-journey)
- [Qualification Logic](#qualification-logic)
- [AI Parsing](#ai-parsing)
- [Modules In Detail](#modules-in-detail)
- [Database Models](#database-models)
- [Candidate Stages](#candidate-stages)
- [Troubleshooting](#troubleshooting)

---

## What It Does

RecruiterOS watches your Gmail inbox on a 2-minute loop. When a job application arrives, it automatically sends a screening questionnaire. When the candidate replies, it parses their answers using OpenAI (or a built-in fallback parser), evaluates their eligibility, and either sends them a booking link or quietly rejects them — all without a human touching anything.

```
Candidate emails resume
        ↓
RecruiterOS detects it
        ↓
Sends screening questionnaire
        ↓
Candidate replies with details
        ↓
AI parses the reply
        ↓
Qualification check
        ↓
 ┌──────────────────┐
 │                  │
Qualified        Not Qualified
 │                  │
Booking link     Rejected
sent             (no email)
```

---

## How It Works

RecruiterOS runs as a Node.js/Express server with two background cron jobs that fire every 2 minutes. All state is stored in MongoDB so nothing is lost between runs and no email is ever processed twice.

| Job | What it does |
|---|---|
| `emailScanner` | Detects new job applications and sends screening emails |
| `replyProcessor` | Reads candidate replies, parses them, and sends booking links or rejects |

---

## Project Structure

```
RecruiterOS/
├── src/
│   ├── server.js                     # Express server + cron bootstrap
│   ├── cron/
│   │   ├── emailScanner.js           # Detects applications, sends screening
│   │   └── replyProcessor.js         # Parses replies, qualifies candidates
│   ├── services/
│   │   ├── gmailService.js           # Gmail + Calendar API helpers
│   │   ├── aiService.js              # OpenAI parser + heuristic fallback
│   │   └── qualificationService.js   # Eligibility logic
│   └── models/
│       ├── Candidate.js              # Candidate schema
│       └── ProcessedEmail.js         # Tracks processed message IDs
├── config/
│   ├── db.js                         # MongoDB connection
│   └── google.js                     # Google OAuth2 client
├── generateToken.js                  # One-time OAuth token generator
├── credentials.json                  # Google OAuth credentials (local)
├── token.json                        # OAuth tokens (local, generated)
└── .env                              # Environment variables
```

---

## Prerequisites

Before running RecruiterOS you need:

- **Node.js 18+**
- **MongoDB** — a local instance or a MongoDB Atlas connection string
- **Google Cloud project** with the Gmail API and Calendar API enabled
- **OAuth 2.0 credentials** downloaded from Google Cloud Console
- **OpenAI API key** *(optional — a fallback parser runs automatically if not set)*

---

## Installation

```bash
git clone https://github.com/Aravcode2005/RecruiterOS.git
cd RecruiterOS
npm install
```

---

## Environment Setup

Copy `.env.example` to `.env` and fill in your values:

```bash
cp .env.example .env
```

| Variable | Required | Description |
|---|---|---|
| `PORT` | Yes | HTTP port for the Express server (default `3001`) |
| `MONGO_URI` | Yes | MongoDB connection string |
| `EMAIL_USER` | Yes | Gmail address used as the sender for all outgoing emails |
| `BOOKING_LINK` | Yes | URL sent to qualified candidates to book their interview slot |
| `CLIENT_ID` | No* | Google OAuth client ID |
| `CLIENT_SECRET` | No* | Google OAuth client secret |
| `REDIRECT_URI` | No* | Google OAuth redirect URI |
| `REFRESH_TOKEN` | No* | Google OAuth refresh token |
| `OPENAI_API_KEY` | No | OpenAI key — enables AI reply parsing. Falls back to heuristics if absent |
| `INTERVIEW_ATTENDEES` | No | Comma-separated emails added to every Google Calendar interview invite |
| `CALENDAR_TIMEZONE` | No | Timezone for calendar events (default `America/Chicago`) |

*Not required if using local `credentials.json` + `token.json` files.

---

## Google OAuth Setup

RecruiterOS needs access to your Gmail and Google Calendar. It supports two auth methods — use whichever fits your setup.

### Method 1 — Local files (recommended for development)

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a project and enable the **Gmail API** and **Google Calendar API**
3. Create **OAuth 2.0 credentials** (Desktop app type)
4. Download the credentials file and save it as `credentials.json` in the project root
5. Run the token generator:

```bash
node generateToken.js
```

6. Open the printed URL in your browser, sign in with the Gmail account, and paste the authorization code back into the terminal
7. `token.json` will be created automatically in the project root

### Method 2 — Environment variables (for production / hosted deployments)

If `credentials.json` and `token.json` are not present, RecruiterOS falls back to these `.env` variables:

```
CLIENT_ID=your-google-client-id
CLIENT_SECRET=your-google-client-secret
REDIRECT_URI=http://localhost
REFRESH_TOKEN=your-google-refresh-token
```

> **Note:** If `credentials.json` exists but `token.json` is missing, the app will warn you at startup and fall back to environment variables automatically.

---

## Running the App

```bash
node src/server.js
```

The server:
1. Connects to MongoDB
2. Starts both cron jobs
3. Listens on the configured port (falls back to `3002` if `3001` is in use)

You should see:

```
Connected to the database
Server running on http://localhost:3001
Scanning inbox...
Checking candidate replies...
```

The single HTTP route `GET /` returns `RecruiterOS Running` as a health check.

---

## The Full Candidate Journey

### Step 1 — Application arrives

A candidate emails their resume to your Gmail inbox. The subject or body contains words like `resume`, `developer`, `applying`, `experience`, etc.

### Step 2 — Email Scanner detects it

Every 2 minutes the scanner:
- Fetches all unread inbox messages
- Skips anything from system senders (`no-reply`, `mailer-daemon`, `google`, `linkedin`, `naukri`, etc.)
- Checks if the message looks like a job application
- Skips the thread if a `Candidate` record already exists for it (prevents duplicate screening emails)
- Sends the screening questionnaire and creates a `Candidate` record at stage `SCREENING_SENT`
- Marks the email as read and records its ID in `ProcessedEmail` so it is never touched again

**Screening questionnaire sent to the candidate:**
```
Please share the below details:
 1. Full Name:
 2. Current Location:
 3. Visa Status:
 4. When did you come to the US?:
 5. Are you looking for marketing services?:
```

### Step 3 — Candidate replies

The candidate replies to the screening email with their answers.

### Step 4 — Reply Processor handles it

Every 2 minutes the reply processor:
- Fetches unread inbox messages
- Skips system senders and emails from unknown addresses (anyone not in the DB at stage `SCREENING_SENT`)
- Checks if the reply contains screening-related keywords (`visa`, `opt`, `location`, `marketing`, `arrival`, etc.)
- Passes the reply body to the AI parser
- If critical fields (`location`, `visa_status`) are missing → marks candidate `NEEDS_REVIEW`
- Runs the qualification check on the parsed data
- Sends a booking link or rejects the candidate
- Records the message ID in `ProcessedEmail`

### Step 5 — Outcome

**Qualified candidate receives:**
```
Thanks for your details.

Kindly book your slot so we can discuss further opportunities.

https://your-booking-link.example.com
```

**Rejected candidates** receive no email. Their stage is updated to `REJECTED` in the database.

---

## Qualification Logic

A candidate qualifies only if **all three** conditions are met:

| Condition | Rule |
|---|---|
| **Visa status** | Must include `opt`, `stem`, or `cpt` |
| **Location** | Must NOT be: India, Pakistan, Bangladesh, Nepal, Sri Lanka, or Remote India |
| **Marketing services** | Must answer `yes` |

If any condition fails, the candidate is marked `REJECTED`.

---

## AI Parsing

When a candidate reply comes in, RecruiterOS needs to extract five structured fields from free-form email text.

### With OpenAI (recommended)

If `OPENAI_API_KEY` is set, the reply is sent to `gpt-3.5-turbo` with a strict prompt that returns raw JSON:

```json
{
  "full_name": "John Smith",
  "location": "Dallas, TX",
  "visa_status": "STEM-OPT",
  "arrival_date": "January 2023",
  "marketing_services": "yes"
}
```

Visa statuses are normalised automatically:
- `stem opt` → `STEM-OPT`
- `f1 opt` → `F1-OPT`
- `initial opt` → `INITIAL-OPT`
- `cpt` → `CPT`

Long replies are trimmed to 12,000 characters before being sent. Quoted/forwarded text is stripped so the AI only sees the candidate's actual answer.

### Without OpenAI (fallback heuristic parser)

If no API key is configured, a regex-based parser extracts the same fields by scanning for label patterns (`Full Name:`, `Location:`, `Visa Status:`, etc.) and known visa keywords.

The fallback is less accurate on badly formatted replies but requires no external API.

---

## Modules In Detail

### `config/db.js`
Exports an async `connectDB()` function. The server awaits it before loading any cron jobs, guaranteeing the database is ready before any email is processed. Calls `process.exit(1)` on connection failure so the app never starts in a broken state.

### `config/google.js`
Builds the Google OAuth2 client. Prefers local `credentials.json` + `token.json` if present, falls back to environment variables. Logs a clear warning if `credentials.json` exists but `token.json` is missing, and falls through to env vars rather than creating an unauthenticated client.

### `src/services/gmailService.js`
All Gmail and Calendar interactions:
- `getUnreadEmails()` — fetches up to 50 unread inbox messages, excluding spam, trash, sent, and common automated senders
- `getMessage(id)` — retrieves the full message payload
- `sendEmail(to, subject, body)` — sends a plain-text email via the Gmail API. Throws a clear error if `EMAIL_USER` is not set
- `markAsRead(id)` — removes the `UNREAD` label only (does not archive)
- `createInterview(candidate)` — creates a Google Meet event scheduled 24 hours from now, with attendees pulled from `INTERVIEW_ATTENDEES` in `.env`

### `src/services/aiService.js`
Handles reply parsing. Strips quoted/forwarded sections before sending to OpenAI. Falls back to the heuristic parser if OpenAI is unavailable or returns an unparseable response.

### `src/services/qualificationService.js`
Pure function — takes parsed candidate data, applies the three qualification rules, logs each check to the console, and returns `true` or `false`.

### `src/cron/emailScanner.js`
Runs every 2 minutes. Checks `ProcessedEmail` before touching any message. Skips system senders and non-application emails. Creates one `Candidate` record per thread.

### `src/cron/replyProcessor.js`
Runs every 2 minutes. Only acts on emails from candidates already at stage `SCREENING_SENT`. Parses replies, qualifies, and routes to booking or rejection.

---

## Database Models

### `Candidate`

| Field | Type | Description |
|---|---|---|
| `name` | String | Candidate's full name (populated after reply) |
| `email` | String | Candidate's email address |
| `location` | String | Current location from screening reply |
| `visaStatus` | String | Visa status from screening reply |
| `usArrivalDate` | String | US arrival date from screening reply |
| `qualified` | Boolean | Whether the candidate passed qualification |
| `stage` | String | Current pipeline stage (see below) |
| `threadId` | String | Gmail thread ID — prevents duplicate screening |
| `createdAt` | Date | Timestamp of first detection |

### `ProcessedEmail`

| Field | Type | Description |
|---|---|---|
| `messageId` | String | Gmail message ID (unique) |
| `processedAt` | Date | When it was processed |

This collection is the single source of truth for "have we seen this email before." Even if `markAsRead` fails, the message ID is recorded here so it is never reprocessed on the next run.

---

## Candidate Stages

```
SCREENING_SENT   →   NEEDS_REVIEW
                 →   BOOKING_SENT
                 →   REJECTED
```

| Stage | Meaning |
|---|---|
| `SCREENING_SENT` | Application detected, screening questionnaire sent |
| `NEEDS_REVIEW` | Reply received but critical fields could not be parsed |
| `BOOKING_SENT` | Candidate qualified, booking link sent |
| `REJECTED` | Candidate did not meet qualification criteria |

---

## Troubleshooting

**Server won't start**
Check that `MONGO_URI` is correct and your MongoDB instance is reachable. The app will log the connection error and exit with code 1.

**Gmail API errors**
Verify your Google credentials. If `token.json` is expired or missing, re-run `node generateToken.js`.

**Emails are being reprocessed**
Check the `ProcessedEmail` collection in MongoDB. If it's empty, the model may not be saving correctly — look for errors in the console output from the cron jobs.

**Candidates not being detected**
The email body or subject must contain at least one application keyword. Check the console for `Not a job application` logs.

**Replies not being processed**
The sender must match a `Candidate` record at stage `SCREENING_SENT`. Check for `Skipping non-screening reply` in the logs — this means the reply didn't contain any recognised screening keywords.

**OpenAI parsing failing**
If `OPENAI_API_KEY` is invalid or the API is down, the fallback heuristic parser runs automatically. Check for `Using fallback heuristic parser` in the logs. The heuristic parser works best when candidates use the labeled format from the screening questionnaire.

**`EMAIL_USER` error on send**
Add `EMAIL_USER=your-gmail@gmail.com` to your `.env`. This must be the same Gmail account the OAuth credentials belong to.
