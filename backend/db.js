const mysql = require('mysql2');

const positiveInt = (value, fallback, max) => {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 1 && n <= max ? n : fallback;
};
const pool = mysql.createPool({
  host: process.env.MYSQLHOST || process.env.DB_HOST || 'localhost',
  port: Number(process.env.MYSQLPORT || process.env.DB_PORT) || 3306,
  user: process.env.MYSQLUSER || process.env.DB_USER || 'root',
  password: process.env.MYSQLPASSWORD || process.env.DB_PASSWORD,
  database: process.env.MYSQLDATABASE || process.env.DB_NAME || 'railway',
  timezone: '+08:00',
  dateStrings: true,
  waitForConnections: true,
  connectionLimit: positiveInt(process.env.DB_CONNECTION_LIMIT, 10, 50),
  queueLimit: positiveInt(process.env.DB_QUEUE_LIMIT, 100, 1000),
  connectTimeout: 10000,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000 
});

// Throttled diagnostic only. Never log SQL or user data.
let lastQueueWarning = 0;
pool.on('enqueue', () => {
  const now = Date.now();
  if (now - lastQueueWarning >= 30000) {
    lastQueueWarning = now;
    console.warn('[DB] All pool connections are busy; a request is queued.');
  }
});

module.exports = pool;