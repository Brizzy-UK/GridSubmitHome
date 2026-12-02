import { timingSafeEqual } from 'node:crypto';
import { ensureCallbackRequestTable, ensureSubmissionTable, sql } from './_db.js';
import { leadsWebhookUrl, postLeadToSlack } from './_slack-leads.js';

// One-off: posts recent contact, callback and homeowner DNO letter enquiries
// that arrived before #website-leads existed. Each lead is recorded in
// slack_lead_posts so re-running never posts it twice. Run via the
// "Leads backfill" GitHub Action; returns counts only (the repo is public).

const DAYS = 30;
const LIMIT = 40;

const TITLES = {
  'contact-enquiry': ['✉️', 'Contact Enquiry'],
  'homeowner-dno-letter': ['🏠', 'Homeowner DNO Letter Enquiry'],
  'callback-request': ['📞', 'Callback Request'],
};

function isAuthorized(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(String(req.headers.authorization || ''));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function when(value) {
  return new Date(value).toLocaleString('en-GB', {
    timeZone: 'Europe/London', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

export default async function handler(req, res) {
  if (!isAuthorized(req)) return res.status(401).json({ error: 'Unauthorized' });
  if (!leadsWebhookUrl()) return res.status(500).json({ error: 'SLACK_LEADS_WEBHOOK_URL is not set.' });

  try {
    await ensureSubmissionTable();
    await ensureCallbackRequestTable();
    await sql`
      CREATE TABLE IF NOT EXISTS slack_lead_posts (
        id TEXT PRIMARY KEY,
        posted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    const rows = await sql`
      SELECT * FROM (
        SELECT s.id, s.form_type, s.applicant_name AS name, s.applicant_email AS email,
               s.applicant_phone AS phone, s.project_postcode AS postcode, s.payload, s.created_at
        FROM dno_form_submissions s
        WHERE s.form_type IN ('contact-enquiry', 'homeowner-dno-letter')
          AND s.created_at > NOW() - make_interval(days => ${DAYS})
        UNION ALL
        SELECT c.id, 'callback-request', c.name, NULL, c.phone, NULL, '{}'::jsonb, c.created_at
        FROM callback_request c
        WHERE c.created_at > NOW() - make_interval(days => ${DAYS})
      ) leads
      WHERE NOT EXISTS (SELECT 1 FROM slack_lead_posts p WHERE p.id = leads.id)
      ORDER BY created_at
      LIMIT ${LIMIT}
    `;

    const counts = { posted: 0, failed: 0, byType: {} };
    for (const row of rows) {
      const p = row.payload || {};
      const [icon, title] = TITLES[row.form_type] || ['📝', row.form_type];
      try {
        await postLeadToSlack({
          headline: `${icon} ${title}: ${row.name || 'Unknown name'} (earlier lead)`,
          fields: [
            ['Name', row.name],
            ['Email', row.email],
            ['Phone', row.phone],
            ['Postcode', row.postcode],
            ['Installation type', p.installationType],
            ['Situation', p.situation],
            ['DNO', p.dno],
            ['Source page', p.sourcePage],
            ['Notes', p.notes],
          ],
          footer: `Received ${when(row.created_at)}  •  ID ${row.id}`,
        });
        await sql`INSERT INTO slack_lead_posts (id) VALUES (${row.id}) ON CONFLICT DO NOTHING`;
        counts.posted += 1;
        counts.byType[row.form_type] = (counts.byType[row.form_type] || 0) + 1;
      } catch (error) {
        console.error(`Lead backfill post failed for ${row.id}:`, error);
        counts.failed += 1;
      }
    }
    return res.status(200).json({ success: true, days: DAYS, found: rows.length, ...counts });
  } catch (error) {
    console.error('Leads backfill error:', error);
    return res.status(500).json({ error: 'Leads backfill failed.' });
  }
}
