// Sends transactional email. Uses Resend when RESEND_API_KEY is set, and
// falls back to Brevo otherwise, so the switch happens as soon as the key is
// added in Vercel. Callers pass one message shape:
//   { sender: { name, email }, to: [{ email, name }], replyTo?: { email, name },
//     subject, htmlContent }
// The sender address must be on a domain verified in Resend.

export function emailConfigured() {
  return Boolean(process.env.RESEND_API_KEY || process.env.BREVO_API_KEY);
}

function address({ email, name }) {
  return name ? `${String(name).replace(/[<>"]/g, '')} <${email}>` : email;
}

async function sendWithResend(message) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: address(message.sender),
      to: message.to.map((t) => t.email),
      ...(message.replyTo ? { reply_to: message.replyTo.email } : {}),
      subject: message.subject,
      html: message.htmlContent,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
}

async function sendWithBrevo(message) {
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': process.env.BREVO_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(message),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Brevo ${res.status}: ${await res.text()}`);
}

export async function sendEmail(message) {
  if (!message.to?.length) return;
  if (process.env.RESEND_API_KEY) return sendWithResend(message);
  if (process.env.BREVO_API_KEY) return sendWithBrevo(message);
  throw new Error('Email service not configured.');
}
