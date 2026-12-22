import net from 'node:net';
import tls from 'node:tls';

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripHeaderCrLf(raw: string): string {
  return String(raw || '').replace(/[\r\n]+/g, ' ').trim();
}

export function isEmailDeliveryConfigured(): boolean {
  const hasResend = Boolean(process.env.RESEND_API_KEY?.trim());
  const hasSmtp = Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
  return hasResend || hasSmtp;
}

function buildResetEmailHtml(params: { name: string; resetUrl: string; expiresMinutes: number }): string {
  const safeName = escapeHtml(params.name || 'there');
  const safeUrl = escapeHtml(params.resetUrl);
  return [
    '<!DOCTYPE html>',
    '<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>',
    '<body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;color:#0f172a;">',
    '<div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:32px;">',
    '<h2 style="margin:0 0 12px;font-size:20px;color:#0f172a;">Reset your RelayDesk password</h2>',
    `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">Hi ${safeName}, we received a request to reset the password for your RelayDesk account.</p>`,
    '<p style="margin:0 0 24px;">',
    `<a href="${safeUrl}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:8px;">Reset Password</a>`,
    '</p>',
    `<p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:#475569;">Or copy and paste this link into your browser:</p>`,
    `<p style="margin:0 0 20px;font-size:12px;word-break:break-all;color:#2563eb;">${safeUrl}</p>`,
    `<p style="margin:0;font-size:12px;color:#64748b;">This link will expire in ${params.expiresMinutes} minutes and can only be used once. If you did not request a password reset, you can safely ignore this email.</p>`,
    '</div></body></html>',
  ].join('');
}

function buildResetEmailText(params: { name: string; resetUrl: string; expiresMinutes: number }): string {
  return [
    `Hi ${params.name || 'there'},`,
    '',
    'We received a request to reset the password for your RelayDesk account.',
    'Open the link below to choose a new password:',
    params.resetUrl,
    '',
    `This link expires in ${params.expiresMinutes} minutes and can only be used once.`,
    'If you did not request this, you can safely ignore this email.',
  ].join('\n');
}

async function sendViaResend(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY?.trim() || '';
  const from =
    process.env.EMAIL_FROM?.trim() ||
    process.env.SMTP_FROM?.trim() ||
    'RelayDesk <onboarding@resend.dev>';

  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: stripHeaderCrLf(from),
      to: [stripHeaderCrLf(params.to)],
      subject: stripHeaderCrLf(params.subject),
      html: params.html,
      text: params.text,
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Email provider rejected request (HTTP ${resp.status}): ${errText.slice(0, 180)}`);
  }
}

function dotStuff(content: string): string {
  return content.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
}

async function sendViaSmtp(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<void> {
  const host = process.env.SMTP_HOST?.trim() || '';
  const port = Number(process.env.SMTP_PORT) || 587;
  const user = process.env.SMTP_USER?.trim() || '';
  const pass = process.env.SMTP_PASS?.trim() || '';
  const from = stripHeaderCrLf(process.env.SMTP_FROM?.trim() || process.env.EMAIL_FROM?.trim() || user);
  const to = stripHeaderCrLf(params.to);
  const subject = stripHeaderCrLf(params.subject);
  const secureDirect =
    process.env.SMTP_SECURE === 'true' || port === 465;

  const boundary = `relaydesk_${Date.now().toString(16)}`;
  const rawMessage = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="utf-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    params.text,
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="utf-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    params.html,
    '',
    `--${boundary}--`,
  ].join('\r\n');

  const openSocket = (): Promise<net.Socket | tls.TLSSocket> =>
    new Promise((resolve, reject) => {
      const sock = secureDirect
        ? tls.connect({ host, port, servername: host })
        : net.connect({ host, port });
      sock.setTimeout(15000);
      sock.once('error', reject);
      sock.once('timeout', () => {
        sock.destroy(new Error('SMTP connection timed out.'));
      });
      sock.once(secureDirect ? 'secureConnect' : 'connect', () => resolve(sock));
    });

  let socket: net.Socket | tls.TLSSocket = await openSocket();

  const createReader = (sock: net.Socket | tls.TLSSocket) => {
    let buffer = '';
    const waiters: Array<{ resolve: (line: string) => void; reject: (err: Error) => void }> = [];

    const onData = (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      while (true) {
        const idx = buffer.indexOf('\n');
        if (idx === -1) break;
        const line = buffer.slice(0, idx).replace(/\r$/, '');
        buffer = buffer.slice(idx + 1);
        const w = waiters.shift();
        if (w) w.resolve(line);
      }
    };
    const onErr = (err: Error) => {
      while (waiters.length) waiters.shift()!.reject(err);
    };
    sock.on('data', onData);
    sock.on('error', onErr);

    const readResponse = async (): Promise<{ code: number; text: string }> => {
      const lines: string[] = [];
      while (true) {
        const line = await new Promise<string>((resolve, reject) => {
          const idx = buffer.indexOf('\n');
          if (idx !== -1) {
            const next = buffer.slice(0, idx).replace(/\r$/, '');
            buffer = buffer.slice(idx + 1);
            resolve(next);
            return;
          }
          waiters.push({ resolve, reject });
        });
        lines.push(line);
        if (/^\d{3} /.test(line)) {
          return { code: Number(line.slice(0, 3)), text: lines.join('\n') };
        }
      }
    };

    const detach = () => {
      sock.off('data', onData);
      sock.off('error', onErr);
    };

    return { readResponse, detach };
  };

  let reader = createReader(socket);
  const expectCmd = async (cmd: string | null, okCodes: number[]) => {
    if (cmd !== null) {
      socket.write(`${cmd}\r\n`);
    }
    const resp = await reader.readResponse();
    if (!okCodes.includes(resp.code)) {
      throw new Error(`SMTP error (${resp.code}): ${resp.text}`);
    }
    return resp;
  };

  try {
    await expectCmd(null, [220]);
    const ehlo = await expectCmd('EHLO relaydesk.local', [250]);

    if (!secureDirect && /STARTTLS/i.test(ehlo.text)) {
      await expectCmd('STARTTLS', [220]);
      reader.detach();
      socket = await new Promise<tls.TLSSocket>((resolve, reject) => {
        const tlsSock = tls.connect({ socket, servername: host });
        tlsSock.once('error', reject);
        tlsSock.once('secureConnect', () => resolve(tlsSock));
      });
      reader = createReader(socket);
      await expectCmd('EHLO relaydesk.local', [250]);
    }

    await expectCmd('AUTH LOGIN', [334]);
    await expectCmd(Buffer.from(user, 'utf8').toString('base64'), [334]);
    await expectCmd(Buffer.from(pass, 'utf8').toString('base64'), [235]);
    const envelopeFrom = (from.match(/<([^>]+)>/)?.[1] || from).trim();
    await expectCmd(`MAIL FROM:<${envelopeFrom}>`, [250]);
    await expectCmd(`RCPT TO:<${to}>`, [250, 251]);
    await expectCmd('DATA', [354]);
    socket.write(`${dotStuff(rawMessage)}\r\n.\r\n`);
    const dataResp = await reader.readResponse();
    if (dataResp.code !== 250) {
      throw new Error(`SMTP DATA failed (${dataResp.code}): ${dataResp.text}`);
    }
    socket.write('QUIT\r\n');
  } finally {
    reader.detach();
    socket.end();
  }
}

export async function sendPasswordResetEmail(params: {
  to: string;
  name: string;
  resetUrl: string;
  expiresMinutes: number;
}): Promise<{ delivered: boolean; provider: 'resend' | 'smtp' | 'none'; error?: string }> {
  if (!isEmailDeliveryConfigured()) {
    return { delivered: false, provider: 'none' };
  }

  const subject = 'Reset your RelayDesk password';
  const html = buildResetEmailHtml(params);
  const text = buildResetEmailText(params);

  try {
    if (process.env.RESEND_API_KEY?.trim()) {
      await sendViaResend({ to: params.to, subject, html, text });
      return { delivered: true, provider: 'resend' };
    }
    await sendViaSmtp({ to: params.to, subject, html, text });
    return { delivered: true, provider: 'smtp' };
  } catch (err) {
    return {
      delivered: false,
      provider: process.env.RESEND_API_KEY?.trim() ? 'resend' : 'smtp',
      error: err instanceof Error ? err.message : 'Failed to send password reset email.',
    };
  }
}
