import { GoogleGenAI } from '@google/genai';
import { dataStore } from '../store/dataStore';
import type { AiKnowledgeItem, AiSettings, Conversation, Message } from '../types';

const MODEL_NAME = 'gemini-4-hydrogen';
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

let cachedClient: GoogleGenAI | null = null;
let cachedKey = '';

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
        timeout: 60000,
      },
    });
    cachedKey = apiKey;
  }
  return cachedClient;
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
    // 1. Resolve local Telegram signed media proxy directly on the server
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

    // 2. Allowlisted Messenger CDN HTTPS images only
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
): { transcript: string; focusMessage: Message | undefined } {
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
  };
}

function formatKnowledgeContext(knowledge: AiKnowledgeItem[]): string {
  if (!knowledge.length) return 'None provided.';
  return knowledge
    .slice(0, 8)
    .map((k) => `- [${k.category}] ${k.title}: ${k.content}`)
    .join('\n');
}

export async function generateConversationAiReply(params: {
  workspaceId: string;
  conversation: Conversation;
  contactName: string;
  settings: AiSettings;
  knowledge: AiKnowledgeItem[];
  targetMessageId?: string;
}): Promise<string> {
  const { workspaceId, conversation, contactName, settings, knowledge, targetMessageId } = params;
  if (!settings.enabled) {
    throw new Error('AI Copilot is disabled in the AI module. Enable it in AI Assistant first.');
  }

  const ai = getGeminiClient();
  const { transcript, focusMessage } = buildConversationTranscript(
    conversation,
    contactName,
    targetMessageId
  );

  const imageBlock = await resolveAttachmentImage(workspaceId, focusMessage?.attachment);

  const systemInstruction = [
    'You are RelayDesk AI, an intelligent customer support assistant.',
    `Reply tone: ${settings.tone}.`,
    'CRITICAL LANGUAGE RULE: Carefully inspect the previous messages from the user (especially the TARGET MESSAGE). Detect the exact language and script/style the user is writing in (for example: Bengali/বাংলা, Banglish/Romanized Bengali, English, Arabic, Hindi, Spanish, French, etc.). You MUST write your entire reply in that exact same language and script.',
    'CONTEXT RULE: Read all previous messages in the conversation so your answer builds naturally on prior context, addresses any attached screenshots/images if present, and does not repeat already-answered questions.',
    'CONCISENESS RULE: Write a single ready-to-send chat reply directly to the customer. Do not include labels, quotes, placeholders like [Name], or commentary explaining what language you chose.',
  ].join('\n');

  const promptText = [
    `Channel: ${conversation.channel}`,
    `Customer Name: ${contactName}`,
    `Thread Subject: ${conversation.subject}`,
    '',
    'Workspace Knowledge Base:',
    formatKnowledgeContext(knowledge),
    '',
    'Previous Conversation Messages (chronological):',
    transcript,
    '',
    'Write the reply to the user now in the user’s language:',
  ].join('\n');

  const input = imageBlock
    ? [
        { type: 'image' as const, mime_type: imageBlock.mime_type, data: imageBlock.data },
        { type: 'text' as const, text: promptText },
      ]
    : promptText;

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    input,
    system_instruction: systemInstruction,
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('AI did not return a reply. Please try again.');
  }
  return text;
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

  const ai = getGeminiClient();
  const { transcript, focusMessage } = buildConversationTranscript(conversation, contactName);
  const imageBlock = await resolveAttachmentImage(workspaceId, focusMessage?.attachment);

  const promptText = [
    `Tone: ${settings.tone}`,
    `Channel: ${conversation.channel} | Customer: ${contactName}`,
    'Knowledge Base:',
    formatKnowledgeContext(knowledge),
    '',
    'Conversation History:',
    transcript,
    '',
    'Generate 2 distinct, concise draft replies written in the exact language used by the customer in their messages above.',
  ].join('\n');

  const input = imageBlock
    ? [
        { type: 'image' as const, mime_type: imageBlock.mime_type, data: imageBlock.data },
        { type: 'text' as const, text: promptText },
      ]
    : promptText;

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    input,
    system_instruction:
      'Generate 2 helpful customer support draft replies in the customer’s language based on the conversation history. Return JSON with a "suggestions" array of 2 strings.',
    generation_config: { thinking_level: 'low' },
    store: false,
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
        .map((s) => s.trim())
        .slice(0, 3);
      if (clean.length > 0) return clean;
    }
  } catch {
    // Fallback to plain output if JSON parse fails
  }

  const fallback = interaction.output_text?.trim();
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

  const ai = getGeminiClient();
  const { transcript } = buildConversationTranscript(conversation, contactName);

  const taskPrompts: Record<Exclude<typeof task, 'reply'>, string> = {
    summary:
      'Summarize this customer support conversation concisely in bullet points, covering what the customer asked, what has happened so far, and the recommended next action.',
    translate: `Translate the customer messages in this conversation into ${settings.targetLanguage}. Preserve meaning and tone clearly.`,
    sentiment:
      'Analyze the customer sentiment (Positive, Neutral, or Negative), urgency level, and key emotional cues from the conversation history.',
    intent:
      'Identify the primary customer intent, confidence score (0-1), and whether this conversation needs human escalation based on the handoff rules.',
  };

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    input: [
      `Customer: ${contactName} | Channel: ${conversation.channel}`,
      `Handoff Enabled: ${settings.humanHandoffEnabled} | Handoff Keywords: ${settings.handoffKeywords.join(', ') || 'None'}`,
      '',
      'Conversation History:',
      transcript,
      '',
      taskPrompts[task],
    ].join('\n'),
    system_instruction: 'You are a customer support operations AI analyst. Be accurate and concise.',
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  return interaction.output_text?.trim() || 'No output generated.';
}
