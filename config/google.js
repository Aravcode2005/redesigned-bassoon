const { google } = require('googleapis');
const fs = require('fs');
const path = require('path');
let oauth2Client;
try {
  const credPath = path.resolve(process.cwd(), 'credentials.json');
  const tokenPath = path.resolve(process.cwd(), 'token.json');

  if (fs.existsSync(credPath)) {
    const credentials = JSON.parse(fs.readFileSync(credPath, 'utf8'));
    const c = credentials.installed || credentials.web || {};

    oauth2Client = new google.auth.OAuth2(
      c.client_id || process.env.CLIENT_ID,
      c.client_secret || process.env.CLIENT_SECRET,
      (c.redirect_uris && c.redirect_uris[0]) || process.env.REDIRECT_URI
    );

    if (fs.existsSync(tokenPath)) {
      const token = JSON.parse(fs.readFileSync(tokenPath, 'utf8'));
      oauth2Client.setCredentials(token);
      console.log('Google auth loaded from credentials.json + token.json');
    } else {
     
      console.warn(
        'WARNING: credentials.json found but token.json is missing. ' +
        'Run "node generateToken.js" to generate it. ' +
        'Falling back to environment variables.'
      );
      oauth2Client = null; // force fallback below
    }
  }
} catch (err) {
  console.error('Failed to load local Google credentials:', err.message);
  oauth2Client = null; 
}


if (!oauth2Client) {
  oauth2Client = new google.auth.OAuth2(
    process.env.CLIENT_ID,
    process.env.CLIENT_SECRET,
    process.env.REDIRECT_URI
  );

  if (process.env.REFRESH_TOKEN) {
    oauth2Client.setCredentials({ refresh_token: process.env.REFRESH_TOKEN });
    console.log('Google auth loaded from environment variables');
  } else {
    console.error(
      'ERROR: No Google credentials found. ' +
      'Provide credentials.json + token.json, or set REFRESH_TOKEN in .env.'
    );
  }
}

module.exports = oauth2Client;