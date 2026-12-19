import { GoogleGenAI } from '@google/genai';
import { dataStore } from '../store/dataStore';
import type {
  AiBrainEntry,
  AiKnowledgeItem,
  AiSettings,
  AiUserProfile,
  Conversation,
  Message,
} from '../types';

const PRIMARY_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_MODEL = 'gemini-4-hydrogen';
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

let cachedClient: GoogleGenAI | null = null;
let cachedKey = '';

const BENGALI_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

function normalizeDigits(input: string): string {
  return input.replace(/[০-৯]/g, (d) => BENGALI_DIGITS[d] || d);
}

/**
 * Hard guarantee: removes ALL asterisk (*) characters from AI output
 * (bold, italic, bullet markers, or stray asterisks).
 */
export function stripAsterisks(text: string): string {
  if (!text) return '';
  return text
    .replace(/^\s*\*+\s+/gm, '- ')
    .replace(/\*+/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractLeadFieldsWithRegex(messages: Message[]): {
  phone?: string;
  email?: string;
} {
  const customerText = messages
    .filter((m) => m.senderType === 'customer' && !m.isInternalNote && m.content)
    .map((m) => m.content)
    .join('\n');

  const emailMatch = customerText.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  const email =
    emailMatch &&
    !/\.(local|invalid)$/i.test(emailMatch[0])
      ? emailMatch[0].trim().toLowerCase()
      : undefined;

  const normalized = normalizeDigits(customerText);
  const bdMobile = normalized.match(/(?:\+?880|0)1[3-9]\d{8}\b/);
  const genericPhone = bdMobile
    ? bdMobile[0]
    : normalized.match(/(?:\+?\d[\d\s\-()]{8,17}\d)/)?.[0]?.trim();

  let phone: string | undefined;
  if (genericPhone) {
    const digitsOnly = genericPhone.replace(/\D/g, '');
    if (digitsOnly.length >= 10 && digitsOnly.length <= 15) {
      phone = genericPhone.replace(/\s+/g, ' ').trim();
    }
  }

  return { phone, email };
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
        timeout: 25000,
      },
    });
    cachedKey = apiKey;
  }
  return cachedClient;
}

async function runInteractionWithFallback(params: {
  input: Parameters<GoogleGenAI['interactions']['create']>[0]['input'];
  system_instruction: string;
  response_format?: Parameters<GoogleGenAI['interactions']['create']>[0]['response_format'];
}) {
  const ai = getGeminiClient();
  const attempts: Array<{ model: string; thinking_level: 'minimal' | 'low'; timeout: number }> = [
    { model: PRIMARY_MODEL, thinking_level: 'minimal', timeout: 20000 },
    { model: FALLBACK_MODEL, thinking_level: 'low', timeout: 25000 },
  ];

  let lastError: unknown;
  for (const attempt of attempts) {
    try {
      return await ai.interactions.create(
        {
          model: attempt.model,
          input: params.input,
          system_instruction: params.system_instruction,
          generation_config: { thinking_level: attempt.thinking_level },
          store: false,
          ...(params.response_format ? { response_format: params.response_format } : {}),
        },
        { maxRetries: 1, timeout: attempt.timeout }
      );
    } catch (err) {
      lastError = err;
      const status = (err as { status?: number })?.status;
      if (status === 400 || status === 401 || status === 403) {
        break;
      }
    }
  }

  const errMsg = lastError instanceof Error ? lastError.message : 'Gemini AI request failed.';
  if (/API_KEY_INVALID|PERMISSION_DENIED|401|403/i.test(errMsg)) {
    throw new Error('Gemini API key is invalid or unauthorized. Please verify GEMINI_API_KEY.');
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(errMsg)) {
    throw new Error('Gemini AI rate limit reached. Please retry in a few seconds.');
  }
  throw new Error(errMsg);
}

function isAllowedRemoteImageHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === 'lookaside.fbsbx.com' ||
    lower.endsWith('.fbcdn.net') ||
    lower.endsWith('.fbsbx.com')
  );
}

async function resolveAttachmentImage(
  workspaceId: string,
  attachment?: Message['attachment']
): Promise<{ mime_type: string; data: string } | null> {
  if (!attachment || attachment.type !== 'image' || !attachment.url) {
    return null;
  }

  const rawUrl = attachment.url.trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const tgMatch = rawUrl.match(/^\/api\/telegram\/media\/([A-Za-z0-9_-]{6,220})(?:\?|$)/);
    if (tgMatch) {
      const fileId = tgMatch[1];
      const cfg = await dataStore.getTelegramConfig(workspaceId);
      const botToken = cfg.botToken?.trim() || process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
      if (!botToken) return null;

      const infoResp = await fetch(
        `https://api.telegram.org/bot${encodeURIComponent(botToken)}/getFile?file_id=${encodeURIComponent(fileId)}`,
        { method: 'GET', signal: controller.signal }
      );
      if (!infoResp.ok) return null;
      const infoJson = (await infoResp.json()) as {
        ok?: boolean;
        result?: { file_path?: string; file_size?: number };
      };
      const filePath = infoJson.result?.file_path || '';
      if (
        !infoJson.ok ||
        !filePath ||
        filePath.includes('..') ||
        filePath.includes('://') ||
        !/^[A-Za-z0-9_./-]+$/.test(filePath)
      ) {
        return null;
      }
      if (infoJson.result?.file_size && infoJson.result.file_size > MAX_IMAGE_BYTES) {
        return null;
      }

      const fileResp = await fetch(
        `https://api.telegram.org/file/bot${encodeURIComponent(botToken)}/${filePath}`,
        { method: 'GET', signal: controller.signal }
      );
      if (!fileResp.ok) return null;
      const contentType = (fileResp.headers.get('content-type') || 'image/jpeg')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const mimeType = ALLOWED_IMAGE_MIMES.has(contentType) ? contentType : 'image/jpeg';
      const buf = Buffer.from(await fileResp.arrayBuffer());
      if (buf.length === 0 || buf.length > MAX_IMAGE_BYTES) return null;
      return { mime_type: mimeType, data: buf.toString('base64') };
    }

    if (rawUrl.startsWith('https://')) {
      const parsed = new URL(rawUrl);
      if (!isAllowedRemoteImageHost(parsed.hostname)) {
        return null;
      }
      const resp = await fetch(parsed.toString(), { method: 'GET', signal: controller.signal });
      if (!resp.ok) return null;
      const contentType = (resp.headers.get('content-type') || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (!ALLOWED_IMAGE_MIMES.has(contentType)) return null;
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.length === 0 || buf.length > MAX_IMAGE_BYTES) return null;
      return { mime_type: contentType, data: buf.toString('base64') };
    }

    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function buildConversationTranscript(
  conversation: Conversation,
  contactName: string,
  targetMessageId?: string
): { transcript: string; focusMessage: Message | undefined; publicMessages: Message[] } {
  const publicMessages = [...conversation.messages]
    .filter((m) => !m.isInternalNote)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  let scopedMessages = publicMessages;
  let focusMessage: Message | undefined;

  if (targetMessageId) {
    const idx = publicMessages.findIndex((m) => m.id === targetMessageId);
    if (idx >= 0) {
      focusMessage = publicMessages[idx];
      scopedMessages = publicMessages.slice(0, idx + 1);
    }
  }

  if (!focusMessage) {
    focusMessage =
      [...scopedMessages].reverse().find((m) => m.senderType === 'customer') ||
      scopedMessages[scopedMessages.length - 1];
  }

  const recent = scopedMessages.slice(-20);
  const lines = recent.map((m) => {
    const speaker =
      m.senderType === 'customer'
        ? `User (${m.senderName || contactName})`
        : m.senderType === 'ai'
        ? `AI (${m.senderName || 'RelayDesk AI'})`
        : m.senderType === 'system'
        ? 'System'
        : `Agent (${m.senderName})`;
    const body = m.content?.trim() || '';
    const attachNote = m.attachment
      ? ` [Attachment: ${m.attachment.type} "${m.attachment.name}"]`
      : '';
    const marker = focusMessage && m.id === focusMessage.id ? '  <-- TARGET MESSAGE' : '';
    return `[${m.createdAt}] ${speaker}: ${body}${attachNote}${marker}`;
  });

  return {
    transcript: lines.join('\n') || '(No previous messages)',
    focusMessage,
    publicMessages,
  };
}

function formatKnowledgeContext(knowledge: AiKnowledgeItem[]): string {
  if (!knowledge.length) return 'None provided.';
  return knowledge
    .slice(0, 8)
    .map((k) => `- [${k.category}] ${k.title}: ${k.content}`)
    .join('\n');
}

function formatBrainContext(entries: AiBrainEntry[]): {
  factsText: string;
  humanMessagesText: string;
  instructionsText: string;
} {
  const facts = entries.filter((e) => e.kind === 'brain_fact');
  const humanMsgs = entries.filter((e) => e.kind === 'human_message');
  const instructions = entries.filter((e) => e.kind === 'instruction');

  const formatLine = (e: AiBrainEntry) => {
    const scopeTag = e.scope === 'user' ? '[For This Specific User]' : '[Global]';
    const langTag = e.language && e.language !== 'Auto' ? `[${e.language}]` : '';
    return `- ${scopeTag}${langTag} ${e.title}: ${e.content}`;
  };

  return {
    factsText: facts.length ? facts.slice(0, 20).map(formatLine).join('\n') : 'None added yet.',
    humanMessagesText: humanMsgs.length
      ? humanMsgs.slice(0, 15).map(formatLine).join('\n')
      : 'Use warm, natural human conversation style.',
    instructionsText: instructions.length
      ? instructions.slice(0, 10).map(formatLine).join('\n')
      : 'None added yet.',
  };
}

function isRealValue(value?: string): boolean {
  const v = (value || '').trim().toLowerCase();
  if (!v) return false;
  if (
    v === 'not provided' ||
    v === 'n/a' ||
    v === 'unknown' ||
    v === '-' ||
    v === '—' ||
    v.endsWith('@telegram.local') ||
    v.endsWith('@messenger.local') ||
    v.endsWith('@facebook.local')
  ) {
    return false;
  }
  return true;
}

function buildLeadStatusSection(profile: AiUserProfile | null, collectLeadInfo: boolean) {
  const savedName = isRealValue(profile?.collectedName) ? profile!.collectedName.trim() : '';
  const savedPhone = isRealValue(profile?.collectedPhone) ? profile!.collectedPhone.trim() : '';
  const savedEmail = isRealValue(profile?.collectedEmail) ? profile!.collectedEmail.trim() : '';
  const savedNotes = profile?.summaryNotes?.trim() || '';

  const missing: string[] = [];
  if (!savedName) missing.push('Full Name');
  if (!savedPhone) missing.push('Mobile Number');
  if (!savedEmail) missing.push('Email Address');

  const lines = [
    `Saved User Name: ${savedName || 'MISSING'}`,
    `Saved Mobile Number: ${savedPhone || 'MISSING'}`,
    `Saved Email Address: ${savedEmail || 'MISSING'}`,
  ];
  if (savedNotes) {
    lines.push(`Saved User Notes: ${savedNotes}`);
  }

  return {
    text: lines.join('\n'),
    missing,
    shouldAsk: collectLeadInfo && missing.length > 0,
  };
}

export interface GeneratedAiReplyResult {
  replyText: string;
  leadUpdated: boolean;
  extracted: {
    name?: string;
    phone?: string;
    email?: string;
    note?: string;
  };
}

export async function generateConversationAiReplyWithLeadCapture(params: {
  workspaceId: string;
  conversation: Conversation;
  contactName: string;
  settings: AiSettings;
  knowledge: AiKnowledgeItem[];
  targetMessageId?: string;
}): Promise<GeneratedAiReplyResult> {
  const { workspaceId, conversation, contactName, settings, knowledge, targetMessageId } = params;
  if (!settings.enabled) {
    throw new Error('AI Copilot is disabled in the AI module. Enable it in AI Assistant first.');
  }

  const collectLeadInfo = settings.collectLeadInfo !== false;
  const contactId = conversation.contactId;

  const [brainEntries, existingProfile, imageBlock] = await Promise.all([
    dataStore.listAiBrainEntries(workspaceId, { contactId, onlyActive: true }),
    dataStore.getAiUserProfile(workspaceId, contactId),
    (async () => {
      const { focusMessage } = buildConversationTranscript(
        conversation,
        contactName,
        targetMessageId
      );
      return resolveAttachmentImage(workspaceId, focusMessage?.attachment);
    })(),
  ]);

  const { transcript, publicMessages, focusMessage } = buildConversationTranscript(
    conversation,
    contactName,
    targetMessageId
  );

  // Immediately run fast regex capture so phone/email are never missed
  const regexExtracted = extractLeadFieldsWithRegex(publicMessages);
  const preSyncedProfile =
    regexExtracted.phone || regexExtracted.email
      ? await dataStore.upsertAiUserProfile(workspaceId, contactId, {
          conversationId: conversation.id,
          channel: conversation.channel,
          collectedPhone: regexExtracted.phone,
          collectedEmail: regexExtracted.email,
          sourceMessage: focusMessage?.content?.slice(0, 180),
        })
      : existingProfile;

  const brain = formatBrainContext(brainEntries);
  const leadStatus = buildLeadStatusSection(preSyncedProfile, collectLeadInfo);

  const systemInstruction = [
    'You are a real, warm, friendly human-like customer support team member using RelayDesk AI.',
    `Reply tone: ${settings.tone}.`,
    'STRICT NO-ASTERISK RULE: NEVER use the asterisk character (*) anywhere in your reply. No **bold**, no *italic*, no * bullet lists. Write plain, clean, natural chat text only.',
    'HUMAN STYLE RULE: Sound genuinely human, polite, empathetic, and natural — never robotic. Draw inspiration from the Human-Like Message Examples provided below.',
    'CRITICAL LANGUAGE RULE: Detect the exact language and script of the customer TARGET MESSAGE (the latest customer message). Use earlier messages for full conversation context, and write your entire reply in the exact same language and script as that TARGET MESSAGE (for example: Bengali/বাংলা, Banglish/Romanized Bengali, English, Arabic, Hindi, Spanish, French, etc.).',
    'CONTEXT & BRAIN RULE: Prioritize the AI Brain Knowledge, Custom Rules, and Workspace Knowledge Base below. Address attached screenshots/images if present. Do not repeat already-answered questions.',
    leadStatus.shouldAsk
      ? `LEAD INFO COLLECTION RULE: The following user details are still MISSING from our user database: ${leadStatus.missing.join(', ')}. First answer the user message helpfully, then at the end of the same message politely and naturally ask the user to share ONLY the details that are still missing and NOT already provided in the conversation or latest message. Do NOT ask again for any detail that is already saved or just shared by the customer.`
      : 'LEAD INFO RULE: All required user contact details are saved (or collection is disabled). Do NOT ask again for name, phone, or email.',
    'EXTRACTION RULE: Carefully inspect the customer messages and extract any real Name, Mobile Number, Email Address, or short useful fact/preference the customer explicitly shared about themselves. Leave a field empty string "" if the customer did NOT share it in the chat (do not copy generic display handles or placeholders).',
    'Return valid JSON matching the requested schema.',
  ].join('\n');

  const promptText = [
    `Channel: ${conversation.channel}`,
    `Display Handle / Name: ${contactName}`,
    `Thread Subject: ${conversation.subject}`,
    '',
    'AI Brain Custom Rules & Instructions:',
    brain.instructionsText,
    '',
    'AI Brain Manual Knowledge (Global + This User):',
    brain.factsText,
    '',
    'Human-Like Message Examples (mimic this warm natural tone):',
    brain.humanMessagesText,
    '',
    'Workspace Knowledge Base:',
    formatKnowledgeContext(knowledge),
    '',
    'Current Saved User Database Record:',
    leadStatus.text,
    '',
    'Previous Conversation Messages (chronological):',
    transcript,
    '',
    'Generate the reply (NO * character anywhere!) and extract any user-provided name, mobile number, email, and short note:',
  ].join('\n');

  const input = imageBlock
    ? [
        { type: 'image' as const, mime_type: imageBlock.mime_type, data: imageBlock.data },
        { type: 'text' as const, text: promptText },
      ]
    : promptText;

  const interaction = await runInteractionWithFallback({
    input,
    system_instruction: systemInstruction,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          reply: {
            type: 'string',
            description: 'Ready-to-send natural human chat reply with zero asterisk (*) characters.',
          },
          extractedName: {
            type: 'string',
            description: 'Customer full name explicitly provided in the chat, or empty string.',
          },
          extractedPhone: {
            type: 'string',
            description: 'Customer mobile/phone number explicitly provided in the chat, or empty string.',
          },
          extractedEmail: {
            type: 'string',
            description: 'Customer email address explicitly provided in the chat, or empty string.',
          },
          userNote: {
            type: 'string',
            description: 'Optional short 1-sentence summary note about what the user needs or prefers.',
          },
        },
        required: ['reply', 'extractedName', 'extractedPhone', 'extractedEmail'],
      },
    },
  });

  const rawText = interaction.output_text?.trim() || '';
  let reply = '';
  let extractedName = '';
  let extractedPhone = '';
  let extractedEmail = '';
  let userNote = '';

  try {
    const parsed = JSON.parse(rawText) as {
      reply?: unknown;
      extractedName?: unknown;
      extractedPhone?: unknown;
      extractedEmail?: unknown;
      userNote?: unknown;
    };
    if (typeof parsed.reply === 'string') reply = parsed.reply;
    if (typeof parsed.extractedName === 'string') extractedName = parsed.extractedName.trim();
    if (typeof parsed.extractedPhone === 'string') extractedPhone = parsed.extractedPhone.trim();
    if (typeof parsed.extractedEmail === 'string') extractedEmail = parsed.extractedEmail.trim();
    if (typeof parsed.userNote === 'string') userNote = parsed.userNote.trim();
  } catch {
    reply = rawText;
  }

  reply = stripAsterisks(reply);
  if (!reply) {
    throw new Error('AI did not return a reply. Please try again.');
  }

  const finalName = isRealValue(extractedName) ? extractedName.slice(0, 120) : '';
  const candidateModelPhone = normalizeDigits(extractedPhone || '').trim();
  const isCleanPhone = (p: string) =>
    /^[+\d][\d\s\-()]{6,22}$/.test(p) && p.replace(/\D/g, '').length >= 7 && p.replace(/\D/g, '').length <= 15;
  const rawPhone =
    regexExtracted.phone && isCleanPhone(regexExtracted.phone)
      ? regexExtracted.phone
      : isCleanPhone(candidateModelPhone)
      ? candidateModelPhone
      : '';
  const finalPhone = rawPhone ? rawPhone.slice(0, 40) : '';
  const rawEmail = (extractedEmail || regexExtracted.email || '').trim().toLowerCase();
  const finalEmail =
    rawEmail && /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(rawEmail) && !/\.(local|invalid)$/.test(rawEmail)
      ? rawEmail
      : '';
  const finalNote = stripAsterisks(userNote).slice(0, 400);

  const hasLeadData = Boolean(
    finalName || finalPhone || finalEmail || finalNote || regexExtracted.phone || regexExtracted.email
  );
  let leadUpdated = Boolean(regexExtracted.phone || regexExtracted.email);

  if (hasLeadData || !existingProfile) {
    await dataStore.upsertAiUserProfile(workspaceId, contactId, {
      conversationId: conversation.id,
      channel: conversation.channel,
      collectedName: finalName || undefined,
      collectedPhone: finalPhone || undefined,
      collectedEmail: finalEmail || undefined,
      summaryNotes: finalNote || undefined,
      sourceMessage: focusMessage?.content?.slice(0, 180),
    });
    if (finalName || finalPhone || finalEmail || finalNote) {
      leadUpdated = true;
    }
  }

  return {
    replyText: reply,
    leadUpdated,
    extracted: {
      name: finalName || undefined,
      phone: finalPhone || undefined,
      email: finalEmail || undefined,
      note: finalNote || undefined,
    },
  };
}

export async function generateConversationAiReply(params: {
  workspaceId: string;
  conversation: Conversation;
  contactName: string;
  settings: AiSettings;
  knowledge: AiKnowledgeItem[];
  targetMessageId?: string;
}): Promise<string> {
  const result = await generateConversationAiReplyWithLeadCapture(params);
  return result.replyText;
}

export async function generateConversationSuggestions(params: {
  workspaceId: string;
  conversation: Conversation;
  contactName: string;
  settings: AiSettings;
  knowledge: AiKnowledgeItem[];
}): Promise<string[]> {
  const { workspaceId, conversation, contactName, settings, knowledge } = params;
  if (!settings.enabled) {
    throw new Error('AI Copilot is disabled in the AI module. Enable it in AI Assistant first.');
  }

  const { transcript, focusMessage } = buildConversationTranscript(conversation, contactName);
  const [imageBlock, brainEntries] = await Promise.all([
    resolveAttachmentImage(workspaceId, focusMessage?.attachment),
    dataStore.listAiBrainEntries(workspaceId, { contactId: conversation.contactId, onlyActive: true }),
  ]);
  const brain = formatBrainContext(brainEntries);

  const promptText = [
    `Tone: ${settings.tone}`,
    `Channel: ${conversation.channel} | Customer: ${contactName}`,
    'AI Brain Knowledge:',
    brain.factsText,
    'Human-Like Examples:',
    brain.humanMessagesText,
    'Knowledge Base:',
    formatKnowledgeContext(knowledge),
    '',
    'Conversation History:',
    transcript,
    '',
    'Generate 2 distinct, concise, warm human-like draft replies written in the exact language used by the customer. NEVER use the asterisk (*) character.',
  ].join('\n');

  const input = imageBlock
    ? [
        { type: 'image' as const, mime_type: imageBlock.mime_type, data: imageBlock.data },
        { type: 'text' as const, text: promptText },
      ]
    : promptText;

  const interaction = await runInteractionWithFallback({
    input,
    system_instruction:
      'Generate 2 natural human-like customer support draft replies in the customer language. NEVER use any asterisk (*) characters. Return JSON with a "suggestions" array of 2 strings.',
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          suggestions: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['suggestions'],
      },
    },
  });

  try {
    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
      suggestions?: unknown;
    };
    if (Array.isArray(parsed.suggestions)) {
      const clean = parsed.suggestions
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => stripAsterisks(s))
        .filter(Boolean)
        .slice(0, 3);
      if (clean.length > 0) return clean;
    }
  } catch {
    // Fallback to plain output if JSON parse fails
  }

  const fallback = stripAsterisks(interaction.output_text?.trim() || '');
  return fallback ? [fallback] : [];
}

export async function runAiSandboxTask(params: {
  workspaceId: string;
  task: 'summary' | 'reply' | 'translate' | 'sentiment' | 'intent';
  conversation: Conversation;
  contactName: string;
  settings: AiSettings;
  knowledge: AiKnowledgeItem[];
}): Promise<string> {
  const { workspaceId, task, conversation, contactName, settings, knowledge } = params;
  if (!settings.enabled) {
    throw new Error('AI Copilot is disabled in the AI module. Toggle "Copilot Active" on first.');
  }

  if (task === 'reply') {
    return generateConversationAiReply({
      workspaceId,
      conversation,
      contactName,
      settings,
      knowledge,
    });
  }

  const { transcript } = buildConversationTranscript(conversation, contactName);

  const taskPrompts: Record<Exclude<typeof task, 'reply'>, string> = {
    summary:
      'Summarize this customer support conversation concisely using plain lines or dashes (-), covering what the customer asked, what has happened so far, and the recommended next action. Never use asterisks (*).',
    translate: `Translate the customer messages in this conversation into ${settings.targetLanguage}. Preserve meaning and tone clearly. Never use asterisks (*).`,
    sentiment:
      'Analyze the customer sentiment (Positive, Neutral, or Negative), urgency level, and key emotional cues from the conversation history. Never use asterisks (*).',
    intent:
      'Identify the primary customer intent, confidence score (0-1), and whether this conversation needs human escalation based on the handoff rules. Never use asterisks (*).',
  };

  const interaction = await runInteractionWithFallback({
    input: [
      `Customer: ${contactName} | Channel: ${conversation.channel}`,
      `Handoff Enabled: ${settings.humanHandoffEnabled} | Handoff Keywords: ${settings.handoffKeywords.join(', ') || 'None'}`,
      '',
      'Conversation History:',
      transcript,
      '',
      taskPrompts[task],
    ].join('\n'),
    system_instruction:
      'You are a customer support operations AI analyst. Be accurate and concise. NEVER use any asterisk (*) character anywhere in your response.',
  });

  return stripAsterisks(interaction.output_text?.trim() || 'No output generated.');
}
