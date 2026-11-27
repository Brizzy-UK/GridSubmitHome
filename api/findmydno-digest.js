import { timingSafeEqual } from 'node:crypto';
import { ensureDnoLookupTable, sql } from './_db.js';

// Keep in step with the retention period in /privacy/.
const RETENTION_DAYS = 90;
const MAX_LISTED = 100;

const DNO_NAMES = {
  ukpn: 'UK Power Networks',
  nged: 'National Grid',
  spen: 'SP Energy Networks',
  npg: 'Northern Powergrid',
  enwl: 'Electricity North West',
  ssen: 'SSEN',
  split: 'Split area (several candidates)',
  unknown: 'Unknown distributor ID (likely IDNO)',
  invalid: 'Invalid input',
};

function isAuthorized(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(String(req.headers.authorization || ''));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function esc(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function londonTime(value, options) {
  return new Date(value).toLocaleString('en-GB', { timeZone: 'Europe/London', ...options });
}

function resultLabel(row) {
  const name = DNO_NAMES[row.result] || row.result || 'No result';
  return row.confidence && row.confidence !== 'exact' ? `${name} (${row.confidence} confidence)` : name;
}

function countBy(rows, key) {
  const counts = new Map();
  for (const row of rows) {
    const k = key(row);
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

// Slack caps a section's text at 3000 characters, so split long lists.
function chunkLines(lines, limit = 2900) {
  const chunks = [];
  let current = '';
  for (const line of lines) {
    if (current && current.length + line.length + 1 > limit) {
      chunks.push(current);
      current = '';
    }
    current += (current ? '\n' : '') + line;
  }
  if (current) chunks.push(current);
  return chunks;
}

export function buildMessage(rows) {
  const day = londonTime(Date.now(), { weekday: 'short', day: 'numeric', month: 'short' });
  if (rows.length === 0) {
    const text = `Find My DNO, ${day}: no lookups since the last summary.`;
    return { text, blocks: [{ type: 'section', text: { type: 'mrkdwn', text } }] };
  }

  const mpanCount = rows.filter((r) => r.mode === 'mpan').length;
  const postcodeCount = rows.length - mpanCount;
  const headline = `Find My DNO, ${day}: ${rows.length} lookup${rows.length === 1 ? '' : 's'}`;

  const byDno = countBy(rows, (r) => DNO_NAMES[r.result] || r.result || 'No result')
    .map(([name, n]) => `${esc(name)}: *${n}*`)
    .join('\n');

  const listed = rows.slice(0, MAX_LISTED).map((r) => {
    const time = londonTime(r.created_at, { hour: '2-digit', minute: '2-digit' });
    const mode = r.mode === 'mpan' ? 'MPAN' : 'Postcode';
    return `\`${time}\`  ${mode} \`${esc(r.input)}\` → ${esc(resultLabel(r))}`;
  });

  const blocks = [
    { type: 'header', text: { type: 'plain_text', text: headline, emoji: true } },
    {
      type: 'section',
      fields: [
        { type: 'mrkdwn', text: `*By MPAN*\n${mpanCount}` },
        { type: 'mrkdwn', text: `*By postcode*\n${postcodeCount}` },
      ],
    },
    { type: 'section', text: { type: 'mrkdwn', text: `*Result*\n${byDno}` } },
    { type: 'divider' },
    ...chunkLines(listed).map((text) => ({ type: 'section', text: { type: 'mrkdwn', text } })),
  ];
  if (rows.length > MAX_LISTED) {
    blocks.push({
      type: 'context',
      elements: [{ type: 'mrkdwn', text: `Showing the first ${MAX_LISTED} of ${rows.length}. The rest are in the \`dno_lookups\` table.` }],
    });
  }
  return { text: headline, blocks };
}

async function postToSlack(message) {
  const response = await fetch(process.env.SLACK_FINDMYDNO_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(message),
  });
  if (!response.ok) {
    throw new Error(`Slack ${response.status}: ${await response.text()}`);
  }
}

export default async function handler(req, res) {
  if (!isAuthorized(req)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (String(process.env.VERCEL_ENV || '').toLowerCase() !== 'production') {
    return res.status(200).json({ skipped: true, reason: 'Find My DNO digest only runs in production.' });
  }
  if (!process.env.SLACK_FINDMYDNO_WEBHOOK_URL) {
    return res.status(500).json({ error: 'SLACK_FINDMYDNO_WEBHOOK_URL is not set.' });
  }

  try {
    await ensureDnoLookupTable();
    const rows = await sql`
      SELECT id, mode, input, result, confidence, created_at
      FROM dno_lookups
      WHERE reported_at IS NULL
      ORDER BY created_at
    `;

    await postToSlack(buildMessage(rows));

    // Mark only after Slack accepted the post, so a failed run is retried next time.
    const ids = rows.map((r) => r.id);
    if (ids.length > 0) {
      await sql`UPDATE dno_lookups SET reported_at = NOW() WHERE id = ANY(${ids})`;
    }
    await sql`DELETE FROM dno_lookups WHERE created_at < NOW() - make_interval(days => ${RETENTION_DAYS})`;

    return res.status(200).json({ success: true, reported: ids.length });
  } catch (error) {
    console.error('Find My DNO digest error:', error);
    return res.status(500).json({ error: 'Find My DNO digest failed.' });
  }
}
