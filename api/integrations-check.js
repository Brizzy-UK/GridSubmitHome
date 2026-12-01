import { timingSafeEqual } from 'node:crypto';

// Checks the services a form submission depends on, from inside the deployed
// site, so problems can be diagnosed without the Vercel dashboard. Run via
// the "Integrations check" GitHub Action. The repo is public, so this must
// only ever return pass/fail, status codes and counts: no names, emails,
// subjects or secrets.

function isAuthorized(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(String(req.headers.authorization || ''));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function tokenShape(value) {
  if (!value) return 'missing';
  const v = String(value);
  return `${v.length} chars, starts "${v.slice(0, 3)}"${/\s/.test(v) ? ', contains whitespace' : ''}`;
}

async function safeText(res) {
  try {
    return (await res.text()).slice(0, 300);
  } catch (error) {
    return '';
  }
}

async function checkClickUp() {
  const token = process.env.CLICKUP_API_TOKEN;
  const result = { token: tokenShape(token) };
  if (!token) return result;
  try {
    const res = await fetch('https://api.clickup.com/api/v2/user', {
      headers: { Authorization: token },
      signal: AbortSignal.timeout(8000),
    });
    result.userStatus = res.status;
    if (!res.ok) result.userError = await safeText(res);
    const list = await fetch(`https://api.clickup.com/api/v2/list/${process.env.CLICKUP_LIST_ID || '901522362345'}`, {
      headers: { Authorization: token },
      signal: AbortSignal.timeout(8000),
    });
    result.listStatus = list.status;
    if (!list.ok) result.listError = await safeText(list);
  } catch (error) {
    result.error = String(error.message || error);
  }
  return result;
}

async function checkBrevo() {
  const key = process.env.BREVO_API_KEY;
  const result = { key: tokenShape(key) };
  if (!key) return result;
  const headers = { 'api-key': key, accept: 'application/json' };
  try {
    const account = await fetch('https://api.brevo.com/v3/account', { headers, signal: AbortSignal.timeout(8000) });
    result.accountStatus = account.status;
    if (account.ok) {
      const data = await account.json();
      result.plans = (data.plan || []).map((p) => ({ type: p.type, credits: p.credits, creditsType: p.creditsType }));
    } else {
      result.accountError = await safeText(account);
    }

    // Counts only: event type -> number and latest date, last 7 days.
    const events = await fetch('https://api.brevo.com/v3/smtp/statistics/events?limit=100&days=7&sort=desc', {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    result.eventsStatus = events.status;
    if (events.ok) {
      const { events: list = [] } = await events.json();
      const summary = {};
      for (const e of list) {
        const s = (summary[e.event] ||= { count: 0, latest: e.date });
        s.count += 1;
        if (e.date > s.latest) s.latest = e.date;
      }
      result.eventsLast7Days = summary;
      result.reasons = [...new Set(list.map((e) => e.reason).filter(Boolean))]
        .map((r) => String(r).replace(/[^\s<>@]+@[^\s<>@]+/g, '[email]').slice(0, 200))
        .slice(0, 5);
    } else {
      result.eventsError = await safeText(events);
    }
  } catch (error) {
    result.error = String(error.message || error);
  }
  return result;
}

// A "sending access" Resend key can't list domains; that shows up as a
// restricted_api_key error and is fine. A full-access key lists each domain
// and whether it is verified, which sending from submit@ requires.
async function checkResend() {
  const key = process.env.RESEND_API_KEY;
  const result = { key: tokenShape(key), inUse: Boolean(key) };
  if (!key) return result;
  try {
    const res = await fetch('https://api.resend.com/domains', {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(8000),
    });
    result.domainsStatus = res.status;
    if (res.ok) {
      const { data = [] } = await res.json();
      result.domains = data.map((d) => ({ name: d.name, status: d.status }));
    } else {
      result.domainsError = await safeText(res);
    }
  } catch (error) {
    result.error = String(error.message || error);
  }
  return result;
}

export default async function handler(req, res) {
  if (!isAuthorized(req)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const [clickup, resend, brevo] = await Promise.all([checkClickUp(), checkResend(), checkBrevo()]);
  return res.status(200).json({
    env: process.env.VERCEL_ENV || null,
    blobToken: process.env.BLOB_READ_WRITE_TOKEN ? 'set' : 'missing',
    clickup,
    resend,
    brevo,
  });
}
