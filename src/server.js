require('dotenv').config();
const express = require('express');
const cors = require('cors');
const connectDB = require('../config/db');

const app = express();
app.use(cors());
app.use(express.json());

app.get('/', (req, res) => {
  res.send('RecruiterOS Running');
});

async function startServer() {
  await connectDB();

  require('./cron/emailScanner');
  require('./cron/replyProcessor');

  let port = parseInt(process.env.PORT, 10) || 3001;

  const listen = (portToUse) =>
    new Promise((resolve, reject) => {
      const server = app.listen(portToUse, () => resolve(server));
      server.on('error', reject);
    });

  try {
    await listen(port);
    console.log(`Server running on http://localhost:${port}`);
  } catch (err) {
    if (err.code === 'EADDRINUSE') {
      const fallbackPort = port === 3001 ? 3002 : 3001;
      console.log(`Port ${port} is already in use. Trying fallback port ${fallbackPort}...`);
      await listen(fallbackPort);
      console.log(`Server running on http://localhost:${fallbackPort}`);
    } else {
      throw err;
    }
  }
}

startServer();