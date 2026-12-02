// Posts website leads (contact enquiries, callback requests, homeowner DNO
// letter enquiries) to the #website-leads channel as they arrive. Abandoned
// DNO applications also go there via slack-digest.js. Completed DNO
// applications stay in the main channel (SLACK_WEBHOOK_URL).

export function leadsWebhookUrl() {
  return process.env.SLACK_LEADS_WEBHOOK_URL || '';
}

function esc(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// fields: [[label, value], ...]; empty values are skipped.
export async function postLeadToSlack({ headline, fields, footer }) {
  const url = leadsWebhookUrl();
  if (!url) return false;

  const filled = fields
    .map(([label, value]) => [label, String(value ?? '').trim()])
    .filter(([, value]) => value);

  const blocks = [
    { type: 'header', text: { type: 'plain_text', text: headline.slice(0, 150), emoji: true } },
  ];
  for (let i = 0; i < filled.length; i += 10) {
    blocks.push({
      type: 'section',
      fields: filled.slice(i, i + 10).map(([label, value]) => ({
        type: 'mrkdwn',
        text: `*${esc(label)}*\n${label === 'Email' ? `<mailto:${value}|${esc(value)}>` : esc(value).slice(0, 1900)}`,
      })),
    });
  }
  if (footer) {
    blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: esc(footer) }] });
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: headline, blocks }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Slack ${res.status}: ${await res.text()}`);
  return true;
}
