const cron = require('node-cron');
const Candidate = require('../models/Candidate');
const ProcessedEmail = require('../models/ProcessedEmail');
const { getUnreadEmails, getMessage, sendEmail, markAsRead } = require('../services/gmailService');
const parseCandidateReply = require('../services/aiService');
const qualifies = require('../services/qualificationService');

const BOOKING_LINK = process.env.BOOKING_LINK;

const SYSTEM_SENDER_PATTERNS = [
  'no-reply',
  'noreply',
  'mailer-daemon',
  'postmaster',
  'google',
  'pinterest',
  'groww',
  'linkedin',
  'naukri',
  'codingninjas',
  'wps',
  'notifications'
];

const SCREENING_REPLY_KEYWORDS = [
  'visa',
  'opt',
  'cpt',
  'stem',
  'f1',
  'h1b',
  'h-1b',
  'green card',
  'citizen',
  'location',
  'state',
  'city',
  'marketing',
  'arrival',
  'came to',
  'full name',
  'name:',
  'looking for'
];

let isRunning = false;

function decodeBodyData(data) {
  if (!data) return '';
  const base64 = data.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(base64, 'base64').toString('utf8');
}

function extractBody(payload) {
  if (!payload) return '';
  if (payload.body?.data) return decodeBodyData(payload.body.data);
  if (payload.parts) {
    for (const part of payload.parts) {
      if (part.mimeType === 'text/plain') {
        const text = extractBody(part);
        if (text) return text;
      }
    }
    for (const part of payload.parts) {
      const text = extractBody(part);
      if (text) return text;
    }
  }
  return '';
}

cron.schedule('*/2 * * * *', async () => {
  if (isRunning) {
    console.log('Reply processor already running');
    return;
  }

  isRunning = true;

  try {
    console.log('Checking candidate replies...');
    const emails = await getUnreadEmails();
    console.log('Emails found:', emails.length);

    for (const email of emails) {
      if (!email?.id) continue;

      const alreadyProcessed = await ProcessedEmail.exists({ messageId: email.id });
      if (alreadyProcessed) {
        console.log('Skipping already processed email:', email.id);
        continue;
      }

      try {
        const msg = await getMessage(email.id);
        const headers = msg.payload.headers;

        const rawFrom = headers.find(h => h.name === 'From')?.value;

        if (!rawFrom) {
          await markAsRead(email.id);
          await ProcessedEmail.create({ messageId: email.id });
          continue;
        }

        const emailMatch = rawFrom.match(/<(.+?)>/);
        const from = emailMatch ? emailMatch[1].trim() : rawFrom.trim();

        console.log('Processing:', from);

        const isSystemMail =
          SYSTEM_SENDER_PATTERNS.some(p => from.toLowerCase().includes(p)) ||
          from === process.env.EMAIL_USER;

        if (isSystemMail) {
          console.log('Skipped system email');
          await markAsRead(email.id);
          await ProcessedEmail.create({ messageId: email.id });
          continue;
        }

        const existingCandidate = await Candidate.findOne({ email: from, stage: 'SCREENING_SENT' });

        if (!existingCandidate) {
          await markAsRead(email.id);
          await ProcessedEmail.create({ messageId: email.id });
          continue;
        }

        const body = extractBody(msg.payload) || msg.snippet || '';
        const lowerBody = body.toLowerCase();

        const looksLikeScreeningReply = SCREENING_REPLY_KEYWORDS.some(kw =>
          lowerBody.includes(kw)
        );

        if (!looksLikeScreeningReply) {
          console.log('Skipping non-screening reply');
          await markAsRead(email.id);
          await ProcessedEmail.create({ messageId: email.id });
          continue;
        }

        const parsed = await parseCandidateReply(body);
        console.log('Parsed Candidate:', parsed);

        const missingCriticalFields = !parsed.location || !parsed.visa_status;

        if (missingCriticalFields) {
          existingCandidate.stage = 'NEEDS_REVIEW';
          await existingCandidate.save();
          console.log('Needs manual review:', from);
          await markAsRead(email.id);
          await ProcessedEmail.create({ messageId: email.id });
          continue;
        }

        const qualified = qualifies(parsed);

        if (qualified) {
          await sendEmail(
            from,
            'Interview Booking',
            `Thanks for your details.\n\nKindly book your slot so we can discuss further opportunities.\n\n${BOOKING_LINK}\n`
          );

          existingCandidate.name = parsed.full_name || existingCandidate.name;
          existingCandidate.location = parsed.location;
          existingCandidate.visaStatus = parsed.visa_status;
          existingCandidate.usArrivalDate = parsed.arrival_date;
          existingCandidate.qualified = true;
          existingCandidate.stage = 'BOOKING_SENT';
          await existingCandidate.save();
          console.log('Booking link sent:', from);
        } else {
          existingCandidate.name = parsed.full_name || existingCandidate.name;
          existingCandidate.location = parsed.location;
          existingCandidate.visaStatus = parsed.visa_status;
          existingCandidate.qualified = false;
          existingCandidate.stage = 'REJECTED';
          await existingCandidate.save();
          console.log('Candidate rejected:', from);
        }

        await markAsRead(email.id);
        await ProcessedEmail.create({ messageId: email.id });
      } catch (err) {
        console.log('Reply processor failed:', err.message);
        try {
          await markAsRead(email.id);
        } catch {}
      }
    }
  } catch (err) {
    console.log('Reply cron failed:', err.message);
  } finally {
    isRunning = false;
  }
});