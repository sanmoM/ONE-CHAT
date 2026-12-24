import dns from 'node:dns/promises';
import net from 'node:net';
import tls from 'node:tls';
import { dataStore } from '../store/dataStore';

export interface ResolvedSmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  appPublicUrl?: string;
}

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

function formatFromHeader(fromName: string, fromEmail: string, fallbackUser: string): string {
  const email = stripHeaderCrLf(fromEmail || fallbackUser);
  const name = stripHeaderCrLf(fromName).replace(/["<>]/g, '');
  if (!name) return email;
  if (email.includes('<') && email.includes('>')) return email;
  return `"${name}" <${email}>`;
}

function isBlockedIpAddress(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  const mappedV4 = normalized.startsWith('::ffff:') ? normalized.slice(7) : normalized;

  if (net.isIPv4(mappedV4)) {
    const parts = mappedV4.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }

  if (net.isIPv6(normalized)) {
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) {
      return true;
    }
    return false;
  }

  return true;
}

export async function validateSafeSmtpHost(host: string): Promise<string> {
  const cleanHost = stripHeaderCrLf(host).toLowerCase();
  if (!cleanHost) {
    throw new Error('SMTP host is required.');
  }
  if (/[:/\\?\s#@]/.test(cleanHost) || cleanHost.includes('://')) {
    throw new Error('Enter only the SMTP hostname (for example: smtp.gmail.com).');
  }
  if (!/^[a-z0-9.-]+$/.test(cleanHost) || cleanHost.startsWith('.') || cleanHost.endsWith('.')) {
    throw new Error('Invalid SMTP hostname format.');
  }
  if (process.env.ALLOW_PRIVATE_SMTP_HOST === 'true') {
    return cleanHost;
  }
  if (cleanHost === 'localhost' || cleanHost.endsWith('.localhost') || cleanHost.endsWith('.local')) {
    throw new Error('Private or localhost SMTP hosts are not allowed.');
  }
  if (net.isIP(cleanHost)) {
    if (isBlockedIpAddress(cleanHost)) {
      throw new Error('Private, loopback, or link-local IP addresses are not allowed for SMTP.');
    }
    return cleanHost;
  }
  let addresses: Array<{ address: string }>;
  try {
    addresses = await dns.lookup(cleanHost, { all: true });
  } catch {
    throw new Error(`Could not resolve SMTP host "${cleanHost}". Please verify the hostname.`);
  }
  if (!addresses.length) {
    throw new Error(`SMTP host "${cleanHost}" did not resolve to any IP address.`);
  }
  for (const entry of addresses) {
    if (isBlockedIpAddress(entry.address)) {
      throw new Error(`SMTP host "${cleanHost}" resolves to a restricted network address.`);
    }
  }
  return cleanHost;
}

export async function resolveEmailDeliveryConfig(workspaceId?: string): Promise<{
  mode: 'smtp' | 'resend' | 'none';
  source: 'panel' | 'env' | 'none';
  smtp?: ResolvedSmtpConfig;
}> {
  if (workspaceId) {
    const wsSmtp = await dataStore.getSmtpConfig(workspaceId);
    if (wsSmtp.enabled && wsSmtp.host && wsSmtp.user && wsSmtp.password) {
      return {
        mode: 'smtp',
        source: 'panel',
        smtp: {
          host: wsSmtp.host,
          port: wsSmtp.port || 587,
          secure: Boolean(wsSmtp.secure || wsSmtp.port === 465),
          user: wsSmtp.user,
          pass: wsSmtp.password,
          from: formatFromHeader(wsSmtp.fromName, wsSmtp.fromEmail, wsSmtp.user),
          appPublicUrl: wsSmtp.appPublicUrl || '',
        },
      };
    }
  }

  const anyPanel = await dataStore.getAnyActiveSmtpConfig();
  if (anyPanel) {
    return {
      mode: 'smtp',
      source: 'panel',
      smtp: {
        host: anyPanel.host,
        port: anyPanel.port || 587,
        secure: Boolean(anyPanel.secure || anyPanel.port === 465),
        user: anyPanel.user,
        pass: anyPanel.password,
        from: formatFromHeader(anyPanel.fromName, anyPanel.fromEmail, anyPanel.user),
        appPublicUrl: anyPanel.appPublicUrl || '',
      },
    };
  }

  if (process.env.RESEND_API_KEY?.trim()) {
    return { mode: 'resend', source: 'env' };
  }

  if (
    process.env.SMTP_HOST?.trim() &&
    process.env.SMTP_USER?.trim() &&
    process.env.SMTP_PASS?.trim()
  ) {
    const port = Number(process.env.SMTP_PORT) || 587;
    const user = process.env.SMTP_USER.trim();
    return {
      mode: 'smtp',
      source: 'env',
      smtp: {
        host: process.env.SMTP_HOST.trim(),
        port,
        secure: process.env.SMTP_SECURE === 'true' || port === 465,
        user,
        pass: process.env.SMTP_PASS.trim(),
        from: stripHeaderCrLf(process.env.SMTP_FROM?.trim() || process.env.EMAIL_FROM?.trim() || user),
        appPublicUrl: process.env.APP_PUBLIC_URL?.trim() || '',
      },
    };
  }

  return { mode: 'none', source: 'none' };
}

export async function isEmailDeliveryConfigured(workspaceId?: string): Promise<boolean> {
  const resolved = await resolveEmailDeliveryConfig(workspaceId);
  return resolved.mode !== 'none';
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

export async function sendViaSmtp(
  params: {
    to: string;
    subject: string;
    html: string;
    text: string;
  },
  config: ResolvedSmtpConfig
): Promise<void> {
  const host = await validateSafeSmtpHost(config.host);
  const port = Number(config.port) || 587;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('SMTP port must be between 1 and 65535.');
  }
  const user = stripHeaderCrLf(config.user);
  const pass = String(config.pass || '');
  if (!user || !pass) {
    throw new Error('SMTP username and password are required.');
  }
  const from = stripHeaderCrLf(config.from || user);
  const to = stripHeaderCrLf(params.to);
  const subject = stripHeaderCrLf(params.subject);
  const secureDirect = Boolean(config.secure || port === 465);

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
        ? tls.connect({ host, port, servername: host, rejectUnauthorized: true })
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
    let ehlo = await expectCmd('EHLO relaydesk.local', [250]);

    if (!secureDirect && /STARTTLS/i.test(ehlo.text)) {
      await expectCmd('STARTTLS', [220]);
      reader.detach();
      socket = await new Promise<tls.TLSSocket>((resolve, reject) => {
        const tlsSock = tls.connect({ socket, servername: host, rejectUnauthorized: true });
        tlsSock.once('error', reject);
        tlsSock.once('secureConnect', () => resolve(tlsSock));
      });
      reader = createReader(socket);
      ehlo = await expectCmd('EHLO relaydesk.local', [250]);
    }

    const supportsLogin = /AUTH\b[^\r\n]*\bLOGIN\b/i.test(ehlo.text);
    const supportsPlain = /AUTH\b[^\r\n]*\bPLAIN\b/i.test(ehlo.text);
    if (!supportsLogin && supportsPlain) {
      const plainToken = Buffer.from(`\0${user}\0${pass}`, 'utf8').toString('base64');
      await expectCmd(`AUTH PLAIN ${plainToken}`, [235]);
    } else {
      await expectCmd('AUTH LOGIN', [334]);
      await expectCmd(Buffer.from(user, 'utf8').toString('base64'), [334]);
      await expectCmd(Buffer.from(pass, 'utf8').toString('base64'), [235]);
    }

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
  workspaceId?: string;
}): Promise<{ delivered: boolean; provider: 'resend' | 'smtp' | 'none'; error?: string }> {
  const resolved = await resolveEmailDeliveryConfig(params.workspaceId);
  if (resolved.mode === 'none') {
    return { delivered: false, provider: 'none' };
  }

  const subject = 'Reset your RelayDesk password';
  const html = buildResetEmailHtml(params);
  const text = buildResetEmailText(params);

  try {
    if (resolved.mode === 'resend') {
      await sendViaResend({ to: params.to, subject, html, text });
      return { delivered: true, provider: 'resend' };
    }
    if (resolved.smtp) {
      await sendViaSmtp({ to: params.to, subject, html, text }, resolved.smtp);
      return { delivered: true, provider: 'smtp' };
    }
    return { delivered: false, provider: 'none' };
  } catch (err) {
    return {
      delivered: false,
      provider: resolved.mode,
      error: err instanceof Error ? err.message : 'Failed to send password reset email.',
    };
  }
}

export async function sendSmtpTestEmail(params: {
  to: string;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
  fromName: string;
  fromEmail: string;
}): Promise<void> {
  const safeTo = escapeHtml(params.to);
  const safeHost = escapeHtml(params.host);
  const subject = 'RelayDesk SMTP Configuration Test';
  const html = [
    '<!DOCTYPE html>',
    '<html lang="en"><head><meta charset="utf-8"></head>',
    '<body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;color:#0f172a;">',
    '<div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:28px;">',
    '<h2 style="margin:0 0 10px;font-size:18px;color:#0f172a;">SMTP connection verified</h2>',
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#334155;">This test email confirms that your RelayDesk panel SMTP settings (<strong>${safeHost}:${params.port}</strong>) are working properly.</p>`,
    `<p style="margin:0;font-size:12px;color:#64748b;">Sent to ${safeTo} at ${escapeHtml(new Date().toUTCString())}.</p>`,
    '</div></body></html>',
  ].join('');
  const text = `RelayDesk SMTP connection verified for ${params.host}:${params.port}. Sent to ${params.to} at ${new Date().toUTCString()}.`;

  await sendViaSmtp(
    { to: params.to, subject, html, text },
    {
      host: params.host,
      port: params.port,
      secure: params.secure,
      user: params.user,
      pass: params.password,
      from: formatFromHeader(params.fromName, params.fromEmail, params.user),
    }
  );
}
