import { NextFunction, Request, Response } from 'express';
import { dataStore } from '../store/dataStore';
import { verifyAuthToken } from '../utils/crypto';

export interface AuthContext {
  userId: string;
  sessionId: string;
  email: string;
  name: string;
  role: string;
  workspaceId: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export async function verifyBearerSession(rawToken: string): Promise<AuthContext | null> {
  const payload = verifyAuthToken(rawToken);
  if (!payload || payload.kind === '2fa') {
    return null;
  }
  const session = await dataStore.findSessionByToken(rawToken);
  if (!session || session.userId !== payload.uid) {
    return null;
  }
  const user = await dataStore.findUserById(payload.uid);
  if (!user) {
    return null;
  }
  return {
    userId: user.id,
    sessionId: session.id,
    email: user.email,
    name: user.name,
    role: user.role,
    workspaceId: user.workspaceId,
  };
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.header('authorization');
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Authentication required. Please sign in.' });
  }
  const token = header.slice('Bearer '.length).trim();
  const ctx = await verifyBearerSession(token);
  if (!ctx) {
    return res.status(401).json({ message: 'Session expired or invalid. Please sign in again.' });
  }
  req.auth = ctx;
  return next();
}

export function getWorkspaceId(req: Request): string {
  const headerWs = req.header('x-workspace-id')?.trim();
  if (headerWs && /^[a-zA-Z0-9_-]{2,64}$/.test(headerWs)) {
    return headerWs;
  }
  return req.auth?.workspaceId || 'ws_acme';
}

export function requireSameOriginOrHeader(req: Request, res: Response, next: NextFunction) {
  const hasCustomHeader = req.header('x-requested-with') === 'XMLHttpRequest';
  const origin = req.header('origin');
  const host = req.header('x-forwarded-host') || req.header('host');
  let originMatchesHost = false;
  if (origin && host) {
    try {
      originMatchesHost = new URL(origin).host === host;
    } catch {
      originMatchesHost = false;
    }
  }
  if (!hasCustomHeader && !originMatchesHost) {
    return res.status(403).json({ message: 'Forbidden cross-origin mutation request.' });
  }
  return next();
}
