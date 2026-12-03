// VitaePro Backend Server - MySQL Compatible
// Supports both SQLite (development) and MySQL (production)
// Run with: node server.js

require('dotenv').config();

const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const OpenAI = require('openai');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const nodemailer = require('nodemailer');

// Determine database type based on environment
const USE_MYSQL = process.env.NODE_ENV === 'production' || process.env.USE_MYSQL === 'true';

let db = null;
let dbType = 'none';

// Initialize database connection
async function initDatabase() {
  if (USE_MYSQL) {
    // MySQL for production (VentraIP)
    try {
      const mysql = require('mysql2/promise');
      const pool = mysql.createPool({
        host: process.env.MYSQL_HOST || 'localhost',
        port: parseInt(process.env.MYSQL_PORT || '3306'),
        user: process.env.MYSQL_USER,
        password: process.env.MYSQL_PASSWORD,
        database: process.env.MYSQL_DATABASE,
        timezone: 'Z',
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0
      });

      // Test connection
      const connection = await pool.getConnection();
      console.log('✅ MySQL connected successfully');
      connection.release();

      // Create tables
      await createMySQLTables(pool);
      
      db = pool;
      dbType = 'mysql';
    } catch (e) {
      console.error('❌ MySQL connection failed:', e.message);
      if (process.env.NODE_ENV === 'production') throw e;
      console.error('Falling back to JSON store');
      dbType = 'json';
    }
  } else {
    // SQLite for development
    try {
      const Database = require('better-sqlite3');
      const dataDir = path.join(__dirname, 'data');
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }
      const dbFile = path.join(dataDir, 'data.db');
      db = new Database(dbFile);
      console.log('✅ SQLite connected successfully');
      createSQLiteTables();
      dbType = 'sqlite';
    } catch (e) {
      console.warn('⚠️  SQLite not available, using JSON store');
      dbType = 'json';
    }
  }

  // JSON store fallback
  if (dbType === 'json') {
    initJSONStore();
  }

  console.log(`📊 Database type: ${dbType.toUpperCase()}`);
}

function isLegacyJobInfoNotes(notes) {
  if (!notes || typeof notes !== 'string') return false;
  try {
    const parsed = JSON.parse(notes);
    return parsed && typeof parsed === 'object' && (
      Object.prototype.hasOwnProperty.call(parsed, 'contactPerson') ||
      Object.prototype.hasOwnProperty.call(parsed, 'businessAddress') ||
      Object.prototype.hasOwnProperty.call(parsed, 'refNumber')
    );
  } catch {
    return false;
  }
}

function cleanApplicationNotes(notes) {
  return isLegacyJobInfoNotes(notes) ? '' : (notes || '');
}

function cleanApplicationStatus(status) {
  return status || 'Draft';
}

// SQLite table creation
function createSQLiteTables() {
  // Users
  db.prepare(`CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    passwordHash TEXT NOT NULL,
    shareResponses INTEGER DEFAULT 1,
    createdAt TEXT NOT NULL
  )`).run();

  // Sessions
  db.prepare(`CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    expiresAt TEXT NOT NULL,
    FOREIGN KEY(userId) REFERENCES users(id)
  )`).run();

  // Responses
  db.prepare(`CREATE TABLE IF NOT EXISTS responses (
    id TEXT PRIMARY KEY,
    text TEXT NOT NULL,
    category TEXT NOT NULL,
    userCreated INTEGER NOT NULL,
    source TEXT,
    tags TEXT,
    userId TEXT,
    createdAt TEXT NOT NULL,
    FOREIGN KEY(userId) REFERENCES users(id)
  )`).run();

  // Applications
  db.prepare(`CREATE TABLE IF NOT EXISTS applications (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    company TEXT,
    role TEXT,
    status TEXT,
    notes TEXT,
    date TEXT,
    paragraphs TEXT,
    timeSpent INTEGER DEFAULT 0,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    FOREIGN KEY(userId) REFERENCES users(id) ON DELETE CASCADE
  )`).run();

  // Password Reset Tokens
  db.prepare(`CREATE TABLE IF NOT EXISTS password_reset_tokens (
    token TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    expiresAt TEXT NOT NULL,
    used INTEGER DEFAULT 0,
    FOREIGN KEY(userId) REFERENCES users(id) ON DELETE CASCADE
  )`).run();

  // Indexes
  try {
    db.prepare('CREATE INDEX IF NOT EXISTS idx_applications_userId ON applications(userId)').run();
    db.prepare('CREATE INDEX IF NOT EXISTS idx_applications_date ON applications(date)').run();
    db.prepare('CREATE INDEX IF NOT EXISTS idx_applications_status ON applications(status)').run();
    db.prepare('CREATE INDEX IF NOT EXISTS idx_reset_tokens_userId ON password_reset_tokens(userId)').run();
    db.prepare('CREATE INDEX IF NOT EXISTS idx_reset_tokens_expiresAt ON password_reset_tokens(expiresAt)').run();
  } catch (e) {
    console.warn('Index creation warning:', e.message);
  }
}

// MySQL table creation
async function createMySQLTables(pool) {
  const connection = await pool.getConnection();
  
  try {
    // Users
    await connection.query(`CREATE TABLE IF NOT EXISTS users (
      id VARCHAR(50) PRIMARY KEY,
      username VARCHAR(100) UNIQUE NOT NULL,
      passwordHash VARCHAR(255) NOT NULL,
      shareResponses TINYINT DEFAULT 1,
      createdAt DATETIME NOT NULL,
      INDEX idx_username (username)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

    // Sessions
    await connection.query(`CREATE TABLE IF NOT EXISTS sessions (
      token VARCHAR(100) PRIMARY KEY,
      userId VARCHAR(50) NOT NULL,
      createdAt DATETIME NOT NULL,
      expiresAt DATETIME NOT NULL,
      INDEX idx_userId (userId),
      INDEX idx_expiresAt (expiresAt),
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

    // Responses
    await connection.query(`CREATE TABLE IF NOT EXISTS responses (
      id VARCHAR(50) PRIMARY KEY,
      text TEXT NOT NULL,
      category VARCHAR(50) NOT NULL,
      userCreated TINYINT NOT NULL,
      source VARCHAR(50),
      tags TEXT,
      userId VARCHAR(50),
      createdAt DATETIME NOT NULL,
      INDEX idx_userId (userId),
      INDEX idx_category (category),
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

    // Applications
    await connection.query(`CREATE TABLE IF NOT EXISTS applications (
      id VARCHAR(50) PRIMARY KEY,
      userId VARCHAR(50) NOT NULL,
      company VARCHAR(255),
      role VARCHAR(255),
      status VARCHAR(50),
      notes TEXT,
      date DATE,
      paragraphs TEXT,
      timeSpent INT DEFAULT 0,
      createdAt DATETIME NOT NULL,
      updatedAt DATETIME NOT NULL,
      INDEX idx_userId (userId),
      INDEX idx_date (date),
      INDEX idx_status (status),
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

    // Password Reset Tokens
    await connection.query(`CREATE TABLE IF NOT EXISTS password_reset_tokens (
      token VARCHAR(100) PRIMARY KEY,
      userId VARCHAR(50) NOT NULL,
      createdAt DATETIME NOT NULL,
      expiresAt DATETIME NOT NULL,
      used TINYINT DEFAULT 0,
      INDEX idx_userId (userId),
      INDEX idx_expiresAt (expiresAt),
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

    console.log('✅ MySQL tables created/verified');
  } finally {
    connection.release();
  }
}

// JSON store initialization
const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}
const storeFile = path.join(dataDir, 'data.json');
let store = { users: [], sessions: [], responses: [], applications: [], passwordResetTokens: [] };

function initJSONStore() {
  try {
    if (fs.existsSync(storeFile)) {
      store = JSON.parse(fs.readFileSync(storeFile, 'utf8')) || store;
    } else {
      fs.writeFileSync(storeFile, JSON.stringify(store, null, 2));
    }
  } catch (e) {
    console.error('Failed to init JSON store:', e);
  }
}

function saveStore() {
  if (dbType === 'json') {
    try {
      fs.writeFileSync(storeFile, JSON.stringify(store, null, 2));
    } catch (e) {
      console.error('Failed to save JSON store:', e);
    }
  }
}

// OpenAI setup
const operations = require('./admin/operations');
const openai = operations.trackAI(
  process.env.OPENAI_API_KEY ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null,
  () => dbType === 'mysql' ? db : null
);

let aiQuotaExceeded = false;
let aiQuotaExceededAt = null;

// Email configuration
let emailTransporter = null;
if (process.env.EMAIL_USER && process.env.EMAIL_PASSWORD) {
  emailTransporter = nodemailer.createTransport({
    service: process.env.EMAIL_SERVICE || 'gmail',
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASSWORD
    }
  });
  console.log('📧 Email alerts configured');
} else {
  console.log('⚠️  Email alerts not configured (missing EMAIL_USER or EMAIL_PASSWORD)');
}

// Function to send login alert email
async function sendLoginAlert(username, userId) {
  if (!emailTransporter || !process.env.ALERT_EMAIL) {
    console.log('Email alert skipped - not configured');
    return;
  }
  
  try {
    const mailOptions = {
      from: process.env.EMAIL_USER,
      to: process.env.ALERT_EMAIL,
      subject: `VitaePro Login Alert - ${username}`,
      html: `
        <h2>VitaePro Login Alert</h2>
        <p><strong>User:</strong> ${username}</p>
        <p><strong>User ID:</strong> ${userId}</p>
        <p><strong>Time:</strong> ${new Date().toLocaleString()}</p>
        <p><strong>Action:</strong> User logged in successfully</p>
        <hr>
        <p style="color: #666; font-size: 12px;">This is an automated alert from VitaePro.</p>
      `
    };
    
    await emailTransporter.sendMail(mailOptions);
    console.log(`📧 Login alert sent to ${process.env.ALERT_EMAIL} for user ${username}`);
  } catch (error) {
    console.error('Failed to send login alert email:', error.message);
  }
}

// Function to send password reset email
async function sendPasswordResetEmail(username, token) {
  if (!emailTransporter) {
    console.log('Email not configured - cannot send password reset');
    return false;
  }
  
  try {
    const resetUrl = `${process.env.APP_URL || 'http://localhost:3050'}/reset-password.html?token=${token}`;
    
    const mailOptions = {
      from: process.env.EMAIL_USER,
      to: username, // username is the email address
      subject: 'VitaePro - Password Reset Request',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #333;">Password Reset Request</h2>
          <p>You have requested to reset your password for your VitaePro account.</p>
          <p>Your reset token is:</p>
          <div style="background-color: #f5f5f5; padding: 15px; margin: 20px 0; border-radius: 5px; font-family: monospace; font-size: 16px; text-align: center; letter-spacing: 2px;">
            <strong>${token}</strong>
          </div>
          <p>Or click the link below to reset your password:</p>
          <p style="margin: 25px 0;">
            <a href="${resetUrl}" style="background-color: #007bff; color: white; padding: 12px 25px; text-decoration: none; border-radius: 5px; display: inline-block;">Reset Password</a>
          </p>
          <p><strong>This token will expire in 30 minutes.</strong></p>
          <p style="color: #666; font-size: 14px; margin-top: 30px;">
            If you did not request a password reset, please ignore this email. Your password will remain unchanged.
          </p>
          <hr style="margin-top: 30px; border: none; border-top: 1px solid #ddd;">
          <p style="color: #999; font-size: 12px;">This is an automated email from VitaePro. Please do not reply.</p>
        </div>
      `
    };
    
    await emailTransporter.sendMail(mailOptions);
    console.log(`📧 Password reset email sent to ${username}`);
    return true;
  } catch (error) {
    console.error('Failed to send password reset email:', error.message);
    return false;
  }
}

// Function to send password changed confirmation email
async function sendPasswordChangedEmail(username) {
  if (!emailTransporter) {
    console.log('Email not configured - cannot send password changed confirmation');
    return;
  }
  
  try {
    const mailOptions = {
      from: process.env.EMAIL_USER,
      to: username, // username is the email address
      subject: 'VitaePro - Password Changed Successfully',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #28a745;">✓ Password Changed Successfully</h2>
          <p>Your VitaePro account password has been changed successfully.</p>
          <p><strong>Time:</strong> ${new Date().toLocaleString()}</p>
          <p style="margin-top: 25px; padding: 15px; background-color: #fff3cd; border-left: 4px solid #ffc107; color: #856404;">
            <strong>⚠️ Security Notice:</strong> If you did not make this change, please contact support immediately as your account may be compromised.
          </p>
          <hr style="margin-top: 30px; border: none; border-top: 1px solid #ddd;">
          <p style="color: #999; font-size: 12px;">This is an automated email from VitaePro. Please do not reply.</p>
        </div>
      `
    };
    
    await emailTransporter.sendMail(mailOptions);
    console.log(`📧 Password changed confirmation sent to ${username}`);
  } catch (error) {
    console.error('Failed to send password changed email:', error.message);
  }
}

// Express app setup
const app = express();
const PORT = process.env.PORT || 3050;

// CORS configuration
const corsOptions = {
  origin: process.env.NODE_ENV === 'production'
    ? ['https://vitaepro.com.au', 'https://www.vitaepro.com.au', 'https://clickcoverlettercreator.com.au', 'https://www.clickcoverlettercreator.com.au']
    : true,
  credentials: true
};
app.use(cors(corsOptions));
app.use(express.json({ limit: '1mb', verify: (req,res,buffer) => { if(['/dashboard/integrations/clicksurvey','/dashboard/integrations/clicksurvey-test'].includes(req.originalUrl)) req.rawBody=Buffer.from(buffer); } }));

// Disable caching
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

// Serve static files
// Only browser assets are public; never serve repository source, exports or databases.
const publicFiles = new Set(['index.html','app-header.css','app-header.js','app.html','profile.html','career-profile.html','career-profile.css','career-profile.js','response-library.html','response-library.js','jobs.html','jobs.js','jobs.css','prepare.html','prepare.js','prepare.css','submissions.html','submissions.js','simulation.html','simulation.js','agency.html','agency.js','application-document.html','application-document.js','application-document.css','ai-tools.html','dashboard.html','dashboard.js','script.js','styles.css','env.js','favicon.svg','coverLetterTemplates.js','privacy-preferences.js','file_00000000c0b072099e9e36002c00a3d1.png']);
let administration = null;
app.post('/dashboard/integrations/clicksurvey-test',(req,res,next)=>administration ? require('./admin/clicksurvey').webhook(db,true)(req,res,next) : res.status(503).json({error:'Integration unavailable'}));
app.post('/dashboard/integrations/clicksurvey',(req,res,next)=>administration ? require('./admin/clicksurvey').webhook(db)(req,res,next) : res.status(503).json({error:'Integration unavailable'}));
app.use('/dashboard', (req,res,next) => administration ? administration(req,res,next) : res.status(503).json({error:'Administration requires configured MySQL migrations and ADMIN_ENCRYPTION_KEY'}));
app.get('/admin-dashboard.html', (req,res) => res.redirect('/dashboard/login'));
app.get('/api/admin/stats', (req,res) => res.status(410).json({error:'Use authenticated /dashboard/api/analytics'}));
app.use((req,res,next) => {
  const file = req.path === '/' ? 'index.html' : req.path.slice(1);
  if (['GET','HEAD'].includes(req.method) && publicFiles.has(file)) return res.sendFile(path.join(__dirname,file));
  next();
});

// Helper functions
function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

function genToken() {
  return crypto.randomBytes(24).toString('hex');
}

function nowIso() {
  const iso = new Date().toISOString();
  return dbType === 'mysql' ? iso.slice(0,19).replace('T',' ') : iso;
}

function plusDays(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const iso = d.toISOString();
  return dbType === 'mysql' ? iso.slice(0,19).replace('T',' ') : iso;
}

function rowToResponse(row) {
  let tags = [];
  if (row.tags) {
    try {
      tags = JSON.parse(row.tags);
    } catch {
      tags = [];
    }
  }
  return {
    id: row.id,
    text: row.text,
    category: row.category,
    userCreated: !!row.userCreated,
    source: row.source || null,
    createdAt: row.createdAt,
    tags: tags
  };
}

// Database abstraction layer
const DB = {
  // Users
  async createUser(id, username, passwordHash) {
    const createdAt = nowIso();
    
    if (dbType === 'mysql') {
      await db.execute(
        'INSERT INTO users (id, username, passwordHash, createdAt) VALUES (?, ?, ?, ?)',
        [id, username, passwordHash, createdAt]
      );
    } else if (dbType === 'sqlite') {
      db.prepare('INSERT INTO users (id, username, passwordHash, createdAt) VALUES (?, ?, ?, ?)')
        .run(id, username, passwordHash, createdAt);
    } else {
      store.users.push({ id, username, passwordHash, createdAt, shareResponses: 1 });
      saveStore();
    }
  },

  async findUserByUsername(username) {
    if (dbType === 'mysql') {
      const [rows] = await db.execute('SELECT * FROM users WHERE username = ?', [username]);
      return rows[0] || null;
    } else if (dbType === 'sqlite') {
      return db.prepare('SELECT * FROM users WHERE username = ?').get(username) || null;
    } else {
      return store.users.find(u => u.username === username) || null;
    }
  },

  async findUserById(userId) {
    if (dbType === 'mysql') {
      const [rows] = await db.execute('SELECT * FROM users WHERE id = ?', [userId]);
      return rows[0] || null;
    } else if (dbType === 'sqlite') {
      return db.prepare('SELECT * FROM users WHERE id = ?').get(userId) || null;
    } else {
      return store.users.find(u => u.id === userId) || null;
    }
  },

  async updateUserPassword(userId, passwordHash) {
    if (dbType === 'mysql') {
      await db.execute('UPDATE users SET passwordHash = ? WHERE id = ?', [passwordHash, userId]);
    } else if (dbType === 'sqlite') {
      db.prepare('UPDATE users SET passwordHash = ? WHERE id = ?').run(passwordHash, userId);
    } else {
      const user = store.users.find(u => u.id === userId);
      if (user) {
        user.passwordHash = passwordHash;
        saveStore();
      }
    }
  },

  async getUserPreferences(userId) {
    if (dbType === 'mysql') {
      const [rows] = await db.execute('SELECT shareResponses FROM users WHERE id = ?', [userId]);
      return rows[0] || null;
    } else if (dbType === 'sqlite') {
      return db.prepare('SELECT shareResponses FROM users WHERE id = ?').get(userId) || null;
    } else {
      return store.users.find(u => u.id === userId) || null;
    }
  },

  async updateUserPreferences(userId, shareResponses) {
    if (dbType === 'mysql') {
      await db.execute('UPDATE users SET shareResponses = ? WHERE id = ?', [shareResponses ? 1 : 0, userId]);
    } else if (dbType === 'sqlite') {
      db.prepare('UPDATE users SET shareResponses = ? WHERE id = ?').run(shareResponses ? 1 : 0, userId);
    } else {
      const user = store.users.find(u => u.id === userId);
      if (user) {
        user.shareResponses = shareResponses ? 1 : 0;
        saveStore();
      }
    }
  },

  // Sessions
  async createSession(token, userId) {
    const createdAt = nowIso();
    const expiresAt = plusDays(7);
    
    if (dbType === 'mysql') {
      await db.execute(
        'INSERT INTO sessions (token, userId, createdAt, expiresAt) VALUES (?, ?, ?, ?)',
        [token, userId, createdAt, expiresAt]
      );
    } else if (dbType === 'sqlite') {
      db.prepare('INSERT INTO sessions (token, userId, createdAt, expiresAt) VALUES (?, ?, ?, ?)')
        .run(token, userId, createdAt, expiresAt);
    } else {
      store.sessions.push({ token, userId, createdAt, expiresAt });
      saveStore();
    }
  },

  async findSessionByToken(token) {
    if (dbType === 'mysql') {
      const [rows] = await db.execute(`SELECT sessions.userId, sessions.expiresAt,
        users.id AS ownerId, users.username
        FROM sessions LEFT JOIN users ON users.id = sessions.userId
        WHERE sessions.token = ?`, [token]);
      return rows[0] || null;
    } else if (dbType === 'sqlite') {
      return db.prepare('SELECT * FROM sessions WHERE token = ?').get(token) || null;
    } else {
      return store.sessions.find(s => s.token === token) || null;
    }
  },

  async deleteSession(token) {
    if (dbType === 'mysql') {
      await db.execute('DELETE FROM sessions WHERE token = ?', [token]);
    } else if (dbType === 'sqlite') {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    } else {
      store.sessions = store.sessions.filter(s => s.token !== token);
      saveStore();
    }
  },

  async deleteUserSessions(userId) {
    if (dbType === 'mysql') {
      await db.execute('DELETE FROM sessions WHERE userId = ?', [userId]);
    } else if (dbType === 'sqlite') {
      db.prepare('DELETE FROM sessions WHERE userId = ?').run(userId);
    } else {
      store.sessions = store.sessions.filter(s => s.userId !== userId);
      saveStore();
    }
  },

  // Responses
  async getResponses(userId, category = null) {
    if (dbType === 'mysql') {
      if (category) {
        const [rows] = await db.execute(
          'SELECT * FROM responses WHERE userId = ? AND category = ? ORDER BY createdAt ASC',
          [userId, category]
        );
        return rows;
      } else {
        const [rows] = await db.execute(
          'SELECT * FROM responses WHERE userId = ? ORDER BY createdAt ASC',
          [userId]
        );
        return rows;
      }
    } else if (dbType === 'sqlite') {
      if (category) {
        return db.prepare('SELECT * FROM responses WHERE userId = ? AND category = ? ORDER BY createdAt ASC')
          .all(userId, category);
      } else {
        return db.prepare('SELECT * FROM responses WHERE userId = ? ORDER BY createdAt ASC').all(userId);
      }
    } else {
      return store.responses.filter(r => r.userId === userId && (!category || r.category === category));
    }
  },

  async createResponse(id, text, category, userCreated, source, tags, userId) {
    const createdAt = nowIso();
    const tagsJson = tags ? JSON.stringify(tags) : null;
    
    if (dbType === 'mysql') {
      await db.execute(
        'INSERT INTO responses (id, text, category, userCreated, source, tags, userId, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [id, text, category, userCreated ? 1 : 0, source || null, tagsJson, userId, createdAt]
      );
      const [rows] = await db.execute('SELECT * FROM responses WHERE id = ?', [id]);
      return rows[0];
    } else if (dbType === 'sqlite') {
      db.prepare('INSERT INTO responses (id, text, category, userCreated, source, tags, userId, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, text, category, userCreated ? 1 : 0, source || null, tagsJson, userId, createdAt);
      return db.prepare('SELECT * FROM responses WHERE id = ?').get(id);
    } else {
      const row = { id, text, category, userCreated: !!userCreated, source: source || null, tags: tagsJson, userId, createdAt };
      store.responses.push(row);
      saveStore();
      return row;
    }
  },

  async updateResponse(id, userId, updates) {
    if (dbType === 'mysql') {
      const [existing] = await db.execute('SELECT * FROM responses WHERE id = ? AND userId = ?', [id, userId]);
      if (!existing[0]) return null;
      
      const tagsJson = updates.tags !== undefined ? JSON.stringify(updates.tags) : existing[0].tags;
      await db.execute(
        'UPDATE responses SET text = ?, category = ?, userCreated = ?, source = ?, tags = ? WHERE id = ?',
        [
          updates.text ?? existing[0].text,
          updates.category ?? existing[0].category,
          updates.userCreated ? 1 : 0,
          updates.source ?? existing[0].source,
          tagsJson,
          id
        ]
      );
      const [rows] = await db.execute('SELECT * FROM responses WHERE id = ?', [id]);
      return rows[0];
    } else if (dbType === 'sqlite') {
      const existing = db.prepare('SELECT * FROM responses WHERE id = ? AND userId = ?').get(id, userId);
      if (!existing) return null;
      
      const tagsJson = updates.tags !== undefined ? JSON.stringify(updates.tags) : existing.tags;
      db.prepare('UPDATE responses SET text = ?, category = ?, userCreated = ?, source = ?, tags = ? WHERE id = ?')
        .run(
          updates.text ?? existing.text,
          updates.category ?? existing.category,
          updates.userCreated ? 1 : 0,
          updates.source ?? existing.source,
          tagsJson,
          id
        );
      return db.prepare('SELECT * FROM responses WHERE id = ?').get(id);
    } else {
      const idx = store.responses.findIndex(r => r.id === id && r.userId === userId);
      if (idx === -1) return null;
      
      const existing = store.responses[idx];
      const tagsJson = updates.tags !== undefined ? JSON.stringify(updates.tags) : existing.tags;
      const updated = {
        ...existing,
        text: updates.text ?? existing.text,
        category: updates.category ?? existing.category,
        userCreated: updates.userCreated ?? existing.userCreated,
        source: updates.source ?? existing.source,
        tags: tagsJson
      };
      store.responses[idx] = updated;
      saveStore();
      return updated;
    }
  },

  async deleteResponse(id, userId) {
    if (dbType === 'mysql') {
      const [result] = await db.execute('DELETE FROM responses WHERE id = ? AND userId = ?', [id, userId]);
      return result.affectedRows > 0;
    } else if (dbType === 'sqlite') {
      const info = db.prepare('DELETE FROM responses WHERE id = ? AND userId = ?').run(id, userId);
      return info.changes > 0;
    } else {
      const before = store.responses.length;
      store.responses = store.responses.filter(r => !(r.id === id && r.userId === userId));
      const deleted = store.responses.length < before;
      if (deleted) saveStore();
      return deleted;
    }
  },

  // Applications
  async getApplications(userId) {
    if (dbType === 'mysql') {
      const [rows] = await db.execute('SELECT * FROM applications WHERE userId = ? ORDER BY date DESC', [userId]);
      return rows.map(app => ({
        ...app,
        paragraphs: app.paragraphs ? JSON.parse(app.paragraphs) : [],
        timeSpent: app.timeSpent || 0
      }));
    } else if (dbType === 'sqlite') {
      const rows = db.prepare('SELECT * FROM applications WHERE userId = ? ORDER BY date DESC').all(userId);
      return rows.map(app => ({
        ...app,
        paragraphs: app.paragraphs ? JSON.parse(app.paragraphs) : [],
        timeSpent: app.timeSpent || 0
      }));
    } else {
      return store.applications ? store.applications.filter(a => a.userId === userId) : [];
    }
  },

  async createApplication(data) {
    const now = nowIso();
    const paragraphsJson = JSON.stringify(data.paragraphs || []);
    
    if (dbType === 'mysql') {
      await db.execute(
        `INSERT INTO applications (id, userId, company, role, status, notes, date, paragraphs, timeSpent, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          data.id,
          data.userId,
          data.company,
          data.role,
          cleanApplicationStatus(data.status),
          cleanApplicationNotes(data.notes),
          String(data.date || now).slice(0,10),
          paragraphsJson,
          data.timeSpent || 0,
          now,
          now
        ]
      );
    } else if (dbType === 'sqlite') {
      db.prepare(
        `INSERT INTO applications (id, userId, company, role, status, notes, date, paragraphs, timeSpent, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        data.id,
        data.userId,
        data.company,
        data.role,
        cleanApplicationStatus(data.status),
        cleanApplicationNotes(data.notes),
        data.date || now,
        paragraphsJson,
        data.timeSpent || 0,
        now,
        now
      );
    } else {
      if (!store.applications) store.applications = [];
      store.applications.push({
        id: data.id,
        userId: data.userId,
        company: data.company,
        role: data.role,
        status: cleanApplicationStatus(data.status),
        notes: cleanApplicationNotes(data.notes),
        date: data.date || now,
        paragraphs: data.paragraphs || [],
        timeSpent: data.timeSpent || 0,
        createdAt: now,
        updatedAt: now
      });
      saveStore();
    }
  },

  async updateApplication(id, userId, updates) {
    const now = nowIso();
    
    if (dbType === 'mysql') {
      const [existing] = await db.execute('SELECT * FROM applications WHERE id = ? AND userId = ?', [id, userId]);
      if (!existing[0]) return false;

      const fields = [];
      const values = [];

      if (updates.company !== undefined) { fields.push('company = ?'); values.push(updates.company); }
      if (updates.role !== undefined) { fields.push('role = ?'); values.push(updates.role); }
      if (updates.status !== undefined) { fields.push('status = ?'); values.push(updates.status); }
      if (updates.notes !== undefined) { fields.push('notes = ?'); values.push(updates.notes); }
      if (updates.date !== undefined) { fields.push('date = ?'); values.push(String(updates.date).slice(0,10)); }
      if (updates.paragraphs !== undefined) { fields.push('paragraphs = ?'); values.push(JSON.stringify(updates.paragraphs)); }
      if (updates.timeSpent !== undefined) { fields.push('timeSpent = ?'); values.push(updates.timeSpent); }
      
      fields.push('updatedAt = ?');
      values.push(now, id, userId);

      await db.execute(`UPDATE applications SET ${fields.join(', ')} WHERE id = ? AND userId = ?`, values);
      return true;
    } else if (dbType === 'sqlite') {
      const existing = db.prepare('SELECT * FROM applications WHERE id = ? AND userId = ?').get(id, userId);
      if (!existing) return false;

      const fields = [];
      const values = [];

      if (updates.company !== undefined) { fields.push('company = ?'); values.push(updates.company); }
      if (updates.role !== undefined) { fields.push('role = ?'); values.push(updates.role); }
      if (updates.status !== undefined) { fields.push('status = ?'); values.push(updates.status); }
      if (updates.notes !== undefined) { fields.push('notes = ?'); values.push(updates.notes); }
      if (updates.date !== undefined) { fields.push('date = ?'); values.push(updates.date); }
      if (updates.paragraphs !== undefined) { fields.push('paragraphs = ?'); values.push(JSON.stringify(updates.paragraphs)); }
      if (updates.timeSpent !== undefined) { fields.push('timeSpent = ?'); values.push(updates.timeSpent); }
      
      fields.push('updatedAt = ?');
      values.push(now, id, userId);

      db.prepare(`UPDATE applications SET ${fields.join(', ')} WHERE id = ? AND userId = ?`).run(...values);
      return true;
    } else {
      if (!store.applications) store.applications = [];
      const index = store.applications.findIndex(a => a.id === id && a.userId === userId);
      if (index === -1) return false;

      store.applications[index] = {
        ...store.applications[index],
        ...updates,
        updatedAt: now
      };
      saveStore();
      return true;
    }
  },

  async deleteApplication(id, userId) {
    if (dbType === 'mysql') {
      const [result] = await db.execute('DELETE FROM applications WHERE id = ? AND userId = ?', [id, userId]);
      return result.affectedRows > 0;
    } else if (dbType === 'sqlite') {
      const result = db.prepare('DELETE FROM applications WHERE id = ? AND userId = ?').run(id, userId);
      return result.changes > 0;
    } else {
      if (!store.applications) store.applications = [];
      const initialLength = store.applications.length;
      store.applications = store.applications.filter(a => !(a.id === id && a.userId === userId));
      const deleted = store.applications.length < initialLength;
      if (deleted) saveStore();
      return deleted;
    }
  },

  // Password Reset Tokens
  async createPasswordResetToken(userId, token, expiresAt) {
    const createdAt = nowIso();
    
    if (dbType === 'mysql') {
      await db.execute(
        'INSERT INTO password_reset_tokens (token, userId, createdAt, expiresAt, used) VALUES (?, ?, ?, ?, 0)',
        [token, userId, createdAt, new Date(expiresAt)]
      );
    } else if (dbType === 'sqlite') {
      db.prepare('INSERT INTO password_reset_tokens (token, userId, createdAt, expiresAt, used) VALUES (?, ?, ?, ?, 0)')
        .run(token, userId, createdAt, expiresAt);
    } else {
      if (!store.passwordResetTokens) store.passwordResetTokens = [];
      store.passwordResetTokens.push({ token, userId, createdAt, expiresAt, used: 0 });
      saveStore();
    }
  },

  async findResetToken(token) {
    if (dbType === 'mysql') {
      const [rows] = await db.execute('SELECT * FROM password_reset_tokens WHERE token = ?', [token]);
      return rows[0] || null;
    } else if (dbType === 'sqlite') {
      return db.prepare('SELECT * FROM password_reset_tokens WHERE token = ?').get(token) || null;
    } else {
      if (!store.passwordResetTokens) store.passwordResetTokens = [];
      return store.passwordResetTokens.find(t => t.token === token) || null;
    }
  },

  async markResetTokenAsUsed(token) {
    if (dbType === 'mysql') {
      await db.execute('UPDATE password_reset_tokens SET used = 1 WHERE token = ?', [token]);
    } else if (dbType === 'sqlite') {
      db.prepare('UPDATE password_reset_tokens SET used = 1 WHERE token = ?').run(token);
    } else {
      if (!store.passwordResetTokens) store.passwordResetTokens = [];
      const resetToken = store.passwordResetTokens.find(t => t.token === token);
      if (resetToken) {
        resetToken.used = 1;
        saveStore();
      }
    }
  },

  async deleteExpiredResetTokens() {
    const now = nowIso();
    
    if (dbType === 'mysql') {
      await db.execute('DELETE FROM password_reset_tokens WHERE expiresAt < ?', [now]);
    } else if (dbType === 'sqlite') {
      db.prepare('DELETE FROM password_reset_tokens WHERE expiresAt < ?').run(now);
    } else {
      if (!store.passwordResetTokens) store.passwordResetTokens = [];
      const initialLength = store.passwordResetTokens.length;
      store.passwordResetTokens = store.passwordResetTokens.filter(t => t.expiresAt >= now);
      if (store.passwordResetTokens.length < initialLength) saveStore();
    }
  }
};

// Authentication middleware
async function getUserFromAuth(req) {
  try {
    const h = req.headers['authorization'] || '';
    const m = /^Bearer\s+(.+)$/i.exec(h);
    if (!m) return null;
    
    const token = m[1];
    const session = await DB.findSessionByToken(token);
    if (!session) return null;
    
    if (new Date(session.expiresAt) < new Date()) {
      await DB.deleteSession(token);
      return null;
    }
    
    const user = dbType === 'mysql'
      ? session.ownerId && { id: session.ownerId, username: session.username }
      : await DB.findUserById(session.userId);
    if (!user) return null;
    if (process.env.ADMIN_ENCRYPTION_KEY && dbType === 'mysql') {
      const [state] = await db.execute('SELECT status FROM vp_customer_state WHERE user_id=?',[user.id]);
      if (state[0]?.status === 'suspended') return null;
    }
    
    return { token, user: { id: user.id, username: user.username } };
  } catch (e) {
    console.error('Auth error:', e);
    return null;
  }
}

require('./admin/customer').mount(app,()=>administration ? db : null,getUserFromAuth);
app.use('/api/preparation', (req, res, next) => {
  if (req.method === 'POST' && /^\/[^/]+\/draft$/.test(req.path)) res.once('finish', () => {
    if (res.statusCode >= 500 && dbType === 'mysql') operations.record(db, { preparationFailures: 1 });
  });
  next();
});
require('./agency/index').mountAgencies(app, { getPool: () => dbType === 'mysql' ? db : null, authenticate: getUserFromAuth });
require('./preparation').mountPreparation(app, {
  getPool: () => dbType === 'mysql' ? db : null,
  authenticate: getUserFromAuth,
  getAI: () => aiQuotaExceeded ? null : openai
});
require('./jobs/index').mountJobs(app, {
  getPool: () => dbType === 'mysql' ? db : null,
  authenticate: getUserFromAuth,
  feedFile: process.env.VP_APPROVED_JOB_FEED_FILE
});
require('./library').mountLibrary(app, {
  getPool: () => dbType === 'mysql' ? db : null,
  authenticate: getUserFromAuth,
  getAI: () => aiQuotaExceeded ? null : openai
});
require('./career/profile').mount(app, {
  getPool: () => dbType === 'mysql' ? db : null,
  authenticate: getUserFromAuth,
  getAI: () => aiQuotaExceeded ? null : openai
});
// Routes
app.get('/health', (req, res) => {
  res.json({ ok: true, database: dbType });
});

app.get('/api/ai-status', (req, res) => {
  res.json({
    available: Boolean(openai) && !aiQuotaExceeded,
    quotaExceeded: aiQuotaExceeded,
    exceededAt: aiQuotaExceededAt
  });
});

// Auth routes
app.post('/auth/register', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password || String(username).length < 3 || String(password).length < 6) {
    return res.status(400).json({ error: 'Username min 3 chars, Password min 6 chars' });
  }
  
  try {
    const uname = username.toLowerCase();
    const existing = await DB.findUserByUsername(uname);
    if (existing) return res.status(409).json({ error: 'Username already exists' });
    
    const id = genId();
    const hash = bcrypt.hashSync(password, 10);
    await DB.createUser(id, uname, hash);
    if(administration) await require('./admin/customer').registration(db,id,req.body).catch(()=>console.error('Registration preferences could not be recorded; consent remains off'));
    
    const token = genToken();
    await DB.createSession(token, id);
    
    res.json({ token, user: { id, username: uname } });
  } catch (e) {
    console.error('Register error:', e);
    res.status(500).json({ error: 'Failed to register' });
  }
});

app.post('/auth/login', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'Missing credentials' });
  
  try {
    const uname = username.toLowerCase();
    const user = await DB.findUserByUsername(uname);
    if (!user) return res.status(401).json({ error: 'Invalid credentials' });
    if (!bcrypt.compareSync(password, user.passwordHash)) return res.status(401).json({ error: 'Invalid credentials' });
    
    if (process.env.ADMIN_ENCRYPTION_KEY && dbType === 'mysql') {
      const [state] = await db.execute('SELECT status FROM vp_customer_state WHERE user_id=?',[user.id]);
      if (state[0]?.status === 'suspended') return res.status(403).json({error:'Account suspended'});
    }
    const token = genToken();
    await DB.createSession(token, user.id);
    if (administration) await require('./admin/analytics').recordEvent(db,user.id,'login',crypto.randomUUID()).catch(()=>console.error('Login activity receipt failed'));
    
    // Send login alert email (non-blocking)
    sendLoginAlert(user.username, user.id).catch(err => 
      console.error('Login alert email error:', err)
    );
    
    res.json({ token, user: { id: user.id, username: user.username } });
  } catch (e) {
    console.error('Login error:', e);
    res.status(500).json({ error: 'Failed to login' });
  }
});

app.get('/auth/me', async (req, res) => {
  const auth = await getUserFromAuth(req);
  if (!auth) return res.status(401).json({ error: 'Unauthorized' });
  res.json(auth.user);
});

app.post('/auth/logout', async (req, res) => {
  try {
    const h = req.headers['authorization'] || '';
    const m = /^Bearer\s+(.+)$/i.exec(h);
    if (m) {
      await DB.deleteSession(m[1]);
    }
  } catch (e) {
    console.error('Logout error:', e);
  }
  res.json({ ok: true });
});

// Password reset - Step 1: Request reset token
app.post('/auth/request-password-reset', async (req, res) => {
  const { username } = req.body || {};
  if (!username) return res.status(400).json({ error: 'Missing username' });
  
  try {
    // Clean up expired tokens first
    await DB.deleteExpiredResetTokens().catch(err => 
      console.error('Failed to delete expired tokens:', err)
    );
    
    const uname = username.toLowerCase();
    const user = await DB.findUserByUsername(uname);
    
    // SECURITY: Always return the same response to prevent user enumeration
    // Don't reveal whether the user exists or not
    if (!user) {
      console.log(`Password reset requested for non-existent user: ${uname}`);
      // Still return success to prevent user enumeration
      return res.json({ 
        success: true, 
        message: 'If an account with that email exists, a password reset email has been sent.' 
      });
    }
    
    // Generate secure reset token (64 character hex string)
    const resetToken = crypto.randomBytes(32).toString('hex');
    
    // Token expires in 30 minutes
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    
    // Store token in database
    await DB.createPasswordResetToken(user.id, resetToken, expiresAt);
    
    // Send email with reset token (non-blocking)
    sendPasswordResetEmail(user.username, resetToken).catch(err => 
      console.error('Failed to send password reset email:', err)
    );
    
    res.json({ 
      success: true, 
      message: 'If an account with that email exists, a password reset email has been sent.' 
    });
  } catch (e) {
    console.error('Request password reset error:', e);
    res.status(500).json({ error: 'Failed to process password reset request' });
  }
});

// Password reset - Step 2: Confirm reset with token
app.post('/auth/confirm-password-reset', async (req, res) => {
  const { token, newPassword } = req.body || {};
  if (!token || !newPassword) {
    return res.status(400).json({ error: 'Missing token or password' });
  }
  
  if (String(newPassword).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }
  
  try {
    // Find the reset token
    const resetToken = await DB.findResetToken(token);
    
    if (!resetToken) {
      return res.status(400).json({ error: 'Invalid or expired reset token' });
    }
    
    // Check if token has already been used
    if (resetToken.used) {
      return res.status(400).json({ error: 'This reset token has already been used' });
    }
    
    // Check if token has expired
    if (new Date(resetToken.expiresAt) < new Date()) {
      await DB.deleteExpiredResetTokens().catch(err => 
        console.error('Failed to delete expired tokens:', err)
      );
      return res.status(400).json({ error: 'Reset token has expired. Please request a new one.' });
    }
    
    // Get user
    const user = await DB.findUserById(resetToken.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    // Update password
    const hash = bcrypt.hashSync(newPassword, 10);
    await DB.updateUserPassword(user.id, hash);
    
    // Mark token as used
    await DB.markResetTokenAsUsed(token);
    
    // Delete all user sessions (force re-login)
    await DB.deleteUserSessions(user.id);
    
    // Send confirmation email (non-blocking)
    sendPasswordChangedEmail(user.username).catch(err => 
      console.error('Failed to send password changed email:', err)
    );
    
    console.log(`Password reset successful for user: ${user.username}`);
    
    res.json({ 
      success: true, 
      message: 'Password has been reset successfully. Please log in with your new password.' 
    });
  } catch (e) {
    console.error('Confirm password reset error:', e);
    res.status(500).json({ error: 'Failed to reset password' });
  }
});

// User preferences
app.get('/user/preferences', async (req, res) => {
  const auth = await getUserFromAuth(req);
  if (!auth) return res.status(401).json({ error: 'Unauthorized' });
  
  try {
    const user = await DB.getUserPreferences(auth.user.id);
    res.json({ shareResponses: user?.shareResponses ?? 1 });
  } catch (e) {
    console.error('Get preferences error:', e);
    res.status(500).json({ error: 'Failed to fetch preferences' });
  }
});

app.put('/user/preferences', async (req, res) => {
  const auth = await getUserFromAuth(req);
  if (!auth) return res.status(401).json({ error: 'Unauthorized' });
  const { shareResponses } = req.body || {};
  
  try {
    await DB.updateUserPreferences(auth.user.id, shareResponses);
    res.json({ success: true });
  } catch (e) {
    console.error('Update preferences error:', e);
    res.status(500).json({ error: 'Failed to update preferences' });
  }
});

// Responses endpoints
app.get('/responses', async (req, res) => {
  const auth = await getUserFromAuth(req);
  if (!auth) return res.status(401).json({ error: 'Unauthorized' });
  const { category } = req.query;
  
  try {
    const rows = await DB.getResponses(auth.user.id, category);
    res.json(rows.map(rowToResponse));
  } catch (e) {
    console.error('Get responses error:', e);
    res.status(500).json({ error: 'Failed to fetch responses' });
  }
});

app.get('/responses/crowd', async (req, res) => {
  if (!await getUserFromAuth(req)) return res.status(401).json({ error: 'Unauthorized' });
  res.json([]);
});

app.post('/responses', async (req, res) => {
  const auth = await getUserFromAuth(req);
  if (!auth) return res.status(401).json({ error: 'Unauthorized' });
  const { id, text, category, userCreated, source, tags } = req.body || {};
  if (!id || !text || !category) return res.status(400).json({ error: 'Missing id, text, or category' });
  
  try {
    const row = await DB.createResponse(id, text, category, userCreated, source, tags, auth.user.id);
    res.status(201).json(rowToResponse(row));
  } catch (e) {
    if (e && String(e.message || '').includes('Duplicate') || String(e.message || '').includes('UNIQUE')) {
      return res.status(409).json({ error: 'ID already exists' });
    }
    console.error('Create response error:', e);
    res.status(500).json({ error: 'Failed to create response' });
  }
});

app.put('/responses/:id', async (req, res) => {
  const auth = await getUserFromAuth(req);
  if (!auth) return res.status(401).json({ error: 'Unauthorized' });
  const { id } = req.params;
  const { text, category, userCreated, source, tags } = req.body || {};
  
  try {
    if (dbType === 'mysql' && userCreated === true && typeof text === 'string' && typeof category === 'string' && Array.isArray(tags)) {
      const personal = require('./library/personal');
      try {
        await personal.updatePersonal(db, auth.user.id, id, personal.checkPersonalInput({ text, category, tags }));
        const [[updated]] = await db.execute('SELECT * FROM responses WHERE id=? AND userId=?', [id, auth.user.id]);
        if (!updated) return res.status(404).json({ error: 'Not found' });
        return res.json(rowToResponse(updated));
      } catch (error) {
        if (error.code !== 'ER_NO_SUCH_TABLE') throw error;
      }
    }
    const updated = await DB.updateResponse(id, auth.user.id, { text, category, userCreated, source, tags });
    if (!updated) return res.status(404).json({ error: 'Not found' });
    res.json(rowToResponse(updated));
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error('Update response error:', e);
    res.status(500).json({ error: 'Failed to update response' });
  }
});

app.delete('/responses/:id', async (req, res) => {
  const auth = await getUserFromAuth(req);
  if (!auth) return res.status(401).json({ error: 'Unauthorized' });
  const { id } = req.params;
  
  try {
    if (dbType === 'mysql') {
      const [[response]] = await db.execute('SELECT userCreated FROM responses WHERE id=? AND userId=?', [id, auth.user.id]);
      if (response?.userCreated) {
        try {
          await require('./library/personal').deletePersonal(db, auth.user.id, id);
          return res.json({ ok: true });
        } catch (error) {
          if (error.code !== 'ER_NO_SUCH_TABLE') throw error;
        }
      }
    }
    const deleted = await DB.deleteResponse(id, auth.user.id);
    if (!deleted) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error('Delete response error:', e);
    res.status(500).json({ error: 'Failed to delete response' });
  }
});

// Explicit receipts: legacy saved letters never imply a submitted job.
app.post('/api/activity/cover-letter', async (req,res) => {
  const auth=await getUserFromAuth(req); if(!auth) return res.status(401).json({error:'Unauthorized'});
  if(!administration) return res.status(503).json({error:'Tracking unavailable'});
  try { await require('./admin/analytics').recordEvent(db,auth.user.id,'cover_letter',req.body.documentId); res.json({ok:true}); }
  catch(e) { res.status(e.status || 500).json({error:'Unable to record export'}); }
});
app.post('/applications/:id/confirm-submission', async (req,res) => {
  const auth=await getUserFromAuth(req); if(!auth) return res.status(401).json({error:'Unauthorized'});
  if(!administration) return res.status(503).json({error:'Tracking unavailable'});
  if(req.body.confirmed!==true) return res.status(400).json({error:'Explicit confirmation required'});
  try {
    await require('./admin/db').transaction(db,async c=>{
      const [apps]=await c.execute('SELECT id FROM applications WHERE id=? AND userId=? FOR UPDATE',[req.params.id,auth.user.id]);
      if(!apps.length) throw Object.assign(new Error('Not found'),{status:404});
      await require('./admin/analytics').recordEvent(c,auth.user.id,'submission',req.params.id);
      await c.execute("UPDATE applications SET status='Applied',updatedAt=UTC_TIMESTAMP() WHERE id=? AND userId=?",[req.params.id,auth.user.id]);
    }); res.json({ok:true});
  } catch(e) {res.status(e.status || 500).json({error:'Unable to confirm submission'});}
});

// Applications endpoints
app.get('/applications', async (req, res) => {
  const auth = await getUserFromAuth(req);
  if (!auth) return res.status(401).json({ error: 'Unauthorized' });
  
  try {
    const apps = await DB.getApplications(auth.user.id);
    res.json(apps);
  } catch (e) {
    console.error('Get applications error:', e);
    res.status(500).json({ error: 'Failed to fetch applications' });
  }
});

app.post('/applications', async (req, res) => {
  const auth = await getUserFromAuth(req);
  if (!auth) return res.status(401).json({ error: 'Unauthorized' });
  
  const { id, company, role, status, notes, date, paragraphs, timeSpent } = req.body || {};
  if (!id || !company || !role) {
    return res.status(400).json({ error: 'Missing required fields: id, company, role' });
  }
  
  try {
    await DB.createApplication({ id, userId: auth.user.id, company, role, status, notes, date, paragraphs, timeSpent });
    res.status(201).json({ id, message: 'Application created successfully' });
  } catch (e) {
    console.error('Create application error:', e);
    if (String(e.message || '').includes('Duplicate') || String(e.message || '').includes('UNIQUE')) {
      res.status(409).json({ error: 'Application with this ID already exists' });
    } else {
      res.status(500).json({ error: 'Failed to create application' });
    }
  }
});

app.put('/applications/:id', async (req, res) => {
  const auth = await getUserFromAuth(req);
  if (!auth) return res.status(401).json({ error: 'Unauthorized' });
  
  const { id } = req.params;
  const updates = req.body || {};
  
  try {
    const updated = await DB.updateApplication(id, auth.user.id, updates);
    if (!updated) return res.status(404).json({ error: 'Application not found' });
    res.json({ id, message: 'Application updated successfully' });
  } catch (e) {
    console.error('Update application error:', e);
    res.status(500).json({ error: 'Failed to update application' });
  }
});

app.delete('/applications/:id', async (req, res) => {
  const auth = await getUserFromAuth(req);
  if (!auth) return res.status(401).json({ error: 'Unauthorized' });
  
  const { id } = req.params;
  
  try {
    const deleted = await DB.deleteApplication(id, auth.user.id);
    if (!deleted) return res.status(404).json({ error: 'Application not found' });
    res.json({ id, message: 'Application deleted successfully' });
  } catch (e) {
    console.error('Delete application error:', e);
    res.status(500).json({ error: 'Failed to delete application' });
  }
});

// AI endpoints
app.post('/api/extract-job-ad', async (req, res) => {
  const auth = await getUserFromAuth(req);
  if (!auth) return res.status(401).json({ error: 'Unauthorized' });
  
  if (!openai) return res.status(503).json({ error: "AI features are unavailable." });
  if (aiQuotaExceeded) {
    return res.status(503).json({
      error: 'AI features temporarily unavailable',
      quotaExceeded: true,
      message: 'OpenAI quota has been exceeded. AI features are currently disabled.'
    });
  }
  
  const { jobAdText } = req.body || {};
  if (!jobAdText) return res.status(400).json({ error: 'Missing jobAdText' });
  
  try {
    const completion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content: 'You are a helpful assistant that extracts structured information from job advertisements. Return your response as valid JSON only, with no additional text or markdown formatting.'
        },
        {
          role: 'user',
          content: `Extract the following information from this job ad and return it as JSON with these exact keys: "roleTitle", "companyName", "contactPerson", "reference", "businessAddress". If any field is not found, use null.\n\nJob Ad:\n${jobAdText}`
        }
      ],
      temperature: 0.3,
      response_format: { type: 'json_object' }
    });
    
    const extracted = JSON.parse(completion.choices[0].message.content);
    incrementStat('aiExtractCalls');
    res.json(extracted);
  } catch (e) {
    console.error('OpenAI extraction error:', e);
    
    if (e.status === 429 && e.code === 'insufficient_quota') {
      aiQuotaExceeded = true;
      aiQuotaExceededAt = new Date().toISOString();
      return res.status(503).json({
        error: 'AI quota exceeded',
        quotaExceeded: true,
        message: 'OpenAI quota has been exceeded. AI features are now disabled for all users.'
      });
    }
    
    res.status(500).json({ error: 'Failed to extract job ad information' });
  }
});

app.post('/api/generate-paragraphs', async (req, res) => {
  const auth = await getUserFromAuth(req);
  if (!auth) return res.status(401).json({ error: 'Unauthorized' });
  
  if (!openai) return res.status(503).json({ error: "AI features are unavailable." });
  if (aiQuotaExceeded) {
    return res.status(503).json({
      error: 'AI features temporarily unavailable',
      quotaExceeded: true,
      message: 'OpenAI quota has been exceeded. AI features are currently disabled.'
    });
  }
  
  const { jobAdText, profile, resumeText, generationId } = req.body || {};
  if (generationId !== undefined && !/^[\w.-]{1,100}$/.test(generationId)) return res.status(400).json({error:'Invalid generation ID'});
  if (!jobAdText) return res.status(400).json({ error: 'Missing jobAdText' });
  
  try {
    // Step 1: Extract job information
    const extractCompletion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content: 'You are a helpful assistant that extracts structured information from job advertisements. Return your response as valid JSON only.'
        },
        {
          role: 'user',
          content: `Extract the following information from this job ad and return it as JSON with these exact keys: "roleTitle", "companyName", "contactPerson", "reference", "businessAddress". If any field is not found, use null.\n\nJob Ad:\n${jobAdText}`
        }
      ],
      temperature: 0.3,
      response_format: { type: 'json_object' }
    });
    
    const extracted = JSON.parse(extractCompletion.choices[0].message.content);
    
    // Step 2: Generate targeted responses for job criteria
    const profileInfo = profile ? `\n\nCandidate Profile:\nName: ${profile.firstName} ${profile.lastName}\nIndustry: ${profile.industry || 'Not specified'}\nKey Skills: ${profile.keywords?.join(', ') || 'Not specified'}` : '';
    const resumeInfo = resumeText ? `\n\nCandidate Resume:\n${resumeText}` : '';
    
    const generateCompletion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content: 'You are an expert cover letter writer. Analyze job requirements and generate multiple tailored paragraphs addressing specific criteria. Each paragraph should be professional, specific, and compelling.'
        },
        {
          role: 'user',
          content: `Based on this job advertisement, the candidate's profile, and their resume, generate separate paragraphs for each key requirement or criterion mentioned in the job ad. Each paragraph should address a specific aspect (skills, experience, qualifications, motivation, etc.).${profileInfo}${resumeInfo}\n\nJob Ad:\n${jobAdText}\n\nReturn your response as JSON with this structure:\n{\n  "jobInfo": { "roleTitle": string, "companyName": string, "contactPerson": string, "reference": string, "businessAddress": string },\n  "responses": [\n    { "text": "paragraph text", "tag": "appropriate tag like Introduction, Skills, Experience, Motivation, etc." }\n  ]\n}\n\nGenerate 4-8 targeted paragraphs covering: Introduction, relevant Skills/Experience for each major requirement, Why this company/role, and Closing.`
        }
      ],
      temperature: 0.7,
      response_format: { type: 'json_object' }
    });
    
    const result = JSON.parse(generateCompletion.choices[0].message.content);
    
    // Merge extracted job info with generated responses
    result.jobInfo = { ...extracted, ...result.jobInfo };
    incrementStat('aiGenerateCalls');
    if (administration && Array.isArray(result.responses) && result.responses.length && result.responses.every(r=>typeof r.text==='string' && r.text.trim())) {
      await require('./admin/analytics').recordEvent(db,auth.user.id,'response',generationId || crypto.randomUUID(),result.responses.length).catch(()=>console.error('Response activity receipt failed'));
    }
    
    res.json(result);
  } catch (e) {
    console.error('OpenAI generation error:', e);
    
    if (e.status === 429 && e.code === 'insufficient_quota') {
      aiQuotaExceeded = true;
      aiQuotaExceededAt = new Date().toISOString();
      return res.status(503).json({
        error: 'AI quota exceeded',
        quotaExceeded: true,
        message: 'OpenAI quota has been exceeded. AI features are now disabled for all users.'
      });
    }
    
    res.status(500).json({ error: 'Failed to generate paragraphs' });
  }
});

// Start server
initDatabase().then(async () => {
  if (dbType === 'mysql' && process.env.ADMIN_ENCRYPTION_KEY) {
    try {
      require('./admin/security').encrypt('configuration-check');
      const [migrations]=await db.execute('SELECT name FROM vp_migrations');
      if(migrations.length<3) throw new Error('Administration migrations incomplete');
      administration = require('./admin/router').createRouter(db);
    } catch (e) { console.error('Administration disabled: run admin migrations first.'); }
  }
  app.listen(PORT, process.env.HOST || '0.0.0.0', () => {
    console.log(`\n🚀 VitaePro server running on http://localhost:${PORT}`);
    console.log(`📊 Database: ${dbType.toUpperCase()}`);
    console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}\n`);
  });
}).catch(err => {
  console.error('Failed to initialize database:', err);
  process.exit(1);
});


// --- Stats Tracking ---
const statsFile = path.join(dataDir, 'stats.json');
function readStats() {
  try {
    if (fs.existsSync(statsFile)) {
      return JSON.parse(fs.readFileSync(statsFile, 'utf8'));
    }
  } catch (e) {
    console.error('Failed to read stats:', e);
  }
  return { users: 0, actions: 0, lastUpdated: null };
}

function writeStats(stats) {
  try {
    fs.writeFileSync(statsFile, JSON.stringify(stats, null, 2));
  } catch (e) {
    console.error('Failed to write stats:', e);
  }
}

function incrementStat(key) {
  const stats = readStats();
  stats[key] = (stats[key] || 0) + 1;
  stats.lastUpdated = new Date().toISOString();
  writeStats(stats);
}

// Stats API endpoint
app.get('/api/stats', (req, res) => {
  const stats = readStats();
  res.json(stats);
});

// Increment stats on user registration
const origCreateUser = DB.createUser;
DB.createUser = async function(...args) {
  await origCreateUser.apply(DB, args);
  incrementStat('users');
};

// Increment stats on application creation
const origCreateApplication = DB.createApplication;
DB.createApplication = async function(data) {
  await origCreateApplication.call(DB, data);
  if ((data.status || '').toLowerCase() === 'draft') {
    incrementStat('drafts');
  } else {
    incrementStat('actions');
  }
};

// Error responses never expose SQL, credentials or stack traces.
app.use((err,req,res,next)=>{console.error("Request failed",err.code||err.status||"internal");res.status(err.status||500).json({error:err.status?err.message:"Service temporarily unavailable"});});
