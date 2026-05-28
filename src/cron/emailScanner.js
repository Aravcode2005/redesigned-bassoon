const cron = require('node-cron');
const Candidate = require('../models/Candidate');
const ProcessedEmail = require('../models/ProcessedEmail');
const { getUnreadEmails, getMessage, sendEmail, markAsRead } = require('../services/gmailService');

const SCREENING_MESSAGE = `
Please share the below details:
 1. Full Name:
 2. Current Location:
 3. Visa Status:
 4. When did you come to the US?:
 5. Are you looking for marketing services?:
`;

const SYSTEM_SENDER_PATTERNS = [
  'no-reply',
  'noreply',
  'mailer-daemon',
  'postmaster',
  'google',
  'pinterest',
  'groww',
  'unstop',
  'naukri',
  'linkedin',
  'notifications'
];

const APPLICATION_KEYWORDS = [
  'resume',
  'application',
  'applying',
  'apply',
  'job',
  'developer',
  'engineer',
  'experience',
  'internship',
  'portfolio',
  'cv',
  'position',
  'opportunity',
  'candidate',
  'skills'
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
    console.log('Email scanner already running');
    return;
  }

  isRunning = true;

  try {
    console.log('Scanning inbox...');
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
        const subject = headers.find(h => h.name === 'Subject')?.value || '';

        if (!rawFrom) {
          await markAsRead(email.id);
          await ProcessedEmail.create({ messageId: email.id });
          continue;
        }

        const emailMatch = rawFrom.match(/<(.+?)>/);
        const from = emailMatch ? emailMatch[1].trim() : rawFrom.trim();

        console.log('Checking:', from);

        const isSystemSender =
          SYSTEM_SENDER_PATTERNS.some(p => from.toLowerCase().includes(p)) ||
          from === process.env.EMAIL_USER;

        if (isSystemSender) {
          await markAsRead(email.id);
          await ProcessedEmail.create({ messageId: email.id });
          console.log('Skipped system email');
          continue;
        }

        const body = extractBody(msg.payload) || msg.snippet || '';
        const lowerSubject = subject.toLowerCase();
        const lowerBody = body.toLowerCase();

        const looksLikeApplication = APPLICATION_KEYWORDS.some(
          kw => lowerSubject.includes(kw) || lowerBody.includes(kw)
        );

        if (!looksLikeApplication) {
          console.log('Not a job application');
          await markAsRead(email.id);
          await ProcessedEmail.create({ messageId: email.id });
          continue;
        }

        const existing = await Candidate.findOne({ threadId: msg.threadId });
        if (existing) {
          await markAsRead(email.id);
          await ProcessedEmail.create({ messageId: email.id });
          continue;
        }

        await sendEmail(from, 'Candidate Screening', SCREENING_MESSAGE);
        await Candidate.create({ email: from, stage: 'SCREENING_SENT', threadId: msg.threadId });
        await markAsRead(email.id);
        await ProcessedEmail.create({ messageId: email.id });
        console.log('Screening sent:', from);
      } catch (error) {
        console.log('Scanner item failed:', error.message);
      }
    }
  } catch (err) {
    console.log('Scanner failed:', err.message);
  } finally {
    isRunning = false;
  }
});