import { Router } from 'express';
import { z } from 'zod';
import { getWorkspaceId, requireAuth, requireSameOriginOrHeader } from '../middleware/auth';
import { dataStore } from '../store/dataStore';

const router = Router();

const createContactSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().max(180),
  phone: z.string().trim().max(60),
  company: z.string().trim().max(120).optional(),
  location: z.string().trim().max(120),
  lifecycleStage: z.enum(['Lead', 'Customer', 'VIP', 'At Risk']),
  channel: z.enum(['whatsapp', 'instagram', 'facebook', 'telegram', 'tiktok', 'linkedin', 'webchat']),
  handle: z.string().trim().min(1).max(140),
});

const updateContactSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  email: z.string().trim().max(180).optional(),
  phone: z.string().trim().max(60).optional(),
  company: z.string().trim().max(120).optional(),
  location: z.string().trim().max(120).optional(),
  lifecycleStage: z.enum(['Lead', 'Customer', 'VIP', 'At Risk']).optional(),
  customFields: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(80),
        key: z.string().trim().min(1).max(80),
        value: z.string().trim().max(240),
      })
    )
    .optional(),
  identities: z
    .array(
      z.object({
        channel: z.enum([
          'whatsapp',
          'instagram',
          'facebook',
          'telegram',
          'tiktok',
          'linkedin',
          'webchat',
        ]),
        handle: z.string().trim().min(1).max(140),
        verified: z.boolean(),
      })
    )
    .optional(),
});

const addNoteSchema = z.object({
  authorName: z.string().trim().min(1).max(120),
  content: z.string().trim().min(1).max(2000),
});

const tagsSchema = z.object({
  tags: z.array(z.string().trim().min(1).max(60)),
});

router.get('/', requireAuth, async (req, res) => {
  const workspaceId = getWorkspaceId(req);
  const contacts = await dataStore.listContacts(workspaceId);
  return res.json(contacts);
});

router.post('/', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const parsed = createContactSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid contact payload' });
  }
  const workspaceId = getWorkspaceId(req);
  const created = await dataStore.createContact(workspaceId, parsed.data);
  return res.status(201).json(created);
});

router.patch('/:id', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const parsed = updateContactSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid contact update' });
  }
  const workspaceId = getWorkspaceId(req);
  const updated = await dataStore.updateContact(workspaceId, String(req.params.id), parsed.data);
  if (!updated) {
    return res.status(404).json({ message: 'Contact not found' });
  }
  return res.json(updated);
});

router.post('/:id/notes', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const parsed = addNoteSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Invalid note payload' });
  }
  const workspaceId = getWorkspaceId(req);
  const updated = await dataStore.addContactNote(workspaceId, String(req.params.id), parsed.data);
  if (!updated) {
    return res.status(404).json({ message: 'Contact not found' });
  }
  return res.json(updated);
});

router.put('/:id/tags', requireAuth, requireSameOriginOrHeader, async (req, res) => {
  const parsed = tagsSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: 'Invalid tags list' });
  }
  const workspaceId = getWorkspaceId(req);
  const updated = await dataStore.updateContact(workspaceId, String(req.params.id), {
    tags: parsed.data.tags,
  });
  if (!updated) {
    return res.status(404).json({ message: 'Contact not found' });
  }
  return res.json(updated);
});

export default router;
