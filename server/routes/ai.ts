import { Router } from 'express';
import { z } from 'zod';
import { getWorkspaceId, requireAuth, requireSameOriginOrHeader } from '../middleware/auth';
import { dataStore } from '../store/dataStore';

const router = Router();

const aiSettingsSchema = z.object({
  enabled: z.boolean(),
  tone: z.enum(['Professional', 'Friendly', 'Concise']),
  replySuggestions: z.boolean(),
  autoReplyEnabled: z.boolean(),
  autoSummary: z.boolean(),
  autoTranslate: z.boolean(),
  targetLanguage: z.string().trim().min(2).max(60),
  sentimentAlerts: z.boolean(),
  intentDetection: z.boolean(),
  humanHandoffEnabled: z.boolean(),
  handoffKeywords: z.array(z.string().trim().min(1).max(60)),
  handoffTeam: z.string().trim().min(1).max(80),
  confidenceThreshold: z.number().min(0).max(1),
});

const knowledgeSchema = z.object({
  title: z.string().trim().min(2).max(160),
  category: z.string().trim().min(2).max(80),
  content: z.string().trim().min(5).max(8000),
});

router.get('/overview', requireAuth, async (req, res) => {
  const workspaceId = getWorkspaceId(req);
  const bundle = await dataStore.getAiBundle(workspaceId);
  return res.json(bundle);
});

router.put('/settings', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const parsed = aiSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid AI settings' });
  }
  const workspaceId = getWorkspaceId(req);
  const updated = await dataStore.updateAiSettings(workspaceId, parsed.data);
  return res.json(updated);
});

router.post('/knowledge', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const parsed = knowledgeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid knowledge item' });
  }
  const workspaceId = getWorkspaceId(req);
  const created = await dataStore.addAiKnowledge(workspaceId, parsed.data);
  return res.status(201).json(created);
});

router.delete('/knowledge/:id', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const workspaceId = getWorkspaceId(req);
  await dataStore.deleteAiKnowledge(workspaceId, String(req.params.id));
  return res.json({ ok: true });
});

export default router;
