import { randomUUID } from 'node:crypto';
import { ensureDnoLookupTable, sql } from './_db.js';

const MODES = new Set(['mpan', 'postcode']);
const CONFIDENCES = new Set(['exact', 'high', 'medium', 'low']);

function isProductionEnvironment() {
  return String(process.env.VERCEL_ENV || process.env.NODE_ENV || '').toLowerCase() === 'production';
}

function parseBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch (error) {
      return null;
    }
  }
  return null;
}

// MPANs and postcodes are only ever letters, digits and spaces.
function cleanInput(value) {
  return String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

function cleanSlug(value) {
  const slug = String(value || '').toLowerCase();
  return /^[a-z-]{1,20}$/.test(slug) ? slug : null;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!isProductionEnvironment()) {
    return res.status(200).json({ success: true, skipped: true, reason: 'Lookups are only logged in production.' });
  }

  const body = parseBody(req);
  const mode = String(body?.mode || '').toLowerCase();
  const input = cleanInput(body?.input);
  if (!MODES.has(mode) || !input) {
    return res.status(400).json({ error: 'Invalid lookup.' });
  }
  const confidence = CONFIDENCES.has(body?.confidence) ? body.confidence : null;
  const page = String(body?.page || '').startsWith('/') ? String(body.page).slice(0, 80) : null;

  try {
    await ensureDnoLookupTable();
    await sql`
      INSERT INTO dno_lookups (id, mode, input, result, confidence, page)
      VALUES (${randomUUID()}, ${mode}, ${input}, ${cleanSlug(body?.result)}, ${confidence}, ${page})
    `;
    return res.status(200).json({ success: true });
  } catch (error) {
    console.error('DNO lookup log error:', error);
    return res.status(500).json({ error: 'Could not log lookup.' });
  }
}
