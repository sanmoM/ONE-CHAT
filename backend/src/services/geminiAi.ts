import { GoogleGenAI } from '@google/genai';
import { dataStore } from '../store/dataStore';
import {
  formatOrderConfirmationText,
  formatProductsForAiPrompt,
  formatVerifiedLookupForAiPrompt,
  searchProductsByKeyword,
  verifyAndFindPaymentOrOrderLookup,
} from './ecommerceService';
import {
  createDynamicPaymentLink,
  formatPaymentLinkMessage,
} from './paymentLinkService';
import { validateAiProviderBaseUrl } from './aiProviderUrl';
import type {
  AiBrainEntry,
  AiKnowledgeItem,
  AiProviderKind,
  AiSettings,
  AiUserProfile,
  Conversation,
  EcommerceOrder,
  EcommercePaymentMethod,
  Message,
} from '../types';

const PRIMARY_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_MODEL = 'gemini-4-hydrogen';
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

const geminiClientCache = new Map<string, GoogleGenAI>();
const MINIMAL_THINKING_MODELS = new Set(['gemini-3.5-flash-lite', 'gemini-helium']);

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

function getGeminiClientForKey(apiKey: string): GoogleGenAI {
  const key = apiKey.trim();
  if (!key) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  let client = geminiClientCache.get(key);
  if (!client) {
    if (geminiClientCache.size >= 24) {
      const oldestKey = geminiClientCache.keys().next().value;
      if (oldestKey) geminiClientCache.delete(oldestKey);
    }
    client = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
        timeout: 25000,
      },
    });
    geminiClientCache.set(key, client);
  }
  return client;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  return getGeminiClientForKey(apiKey);
}

function extractPromptText(
  input: Parameters<GoogleGenAI['interactions']['create']>[0]['input']
): string {
  if (typeof input === 'string') return input;
  if (Array.isArray(input)) {
    const parts: string[] = [];
    for (const block of input) {
      if (block && typeof block === 'object' && 'type' in block) {
        if (block.type === 'text' && 'text' in block && typeof block.text === 'string') {
          parts.push(block.text);
        } else if (block.type === 'image') {
          parts.push('[Customer attached an image; respond helpfully based on surrounding text context.]');
        }
      }
    }
    return parts.join('\n').trim();
  }
  return '';
}

function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

async function callOpenAiCompatibleProvider(params: {
  baseUrl: string;
  apiKey?: string;
  model: string;
  systemInstruction: string;
  userText: string;
  expectJson?: boolean;
  timeoutMs?: number;
}): Promise<string> {
  const check = validateAiProviderBaseUrl(params.baseUrl);
  if (!check.ok) {
    throw new Error(check.error || 'Invalid AI provider base URL.');
  }

  const endpoint = check.normalized.endsWith('/chat/completions')
    ? check.normalized
    : `${check.normalized}/chat/completions`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 25000);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (params.apiKey?.trim()) {
      headers.Authorization = `Bearer ${params.apiKey.trim()}`;
    }

    const body: Record<string, unknown> = {
      model: params.model,
      messages: [
        ...(params.systemInstruction
          ? [{ role: 'system', content: params.systemInstruction }]
          : []),
        { role: 'user', content: params.userText },
      ],
      temperature: 0.4,
    };
    if (params.expectJson) {
      body.response_format = { type: 'json_object' };
    }

    let res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    // Some free/open-weights endpoints reject response_format: json_object with 400
    if (!res.ok && res.status === 400 && params.expectJson) {
      delete body.response_format;
      res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    }

    const rawText = await res.text();
    if (!res.ok) {
      let detail = rawText.slice(0, 220);
      try {
        const parsedErr = JSON.parse(rawText) as { error?: { message?: string } | string; message?: string };
        if (typeof parsedErr.error === 'string') detail = parsedErr.error;
        else if (parsedErr.error?.message) detail = parsedErr.error.message;
        else if (parsedErr.message) detail = parsedErr.message;
      } catch {
        // Keep truncated raw text
      }
      throw new Error(`HTTP ${res.status}: ${detail || 'Provider returned an error.'}`);
    }

    const data = JSON.parse(rawText) as {
      choices?: Array<{
        message?: { content?: string | Array<{ type?: string; text?: string }> };
      }>;
    };
    const content = data.choices?.[0]?.message?.content;
    const text =
      typeof content === 'string'
        ? content
        : Array.isArray(content)
          ? content
              .map((c) => (typeof c?.text === 'string' ? c.text : ''))
              .join('')
          : '';
    if (!text.trim()) {
      throw new Error('Provider returned an empty completion.');
    }
    return params.expectJson ? stripJsonCodeFence(text) : text.trim();
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Request timed out while contacting AI provider.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function runGeminiInteraction(params: {
  client: GoogleGenAI;
  model: string;
  input: Parameters<GoogleGenAI['interactions']['create']>[0]['input'];
  system_instruction: string;
  response_format?: Parameters<GoogleGenAI['interactions']['create']>[0]['response_format'];
  timeout?: number;
  thinking_level?: 'minimal' | 'low';
}): Promise<{ output_text: string }> {
  const payload: Parameters<GoogleGenAI['interactions']['create']>[0] = {
    model: params.model,
    input: params.input,
    system_instruction: params.system_instruction,
    store: false,
    ...(params.response_format ? { response_format: params.response_format } : {}),
  };
  if (params.thinking_level && MINIMAL_THINKING_MODELS.has(params.model)) {
    payload.generation_config = { thinking_level: params.thinking_level };
  }
  const interaction = await params.client.interactions.create(
    { ...payload, stream: false },
    {
      maxRetries: 1,
      timeout: params.timeout ?? 25000,
    }
  );
  const outputText =
    interaction && 'output_text' in interaction && typeof interaction.output_text === 'string'
      ? interaction.output_text
      : '';
  return { output_text: outputText };
}

async function runInteractionWithFallback(params: {
  workspaceId?: string;
  input: Parameters<GoogleGenAI['interactions']['create']>[0]['input'];
  system_instruction: string;
  response_format?: Parameters<GoogleGenAI['interactions']['create']>[0]['response_format'];
}): Promise<{ output_text: string }> {
  const errors: string[] = [];
  const expectJson = Boolean(params.response_format);

  // 1) Try workspace-configured Gemini & free text AI providers in priority order
  if (params.workspaceId) {
    const providers = await dataStore.listAiProvidersWithSecrets(params.workspaceId);
    for (const provider of providers) {
      try {
        if (provider.provider === 'gemini') {
          if (!provider.apiKey) {
            throw new Error('Gemini API key is missing.');
          }
          const client = getGeminiClientForKey(provider.apiKey);
          const result = await runGeminiInteraction({
            client,
            model: provider.model || PRIMARY_MODEL,
            input: params.input,
            system_instruction: params.system_instruction,
            response_format: params.response_format,
            thinking_level: 'minimal',
            timeout: 22000,
          });
          await dataStore.recordAiProviderResult(params.workspaceId, provider.id, { ok: true });
          return result;
        }

        const userText = extractPromptText(params.input);
        const text = await callOpenAiCompatibleProvider({
          baseUrl: provider.baseUrl,
          apiKey: provider.apiKey,
          model: provider.model,
          systemInstruction: expectJson
            ? `${params.system_instruction}\n\nIMPORTANT: Return valid JSON only, with no markdown fences or extra text.`
            : params.system_instruction,
          userText,
          expectJson,
          timeoutMs: 22000,
        });
        await dataStore.recordAiProviderResult(params.workspaceId, provider.id, { ok: true });
        return { output_text: text };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Provider request failed.';
        errors.push(`${provider.label}: ${msg}`);
        await dataStore.recordAiProviderResult(params.workspaceId, provider.id, {
          ok: false,
          error: msg,
        });
      }
    }
  }

  // 2) Fallback to built-in server GEMINI_API_KEY
  if (process.env.GEMINI_API_KEY?.trim()) {
    const ai = getGeminiClient();
    const attempts: Array<{ model: string; thinking_level: 'minimal' | 'low'; timeout: number }> = [
      { model: PRIMARY_MODEL, thinking_level: 'minimal', timeout: 20000 },
      { model: FALLBACK_MODEL, thinking_level: 'low', timeout: 25000 },
    ];

    let lastError: unknown;
    for (const attempt of attempts) {
      try {
        return await runGeminiInteraction({
          client: ai,
          model: attempt.model,
          input: params.input,
          system_instruction: params.system_instruction,
          response_format: params.response_format,
          thinking_level: attempt.thinking_level,
          timeout: attempt.timeout,
        });
      } catch (err) {
        lastError = err;
        const status = (err as { status?: number })?.status;
        if (status === 400 || status === 401 || status === 403) {
          break;
        }
      }
    }

    const errMsg = lastError instanceof Error ? lastError.message : 'Gemini AI request failed.';
    errors.push(`Built-in Gemini: ${errMsg}`);
  } else if (errors.length === 0) {
    throw new Error(
      'No AI provider is configured. Add a Gemini or free text AI model API in AI Assistant > AI Models & APIs, or set GEMINI_API_KEY on the server.'
    );
  }

  const combined = errors[errors.length - 1] || 'All configured AI providers failed.';
  if (/API_KEY_INVALID|PERMISSION_DENIED|401|403/i.test(combined)) {
    throw new Error('AI API key is invalid or unauthorized. Check your AI Models & APIs settings.');
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(combined)) {
    throw new Error('AI rate limit reached across configured providers. Please retry shortly.');
  }
  throw new Error(combined);
}

export async function testAiProviderConnection(provider: {
  provider: AiProviderKind;
  model: string;
  baseUrl: string;
  apiKey: string;
}): Promise<{
  ok: boolean;
  latencyMs: number;
  model: string;
  provider: AiProviderKind;
  message: string;
  error?: string;
}> {
  const start = Date.now();
  try {
    let replyText = '';
    if (provider.provider === 'gemini') {
      if (!provider.apiKey.trim()) {
        throw new Error('Gemini API key is required.');
      }
      const client = getGeminiClientForKey(provider.apiKey);
      const res = await runGeminiInteraction({
        client,
        model: provider.model || PRIMARY_MODEL,
        input: 'Reply with exactly: OK',
        system_instruction: 'Reply concisely with OK.',
        thinking_level: 'minimal',
        timeout: 18000,
      });
      replyText = res.output_text.trim();
    } else {
      replyText = await callOpenAiCompatibleProvider({
        baseUrl: provider.baseUrl,
        apiKey: provider.apiKey,
        model: provider.model,
        systemInstruction: 'Reply concisely with OK.',
        userText: 'Reply with exactly: OK',
        expectJson: false,
        timeoutMs: 18000,
      });
    }
    const latencyMs = Date.now() - start;
    return {
      ok: true,
      latencyMs,
      model: provider.model,
      provider: provider.provider,
      message: replyText ? `Connected (${replyText.slice(0, 40)})` : 'Connected successfully.',
    };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const message = err instanceof Error ? err.message : 'Connection test failed.';
    return {
      ok: false,
      latencyMs,
      model: provider.model,
      provider: provider.provider,
      message: 'Connection test failed.',
      error: message,
    };
  }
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

function buildLeadStatusSection(
  profile: AiUserProfile | null,
  collectLeadInfo: boolean,
  socialName = ''
) {
  const lockedSocialName = isRealValue(socialName) ? socialName.trim() : '';
  const savedName =
    lockedSocialName ||
    (isRealValue(profile?.collectedName) ? profile!.collectedName.trim() : '');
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
  orderCreated?: EcommerceOrder;
  orderUpdated?: EcommerceOrder;
  mediaAttachment?: Message['attachment'];
  cancelPrompt?: {
    orderId: string;
    orderNumber: string;
    isBengali: boolean;
  };
  confidence?: number;
  sentiment?: 'Positive' | 'Neutral' | 'Negative';
  intent?: string;
  translatedCustomerText?: string;
  conversationSummary?: string;
  extracted: {
    name?: string;
    phone?: string;
    email?: string;
    note?: string;
  };
}

function isPositiveCancelConfirm(raw: string): boolean {
  const clean = (raw || '')
    .toLowerCase()
    .replace(/[।.,!?;:'"()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return false;
  return /^(হ্যাঁ|হা|হাঁ|জী|জি|জি হ্যাঁ|হ্যাঁ বাতিল করুন|হ্যাঁ ক্যানসেল করুন|বাতিল করুন|yes|y|yep|yeah|haan|ha|ji|confirm|ok cancel|yes cancel|cancel it|batil koren|cancel kore den|yes please)$/.test(
    clean
  );
}

function isNegativeCancelDecline(raw: string): boolean {
  const clean = (raw || '')
    .toLowerCase()
    .replace(/[।.,!?;:'"()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return false;
  return /^(না|নাহ|না বাতিল করবেন না|থাক|রাখেন|no|n|nope|nah|na|keep|keep it|dont cancel|don't cancel|no cancel|cancel korbo na|batil korbo na|no thanks|thak|rakhen)$/.test(
    clean
  );
}

function formatCancelConfirmPromptText(order: EcommerceOrder, isBengali: boolean): string {
  if (isBengali) {
    return [
      `অর্ডার বাতিলের নিশ্চিতকরণ:`,
      `অর্ডার নম্বর: ${order.orderNumber} (মোট ${order.total} ${order.currency})`,
      `আপনি কি নিশ্চিতভাবে এই অর্ডারটি বাতিল করতে চান?`,
      `নিশ্চিত করতে হ্যাঁ (Yes) অথবা বাতিল না করতে না (No) লিখুন বা বাটনে ক্লিক করুন।`,
    ].join('\n');
  }
  return [
    `Order Cancellation Confirmation:`,
    `Order Number: ${order.orderNumber} (Total ${order.total} ${order.currency})`,
    `Are you sure you want to cancel this order?`,
    `Please reply or tap হ্যাঁ (Yes) to cancel, or না (No) to keep your order.`,
  ].join('\n');
}

function formatCancelCompletedText(order: EcommerceOrder, isBengali: boolean): string {
  if (isBengali) {
    return `আপনার অনুরোধ অনুযায়ী অর্ডার ${order.orderNumber} সফলভাবে বাতিল (Cancelled) করা হয়েছে এবং ড্যাশবোর্ডে স্ট্যাটাস আপডেট করা হয়েছে। কোনো সাহায্যের প্রয়োজন হলে নির্দ্বিধায় জানাবেন।`;
  }
  return `Your order ${order.orderNumber} has been cancelled as confirmed, and the status has been updated in our dashboard. Please let us know if you need anything else.`;
}

function formatCancelDeclinedText(order: EcommerceOrder, isBengali: boolean): string {
  if (isBengali) {
    return `ধন্যবাদ! আপনার অর্ডার ${order.orderNumber} বাতিল করা হয়নি এবং এটি আগের মতোই সক্রিয় রয়েছে।`;
  }
  return `Thank you! Your order ${order.orderNumber} has not been cancelled and remains active.`;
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

  const [brainEntries, existingProfile, imageBlock, ecommerceConfig, ecommerceProducts] =
    await Promise.all([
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
      dataStore.getEcommerceConfig(workspaceId),
      dataStore.listEcommerceProducts(workspaceId, { onlyActive: true }),
    ]);

  const { transcript, publicMessages, focusMessage } = buildConversationTranscript(
    conversation,
    contactName,
    targetMessageId
  );

  const latestRawText = (focusMessage?.content || '').trim();
  const isBengaliLatest = /[\u0980-\u09FF]/.test(latestRawText);

  const recentCustomerVerificationText = publicMessages
    .filter((m) => m.senderType === 'customer' && m.content?.trim())
    .slice(-6)
    .map((m) => m.content)
    .join('\n');

  const paymentOrOrderLookupTrigger =
    /(pay-[a-z0-9-]+|ord-[a-z0-9-]+|txn[a-z0-9-]+|trxid|payment|paid|history|verify|receipt|status|track|order|পেমেন্ট|টাকা|ভেরিফাই|যাচাই|হিস্টোরি|পরিশোধ|স্ট্যাটাস|অর্ডার|অবস্থা|অন্য|কারো|ট্র্যাক|01[3-9]\d{8})/i.test(
      normalizeDigits(recentCustomerVerificationText)
    );
  const isExplicitThirdPartyLookup =
    /(pay-[a-z0-9-]+|ord-[a-z0-9-]+|txn[a-z0-9-]+|trxid|অন্য\s*কারো|অন্যের|কারো\s*(?:অর্ডার|পেমেন্ট)|another\s*(?:user|person|customer)|someone\s*else|check\s*status|স্ট্যাটাস\s*কি|স্ট্যাটাস\s*দেখ|পেমেন্ট\s*স্ট্যাটাস|অর্ডার\s*স্ট্যাটাস)/i.test(
      normalizeDigits(latestRawText)
    ) ||
    /(pay-[a-z0-9-]+|ord-[a-z0-9-]+|txn[a-z0-9-]+|trxid|অন্য\s*কারো|অন্যের|কারো\s*(?:অর্ডার|পেমেন্ট)|another\s*(?:user|person|customer)|someone\s*else)/i.test(
      normalizeDigits(recentCustomerVerificationText)
    );

  // Immediately run fast regex capture so phone/email are never missed,
  // while avoiding overwriting the user's own DB phone with someone else's lookup number.
  const regexExtracted = extractLeadFieldsWithRegex(publicMessages);
  const shouldAutoSavePhone = Boolean(regexExtracted.phone) && !isExplicitThirdPartyLookup;
  const preSyncedProfile =
    shouldAutoSavePhone || regexExtracted.email
      ? await dataStore.upsertAiUserProfile(workspaceId, contactId, {
          conversationId: conversation.id,
          channel: conversation.channel,
          collectedPhone: shouldAutoSavePhone ? regexExtracted.phone : undefined,
          collectedEmail: regexExtracted.email,
          sourceMessage: focusMessage?.content?.slice(0, 180),
        })
      : existingProfile;

  const advancePaymentNumber = (ecommerceConfig.advancePaymentNumber || '').trim();
  const customerOrders = await dataStore.listActiveOrdersForCustomer(workspaceId, {
    conversationId: conversation.id,
    contactId,
  });
  const pendingCancelOrder = customerOrders.find((o) => Boolean(o.cancellationRequestedAt));

  // Fast deterministic handler for Telegram/Messenger Yes/No button callbacks
  const callbackMatch = latestRawText.match(/^\[Button\]\s*cancel_(yes|no):([^\s]+)$/i);
  if (callbackMatch) {
    const decision = callbackMatch[1].toLowerCase();
    const targetId = callbackMatch[2].trim();
    const matchedOrder = customerOrders.find((o) => o.id === targetId);
    if (!matchedOrder) {
      return {
        replyText: stripAsterisks(
          'এই অর্ডারটি ইতিমধ্যে বাতিল বা সম্পন্ন হয়েছে, অথবা খুঁজে পাওয়া যায়নি। অনুগ্রহ করে অর্ডার নম্বরটি জানাবেন।'
        ),
        leadUpdated: Boolean(regexExtracted.phone || regexExtracted.email),
        extracted: {
          phone: regexExtracted.phone || undefined,
          email: regexExtracted.email || undefined,
        },
      };
    }
    if (decision === 'yes') {
      const cancelled = await dataStore.updateEcommerceOrderStatus(
        workspaceId,
        matchedOrder.id,
        'Cancelled'
      );
      return {
        replyText: stripAsterisks(formatCancelCompletedText(cancelled || matchedOrder, true)),
        leadUpdated: Boolean(regexExtracted.phone || regexExtracted.email),
        orderUpdated: cancelled || matchedOrder,
        extracted: {
          phone: regexExtracted.phone || undefined,
          email: regexExtracted.email || undefined,
        },
      };
    }
    const kept = await dataStore.setEcommerceOrderCancellationRequested(
      workspaceId,
      matchedOrder.id,
      false
    );
    return {
      replyText: stripAsterisks(formatCancelDeclinedText(kept || matchedOrder, true)),
      leadUpdated: Boolean(regexExtracted.phone || regexExtracted.email),
      orderUpdated: kept || matchedOrder,
      extracted: {
        phone: regexExtracted.phone || undefined,
        email: regexExtracted.email || undefined,
      },
    };
  }

  // Fast deterministic handler for typed Yes/No when a cancellation confirmation is pending
  if (pendingCancelOrder) {
    if (isPositiveCancelConfirm(latestRawText)) {
      const cancelled = await dataStore.updateEcommerceOrderStatus(
        workspaceId,
        pendingCancelOrder.id,
        'Cancelled'
      );
      return {
        replyText: stripAsterisks(
          formatCancelCompletedText(cancelled || pendingCancelOrder, isBengaliLatest)
        ),
        leadUpdated: Boolean(regexExtracted.phone || regexExtracted.email),
        orderUpdated: cancelled || pendingCancelOrder,
        extracted: {
          phone: regexExtracted.phone || undefined,
          email: regexExtracted.email || undefined,
        },
      };
    }
    if (isNegativeCancelDecline(latestRawText)) {
      const kept = await dataStore.setEcommerceOrderCancellationRequested(
        workspaceId,
        pendingCancelOrder.id,
        false
      );
      return {
        replyText: stripAsterisks(
          formatCancelDeclinedText(kept || pendingCancelOrder, isBengaliLatest)
        ),
        leadUpdated: Boolean(regexExtracted.phone || regexExtracted.email),
        orderUpdated: kept || pendingCancelOrder,
        extracted: {
          phone: regexExtracted.phone || undefined,
          email: regexExtracted.email || undefined,
        },
      };
    }
  }

  const recentCustomerQueries = publicMessages
    .filter((m) => m.senderType === 'customer' && m.content?.trim())
    .slice(-4)
    .map((m) => m.content)
    .join(' ');
  const ecomActive = Boolean(ecommerceConfig.enabled && ecommerceProducts.length > 0);
  const productSearch = ecomActive
    ? searchProductsByKeyword(ecommerceProducts, recentCustomerQueries, 8)
    : null;
  const ecommerceContextText =
    ecomActive && productSearch
      ? [
          `Store Name: ${ecommerceConfig.storeName || 'Our Online Store'}${
            ecommerceConfig.storeUrl ? ` (${ecommerceConfig.storeUrl})` : ''
          }`,
          `Currency: ${ecommerceConfig.currency || 'BDT'}`,
          `Delivery Charge Inside Dhaka/City: ${ecommerceConfig.deliveryChargeInside} ${ecommerceConfig.currency || 'BDT'} | Outside Dhaka: ${ecommerceConfig.deliveryChargeOutside} ${ecommerceConfig.currency || 'BDT'}`,
          `Cash on Delivery: ${ecommerceConfig.cashOnDelivery ? 'Available' : 'Not available'}`,
          ...(advancePaymentNumber
            ? [`Advance Payment Phone Number (bKash / Nagad / Rocket): ${advancePaymentNumber}`]
            : []),
          formatProductsForAiPrompt(productSearch, ecommerceConfig.currency || 'BDT'),
        ].join('\n')
      : '';

  const customerOrdersContextText = customerOrders.length
    ? customerOrders
        .map(
          (o) =>
            `- Order ID: ${o.id} | Order Number: ${o.orderNumber} | Status: ${o.status} | Total: ${o.total} ${o.currency} | Items: ${o.items
              .map((i) => `${i.productName} x${i.quantity}`)
              .join(', ')} | Cancellation Confirmation Pending: ${
              o.cancellationRequestedAt ? 'YES' : 'NO'
            }`
        )
        .join('\n')
    : '';

  const lookupResult = paymentOrOrderLookupTrigger
    ? verifyAndFindPaymentOrOrderLookup({
        payments: await dataStore.listEcommercePayments(workspaceId),
        orders: await dataStore.listEcommerceOrders(workspaceId),
        customerText: recentCustomerVerificationText,
        latestMessageText: latestRawText,
        ownConversationId: conversation.id,
        ownContactId: contactId,
        ownPhone: existingProfile?.collectedPhone,
      })
    : null;
  const verifiedLookupContextText = lookupResult
    ? formatVerifiedLookupForAiPrompt(lookupResult, ecommerceConfig.currency || 'BDT')
    : '';
  const needsVerificationNotice = Boolean(lookupResult?.needsVerification);

  const brain = formatBrainContext(brainEntries);
  const leadStatus = buildLeadStatusSection(preSyncedProfile, collectLeadInfo, contactName);

  const systemInstruction = [
    'You are a real, warm, friendly human-like customer support team member using RelayDesk AI.',
    `Reply tone: ${settings.tone}.`,
    'STRICT NO-ASTERISK RULE: NEVER use the asterisk character (*) anywhere in your reply. No **bold**, no *italic*, no * bullet lists. Write plain, clean, natural chat text only.',
    'HUMAN STYLE RULE: Sound genuinely human, polite, empathetic, and natural — never robotic. Draw inspiration from the Human-Like Message Examples provided below.',
    'CRITICAL LANGUAGE RULE: Detect the exact language and script of the customer TARGET MESSAGE (the latest customer message). Use earlier messages for full conversation context, and write your entire reply in the exact same language and script as that TARGET MESSAGE (for example: Bengali/বাংলা, Banglish/Romanized Bengali, English, Arabic, Hindi, Spanish, French, etc.).',
    'CONTEXT & BRAIN RULE: Prioritize the AI Brain Knowledge, Custom Rules, and Workspace Knowledge Base below. Address attached screenshots/images if present. Do not repeat already-answered questions.',
    isRealValue(contactName)
      ? `PERMANENT SOCIAL MEDIA NAME RULE: The customer account name from social media ("${contactName}") is permanently locked and CANNOT be changed. Even if the customer requests to change their name in the chat or gives a different name to replace it, keep using "${contactName}" and politely explain in the customer language that their name from social media is permanent and cannot be changed.`
      : '',
    leadStatus.shouldAsk
      ? `LEAD INFO COLLECTION RULE: The following user details are still MISSING from our user database: ${leadStatus.missing.join(', ')}. First answer the user message helpfully, then at the end of the same message politely and naturally ask the user to share ONLY the details that are still missing and NOT already provided in the conversation or latest message. Do NOT ask again for any detail that is already saved or just shared by the customer.`
      : 'LEAD INFO RULE: All required user contact details are saved (or collection is disabled). Do NOT ask again for name, phone, or email.',
    'EXTRACTION RULE: Carefully inspect the customer messages and extract any real Name, Mobile Number, Email Address, or short useful fact/preference the customer explicitly shared about themselves. Leave a field empty string "" if the customer did NOT share it in the chat (do not copy generic display handles or placeholders).',
    'QUALITY & SIGNALS RULE: Estimate your honest reply confidence (0.0 to 1.0) in the "confidence" field (lower if the question requires human escalation, missing policy info, or ambiguous payment/refund disputes).',
    settings.sentimentAlerts
      ? 'SENTIMENT RULE: Classify the latest customer tone into "sentiment": "Positive", "Neutral", or "Negative".'
      : '',
    settings.intentDetection
      ? 'INTENT RULE: Return a short 2-3 word label in "intent" (e.g. "Order Status", "Pricing", "Product Info", "Refund / Return", "Complaint", "General Support").'
      : '',
    settings.autoTranslate
      ? `TRANSLATION RULE: Translate the customer target message into ${settings.targetLanguage || 'English'} inside "translatedCustomerText" (return empty string "" if it is already in ${settings.targetLanguage || 'English'}).`
      : '',
    settings.autoSummary && conversation.messages.filter((m) => !m.isInternalNote).length > 6
      ? 'SUMMARY RULE: Provide a concise 2-3 sentence handoff summary of the entire conversation in "conversationSummary" (plain text, NO asterisk * characters).'
      : '',
    advancePaymentNumber
      ? `ADVANCE PAYMENT RULE: If the customer asks about advance payment (অগ্রিম পেমেন্ট, advance, booking fee, bKash, Nagad, Rocket, payment number, how to pay in advance), ALWAYS clearly provide our payment phone number: ${advancePaymentNumber}.`
      : '',
    [
      'THIRD-PARTY PAYMENT & ORDER VERIFICATION RULE (STRICT PRIVACY):',
      '- If a user searches or asks about another user payment status, payment ID, phone number, name, or order status:',
      '- ONLY share payment or order details that appear under VERIFIED PAYMENT & ORDER LOOKUP RECORDS below.',
      '- When a record IS verified there, accurately share the Payment ID, Payment Status, Amount, Payment Method, Order Number, Order Status, Items, and Date in the customer language.',
      '- If a lookup is NOT verified (marked UNVERIFIED LOOKUP or no matching verified record), NEVER confirm whether a record exists and NEVER guess or reveal any other user phone number, name, payment ID, amount, or order status.',
      '- Instead, politely ask the customer to provide at least 2 valid matching details: Payment ID or Order Number, Phone Number, and Customer Name.',
    ].join('\n'),
    customerOrders.length > 0
      ? [
          'ORDER CANCELLATION RULE (MANDATORY YES/NO CONFIRMATION):',
          '- NEVER cancel an order immediately on the customer first cancellation request.',
          '- When the customer asks to cancel an order (e.g., "order cancel", "অর্ডার বাতিল করতে চাই"), set cancelIntent.action to "request_confirm" and cancelIntent.orderId to the matching Order ID from Customer Active Orders below, and politely ask them to confirm by choosing হ্যাঁ (Yes) or না (No).',
          '- ONLY when an order ALREADY shows Cancellation Confirmation Pending: YES and the customer explicitly confirms Yes/হ্যাঁ, set cancelIntent.action to "confirm_yes" and cancelIntent.orderId.',
          '- When an order shows Cancellation Confirmation Pending: YES and the customer declines No/না, set cancelIntent.action to "decline_no" and cancelIntent.orderId.',
          '- Do NOT claim an order is cancelled unless cancelIntent.action is "confirm_yes".',
        ].join('\n')
      : '',
    ecomActive
      ? [
          'ECOMMERCE PRODUCT SEARCH, IMAGE, PAYMENT URL & ORDER RULE:',
          '- Whenever the customer asks about any product, price, stock, quantity, size/variant, or details, match it strictly against the Store Product Catalog below and clearly share the exact Product Name, Price (and Sale Price if available), Stock Quantity available, Variants, and key details.',
          '- NEVER invent a product, price, stock number, URL, or payment link that is not listed in the catalog below. If no matching product is found, politely say it is currently unavailable or not found in the catalog.',
          '- PRODUCT IMAGE & LINK RULE: If the customer asks to see a product image/photo/pic (ছবি, ইমেজ, পিক, পিকচার, দেখতে চাই, image, photo, pic), set productMediaIntent.sendImage to true and productMediaIntent.productId to the matching Product ID. Also share the Product URL (if listed) and external Image URL (if it starts with http/https). NEVER paste raw base64 data: URLs into text.',
          '- PRODUCT PAYMENT URL RULE: If the customer wants to pay online or asks for a payment link/URL (পেমেন্ট, পেইমেন্ট, payment, pay, pay link, কিভাবে টাকা দিবো, online pay), set paymentLinkIntent.sendLink to true, set paymentLinkIntent.productId to the exact matched Product ID, and set paymentLinkIntent.quantity to the EXACT quantity the customer requested across the entire conversation history (default 1 ONLY if they never mentioned a quantity). Do NOT write a fake payment URL yourself — our server will calculate the exact total (current price × quantity + delivery) and append the live checkout URL automatically.',
          '- If the customer wants to ORDER a product: first verify the requested quantity is available in stock. Then check if we have ALL required order details: (1) exact Product ID and Quantity, (2) Customer Full Name, (3) Mobile Number, (4) Full Delivery Address.',
          '- If ANY of those order details are missing, set shouldCreateOrder to false and politely ask ONLY for the missing details in the customer language.',
          '- Only when the customer clearly confirms they want to place the order AND all required details (Product ID, Quantity, Name, Mobile Number, Delivery Address) are known (either from saved record or conversation), set shouldCreateOrder to true and fill orderIntent accurately. Set paymentMethod and paymentStatus accurately: use paymentStatus "Paid" ONLY if the customer explicitly confirmed they already paid (or gave a valid TrxID/reference), "COD" for Cash on Delivery (default when ordering without online payment), or "Pending" if they selected bKash/Nagad/Rocket/Card/Bank and have not paid yet. Do NOT write a fake order number or payment ID yourself — our server will automatically create the real order, log payment history, update product stock, and append the official Order Confirmation receipt to your reply.',
        ].join('\n')
      : '',
    'Return valid JSON matching the requested schema.',
  ]
    .filter(Boolean)
    .join('\n');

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
    ...(ecomActive ? ['', 'Ecommerce Store & Live Product Catalog:', ecommerceContextText] : []),
    ...(!ecomActive && advancePaymentNumber
      ? ['', `Advance Payment Phone Number (bKash / Nagad / Rocket): ${advancePaymentNumber}`]
      : []),
    ...(customerOrdersContextText
      ? ['', 'Customer Active Orders (for cancellation requests):', customerOrdersContextText]
      : []),
    ...(verifiedLookupContextText
      ? [
          '',
          'VERIFIED PAYMENT & ORDER LOOKUP RECORDS (verification PASSED — share exact Payment ID, Payment Status, Amount, Payment Method, Order Number, Order Status, Items, and Date when asked; NEVER invent records):',
          verifiedLookupContextText,
        ]
      : []),
    ...(needsVerificationNotice
      ? [
          '',
          'UNVERIFIED LOOKUP NOTICE: The customer has not yet provided valid matching verification information for this order/payment (either missing details or mismatched phone/ID). Do NOT confirm whether any record exists, and NEVER reveal another user phone number, name, payment ID, amount, or order status. Politely ask the customer to provide at least 2 valid matching details (Payment ID or Order Number, Phone Number, and Customer Name).',
        ]
      : []),
    '',
    'Current Saved User Database Record:',
    leadStatus.text,
    '',
    'Previous Conversation Messages (chronological):',
    transcript,
    '',
    'Generate the reply (NO * character anywhere!), extract any user-provided name/phone/email/note, fill orderIntent if confirming a new order, and fill cancelIntent if requesting/confirming/declining order cancellation:',
  ].join('\n');

  const input = imageBlock
    ? [
        { type: 'image' as const, mime_type: imageBlock.mime_type, data: imageBlock.data },
        { type: 'text' as const, text: promptText },
      ]
    : promptText;

  const interaction = await runInteractionWithFallback({
    workspaceId,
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
          confidence: {
            type: 'number',
            description: 'Honest confidence score between 0.0 and 1.0 for this reply.',
          },
          sentiment: {
            type: 'string',
            enum: ['Positive', 'Neutral', 'Negative'],
            description: 'Sentiment of the customer target message.',
          },
          intent: {
            type: 'string',
            description: 'Short 2-3 word customer intent category.',
          },
          ...(settings.autoTranslate
            ? {
                translatedCustomerText: {
                  type: 'string',
                  description: `Translation of the latest customer message into ${settings.targetLanguage || 'English'}, or empty string if already in that language.`,
                },
              }
            : {}),
          ...(settings.autoSummary && conversation.messages.filter((m) => !m.isInternalNote).length > 6
            ? {
                conversationSummary: {
                  type: 'string',
                  description: 'Concise 2-3 sentence handoff recap with zero asterisk (*) characters.',
                },
              }
            : {}),
          ...(ecomActive
            ? {
                orderIntent: {
                  type: 'object',
                  description:
                    'Fill only when customer explicitly confirms placing an order and all required details are present.',
                  properties: {
                    shouldCreateOrder: { type: 'boolean' },
                    items: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          productId: { type: 'string' },
                          quantity: { type: 'integer' },
                          variant: { type: 'string' },
                        },
                        required: ['productId', 'quantity'],
                      },
                    },
                    customerName: { type: 'string' },
                    customerPhone: { type: 'string' },
                    customerEmail: { type: 'string' },
                    deliveryAddress: { type: 'string' },
                    city: { type: 'string' },
                    paymentMethod: {
                      type: 'string',
                      enum: ['COD', 'bKash', 'Nagad', 'Rocket', 'Card', 'Bank', 'Other'],
                    },
                    paymentStatus: {
                      type: 'string',
                      enum: ['COD', 'Paid', 'Pending'],
                      description:
                        'Use "COD" for Cash on Delivery, "Paid" only if customer confirmed payment / TrxID, or "Pending" if online payment is not yet completed.',
                    },
                    paymentReference: {
                      type: 'string',
                      description: 'Transaction ID / reference if the customer shared one, or empty string.',
                    },
                    note: { type: 'string' },
                  },
                  required: ['shouldCreateOrder'],
                },
                productMediaIntent: {
                  type: 'object',
                  description:
                    'Set sendImage=true and productId when the customer asks to see a product photo/image/pic.',
                  properties: {
                    sendImage: { type: 'boolean' },
                    productId: { type: 'string' },
                  },
                  required: ['sendImage'],
                },
                paymentLinkIntent: {
                  type: 'object',
                  description:
                    'Fill whenever the customer wants to pay online or asks for a payment link, even if delivery address is not provided yet. Always capture the exact productId and quantity requested in the conversation.',
                  properties: {
                    sendLink: { type: 'boolean' },
                    productId: { type: 'string' },
                    quantity: { type: 'integer' },
                    variant: { type: 'string' },
                    paymentMethod: {
                      type: 'string',
                      enum: ['bKash', 'Nagad', 'Rocket', 'Card', 'Bank', 'Other'],
                    },
                  },
                  required: ['sendLink'],
                },
              }
            : {}),
          ...(customerOrders.length > 0
            ? {
                cancelIntent: {
                  type: 'object',
                  description:
                    'Order cancellation confirmation state machine. Always use request_confirm first before confirm_yes.',
                  properties: {
                    action: {
                      type: 'string',
                      enum: ['none', 'request_confirm', 'confirm_yes', 'decline_no'],
                    },
                    orderId: { type: 'string' },
                  },
                  required: ['action'],
                },
              }
            : {}),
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
  let confidence: number | undefined;
  let sentiment: 'Positive' | 'Neutral' | 'Negative' | undefined;
  let intent = '';
  let translatedCustomerText = '';
  let conversationSummary = '';
  let orderIntent:
    | {
        shouldCreateOrder?: boolean;
        items?: Array<{ productId?: string; quantity?: number; variant?: string }>;
        customerName?: string;
        customerPhone?: string;
        customerEmail?: string;
        deliveryAddress?: string;
        city?: string;
        paymentMethod?: string;
        paymentStatus?: string;
        paymentReference?: string;
        note?: string;
      }
    | undefined;

  let cancelIntent:
    | {
        action?: 'none' | 'request_confirm' | 'confirm_yes' | 'decline_no';
        orderId?: string;
      }
    | undefined;

  let productMediaIntent:
    | {
        sendImage?: boolean;
        productId?: string;
      }
    | undefined;

  let paymentLinkIntent:
    | {
        sendLink?: boolean;
        productId?: string;
        quantity?: number;
        variant?: string;
        paymentMethod?: string;
      }
    | undefined;

  try {
    const parsed = JSON.parse(rawText) as {
      reply?: unknown;
      extractedName?: unknown;
      extractedPhone?: unknown;
      extractedEmail?: unknown;
      userNote?: unknown;
      confidence?: unknown;
      sentiment?: unknown;
      intent?: unknown;
      translatedCustomerText?: unknown;
      conversationSummary?: unknown;
      orderIntent?: typeof orderIntent;
      cancelIntent?: typeof cancelIntent;
      productMediaIntent?: typeof productMediaIntent;
      paymentLinkIntent?: typeof paymentLinkIntent;
    };
    if (typeof parsed.reply === 'string') reply = parsed.reply;
    if (typeof parsed.extractedName === 'string') extractedName = parsed.extractedName.trim();
    if (typeof parsed.extractedPhone === 'string') extractedPhone = parsed.extractedPhone.trim();
    if (typeof parsed.extractedEmail === 'string') extractedEmail = parsed.extractedEmail.trim();
    if (typeof parsed.userNote === 'string') userNote = parsed.userNote.trim();
    if (typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)) {
      confidence = Math.max(0, Math.min(1, parsed.confidence));
    }
    if (
      parsed.sentiment === 'Positive' ||
      parsed.sentiment === 'Neutral' ||
      parsed.sentiment === 'Negative'
    ) {
      sentiment = parsed.sentiment;
    }
    if (typeof parsed.intent === 'string') {
      intent = stripAsterisks(parsed.intent).slice(0, 48);
    }
    if (typeof parsed.translatedCustomerText === 'string') {
      translatedCustomerText = stripAsterisks(parsed.translatedCustomerText).slice(0, 2000);
    }
    if (typeof parsed.conversationSummary === 'string') {
      conversationSummary = stripAsterisks(parsed.conversationSummary).slice(0, 800);
    }
    if (parsed.orderIntent && typeof parsed.orderIntent === 'object') {
      orderIntent = parsed.orderIntent;
    }
    if (parsed.cancelIntent && typeof parsed.cancelIntent === 'object') {
      cancelIntent = parsed.cancelIntent;
    }
    if (parsed.productMediaIntent && typeof parsed.productMediaIntent === 'object') {
      productMediaIntent = parsed.productMediaIntent;
    }
    if (parsed.paymentLinkIntent && typeof parsed.paymentLinkIntent === 'object') {
      paymentLinkIntent = parsed.paymentLinkIntent;
    }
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

  let orderCreated: EcommerceOrder | undefined;
  let orderUpdated: EcommerceOrder | undefined;
  let dynamicPaymentLinkSent = false;
  let cancelPrompt: { orderId: string; orderNumber: string; isBengali: boolean } | undefined;
  const isBengaliReply = /[\u0980-\u09FF]/.test(focusMessage?.content || reply);

  if (customerOrders.length > 0 && cancelIntent?.action && cancelIntent.action !== 'none') {
    const matchedOrder =
      (cancelIntent.orderId
        ? customerOrders.find((o) => o.id === cancelIntent!.orderId)
        : undefined) ||
      (cancelIntent.action === 'request_confirm' && customerOrders.length === 1
        ? customerOrders[0]
        : pendingCancelOrder);

    if (matchedOrder) {
      if (cancelIntent.action === 'request_confirm') {
        const flagged = await dataStore.setEcommerceOrderCancellationRequested(
          workspaceId,
          matchedOrder.id,
          true
        );
        if (flagged) {
          orderUpdated = flagged;
          cancelPrompt = {
            orderId: flagged.id,
            orderNumber: flagged.orderNumber,
            isBengali: isBengaliReply,
          };
          const promptBlock = formatCancelConfirmPromptText(flagged, isBengaliReply);
          reply = stripAsterisks(`${reply}\n\n${promptBlock}`);
        }
      } else if (cancelIntent.action === 'confirm_yes' && matchedOrder.cancellationRequestedAt) {
        const cancelled = await dataStore.updateEcommerceOrderStatus(
          workspaceId,
          matchedOrder.id,
          'Cancelled'
        );
        if (cancelled) {
          orderUpdated = cancelled;
          reply = stripAsterisks(formatCancelCompletedText(cancelled, isBengaliReply));
        }
      } else if (cancelIntent.action === 'decline_no' && matchedOrder.cancellationRequestedAt) {
        const kept = await dataStore.setEcommerceOrderCancellationRequested(
          workspaceId,
          matchedOrder.id,
          false
        );
        if (kept) {
          orderUpdated = kept;
          reply = stripAsterisks(formatCancelDeclinedText(kept, isBengaliReply));
        }
      } else if (cancelIntent.action === 'confirm_yes' && !matchedOrder.cancellationRequestedAt) {
        // Server-side safeguard: never cancel without first asking Yes/No confirmation
        const flagged = await dataStore.setEcommerceOrderCancellationRequested(
          workspaceId,
          matchedOrder.id,
          true
        );
        if (flagged) {
          orderUpdated = flagged;
          cancelPrompt = {
            orderId: flagged.id,
            orderNumber: flagged.orderNumber,
            isBengali: isBengaliReply,
          };
          reply = stripAsterisks(formatCancelConfirmPromptText(flagged, isBengaliReply));
        }
      }
    }
  }

  if (ecomActive && orderIntent?.shouldCreateOrder && Array.isArray(orderIntent.items)) {
    const validItems = orderIntent.items
      .filter((it) => typeof it?.productId === 'string' && it.productId.trim())
      .map((it) => ({
        productId: it.productId!.trim(),
        quantity: Math.floor(Number(it.quantity || 1)),
        variant: typeof it.variant === 'string' ? it.variant.trim() : '',
      }))
      .filter((it) => it.quantity > 0);

    const ordName = (
      (isRealValue(orderIntent.customerName) ? orderIntent.customerName : '') ||
      finalName ||
      (isRealValue(preSyncedProfile?.collectedName) ? preSyncedProfile!.collectedName : '')
    ).trim();
    const ordPhoneCandidate = normalizeDigits(orderIntent.customerPhone || '').trim();
    const ordPhone = (
      (isCleanPhone(ordPhoneCandidate) ? ordPhoneCandidate : '') ||
      finalPhone ||
      (isRealValue(preSyncedProfile?.collectedPhone) ? preSyncedProfile!.collectedPhone : '')
    ).trim();
    const ordEmail = (
      orderIntent.customerEmail ||
      finalEmail ||
      (isRealValue(preSyncedProfile?.collectedEmail) ? preSyncedProfile!.collectedEmail : '')
    ).trim();
    const ordAddress = (orderIntent.deliveryAddress || '').trim();
    const allowedPayments: EcommercePaymentMethod[] = [
      'COD',
      'bKash',
      'Nagad',
      'Rocket',
      'Card',
      'Bank',
      'Other',
    ];
    const ordPayment = allowedPayments.includes(orderIntent.paymentMethod as EcommercePaymentMethod)
      ? (orderIntent.paymentMethod as EcommercePaymentMethod)
      : 'COD';
    const rawPayStatus = (orderIntent.paymentStatus || '').trim();
    const ordPaymentRef =
      typeof orderIntent.paymentReference === 'string'
        ? stripAsterisks(orderIntent.paymentReference).trim().slice(0, 120)
        : '';
    const ordPaymentStatus =
      rawPayStatus === 'Paid' && (ordPayment !== 'COD' || Boolean(ordPaymentRef))
        ? 'Paid'
        : rawPayStatus === 'Pending' && ordPayment !== 'COD'
        ? 'Pending'
        : ordPayment === 'COD'
        ? 'COD'
        : 'Pending';

    const isOnlineUnpaidOrder =
      ordPayment !== 'COD' && ordPaymentStatus === 'Pending' && !ordPaymentRef;

    if (validItems.length > 0 && isOnlineUnpaidOrder) {
      const linkRes = await createDynamicPaymentLink({
        workspaceId,
        items: validItems,
        conversationId: conversation.id,
        contactId,
        channel: conversation.channel,
        source: 'ai',
        customerName: ordName.slice(0, 120),
        customerPhone: ordPhone.slice(0, 40),
        customerEmail: ordEmail.slice(0, 180),
        deliveryAddress: ordAddress.slice(0, 400),
        city: typeof orderIntent.city === 'string' ? orderIntent.city.trim().slice(0, 80) : '',
        paymentMethod: ordPayment,
        note: typeof orderIntent.note === 'string' ? stripAsterisks(orderIntent.note).slice(0, 300) : '',
      });
      if (linkRes.ok) {
        dynamicPaymentLinkSent = true;
        const payMsg = formatPaymentLinkMessage({
          link: linkRes.link,
          paymentUrl: linkRes.paymentUrl,
          isBengali: isBengaliReply,
        });
        reply = stripAsterisks(`${reply}\n\n${payMsg}`);
      } else {
        const failLine = isBengaliReply
          ? `দুঃখিত, এই মুহূর্তে পেমেন্ট লিংক তৈরি করা যায়নি: ${linkRes.error}`
          : `Sorry, we could not create a payment link right now: ${linkRes.error}`;
        reply = stripAsterisks(`${reply}\n\n${failLine}`);
      }
    } else if (validItems.length > 0 && ordName && ordPhone && ordAddress.length >= 4) {
      const orderRes = await dataStore.createEcommerceOrder(workspaceId, {
        conversationId: conversation.id,
        contactId,
        channel: conversation.channel,
        source: 'ai',
        customerName: ordName.slice(0, 120),
        customerPhone: ordPhone.slice(0, 40),
        customerEmail: ordEmail.slice(0, 180),
        deliveryAddress: ordAddress.slice(0, 400),
        city: typeof orderIntent.city === 'string' ? orderIntent.city.trim().slice(0, 80) : '',
        paymentMethod: ordPayment,
        paymentStatusOverride: ordPaymentStatus,
        paymentReference: ordPaymentRef,
        note: typeof orderIntent.note === 'string' ? stripAsterisks(orderIntent.note).slice(0, 300) : '',
        items: validItems,
      });

      if (orderRes.ok) {
        orderCreated = orderRes.order;
        const receipt = formatOrderConfirmationText({
          orderNumber: orderRes.order.orderNumber,
          customerName: orderRes.order.customerName,
          customerPhone: orderRes.order.customerPhone,
          deliveryAddress: orderRes.order.deliveryAddress,
          items: orderRes.order.items,
          subtotal: orderRes.order.subtotal,
          deliveryCharge: orderRes.order.deliveryCharge,
          total: orderRes.order.total,
          currency: orderRes.order.currency,
          paymentMethod: orderRes.order.paymentMethod,
          paymentStatus: orderRes.order.paymentStatus,
          paymentId: orderRes.order.paymentId,
          paymentReference: orderRes.order.paymentReference,
          status: orderRes.order.status,
          isBengali: isBengaliReply,
        });
        reply = stripAsterisks(`${reply}\n\n${receipt}`);
      } else {
        const failLine = isBengaliReply
          ? `দুঃখিত, এই মুহূর্তে অর্ডারটি সম্পন্ন করা যায়নি: ${orderRes.error}`
          : `Sorry, we could not complete this order right now: ${orderRes.error}`;
        reply = stripAsterisks(`${reply}\n\n${failLine}`);
      }
    }
  }

  const isThirdPartyLookupTurn =
    isExplicitThirdPartyLookup ||
    Boolean(lookupResult?.hasMismatch) ||
    Boolean(lookupResult?.verifiedPayments.some((m) => !m.isOwnRecord)) ||
    Boolean(lookupResult?.verifiedOrders.some((m) => !m.isOwnRecord)) ||
    Boolean(lookupResult?.needsVerification);
  const safePhoneToPersist = isThirdPartyLookupTurn ? '' : finalPhone;
  const safeNameToPersist = isThirdPartyLookupTurn ? '' : finalName;

  const hasLeadData = Boolean(
    safeNameToPersist || safePhoneToPersist || finalEmail || finalNote || (shouldAutoSavePhone && regexExtracted.phone) || regexExtracted.email
  );
  let leadUpdated = Boolean((shouldAutoSavePhone && regexExtracted.phone) || regexExtracted.email);

  if (hasLeadData || !existingProfile || orderCreated) {
    const permanentName = isRealValue(contactName)
      ? contactName.trim()
      : isRealValue(existingProfile?.collectedName)
      ? existingProfile!.collectedName.trim()
      : '';
    await dataStore.upsertAiUserProfile(workspaceId, contactId, {
      conversationId: conversation.id,
      channel: conversation.channel,
      collectedName: permanentName || safeNameToPersist || orderCreated?.customerName || undefined,
      collectedPhone: safePhoneToPersist || orderCreated?.customerPhone || undefined,
      collectedEmail: finalEmail || orderCreated?.customerEmail || undefined,
      summaryNotes:
        finalNote ||
        (orderCreated
          ? `Ordered ${orderCreated.orderNumber} (${orderCreated.total} ${orderCreated.currency})`
          : undefined),
      sourceMessage: focusMessage?.content?.slice(0, 180),
    });
    if (safeNameToPersist || safePhoneToPersist || finalEmail || finalNote || orderCreated) {
      leadUpdated = true;
    }
  }

  let mediaAttachment: Message['attachment'] | undefined;
  if (ecomActive && productSearch) {
    const asksForImage =
      /(image|photo|pic|picture|img|ছবি|ইমেজ|পিক|পিকচার|ফটো|দেখান|দেখতে\s*চাই)/i.test(
        latestRawText
      );
    const asksForPaymentUrl =
      /(payment|pay\s*link|pay\s*url|checkout|online\s*pay|পেইমেন্ট|পেমেন্ট|টাকা\s*(?:পাঠাবো|দিবো|দিতে)|কিভাবে\s*পে|পেমেন্ট\s*লিংক|লিংক\s*দিন)/i.test(
        latestRawText
      );
    const asksForProductUrl =
      /(link|url|website|page|লিংক|ইউআরএল|ওয়েবসাইট)/i.test(latestRawText);

    const requestedProdId = (
      paymentLinkIntent?.productId ||
      orderIntent?.items?.[0]?.productId ||
      productMediaIntent?.productId ||
      ''
    ).trim();
    const primaryMatch =
      (requestedProdId
        ? ecommerceProducts.find((p) => p.id === requestedProdId && p.active)
        : undefined) ||
      productSearch.matches[0] ||
      (orderCreated
        ? ecommerceProducts.find((p) => p.id === orderCreated!.items[0]?.productId)
        : undefined);

    if (primaryMatch) {
      const shouldAttachImage =
        Boolean(productMediaIntent?.sendImage || asksForImage) &&
        Boolean(primaryMatch.imageUrl?.trim());
      if (shouldAttachImage && primaryMatch.imageUrl) {
        const cleanImgUrl = primaryMatch.imageUrl.trim();
        const isDataUri = /^data:image\/(jpeg|png|webp|gif);base64,/i.test(cleanImgUrl);
        const isHttpImg = /^https?:\/\//i.test(cleanImgUrl);
        if (isDataUri || isHttpImg) {
          const approxBytes = isDataUri
            ? Math.round((cleanImgUrl.length - cleanImgUrl.indexOf(',') - 1) * 0.75)
            : 0;
          const sizeLabel =
            approxBytes > 0
              ? approxBytes >= 1024 * 1024
                ? `${(approxBytes / (1024 * 1024)).toFixed(1)} MB`
                : `${Math.max(1, Math.round(approxBytes / 1024))} KB`
              : 'Product image';
          const extMatch = cleanImgUrl.match(/^data:image\/(jpeg|png|webp|gif);/i);
          const ext = extMatch ? (extMatch[1] === 'jpeg' ? 'jpg' : extMatch[1]) : 'jpg';
          mediaAttachment = {
            type: 'image',
            name: `${primaryMatch.name.slice(0, 60)}.${ext}`,
            url: cleanImgUrl,
            size: sizeLabel,
          };
          if (isHttpImg && !reply.includes(cleanImgUrl)) {
            const label = isBengaliReply ? 'প্রোডাক্ট ইমেজ লিংক' : 'Product Image URL';
            reply = stripAsterisks(`${reply}\n${label}: ${cleanImgUrl}`);
          }
        }
      }

      if (
        (asksForImage || asksForProductUrl) &&
        primaryMatch.productUrl &&
        /^https?:\/\//i.test(primaryMatch.productUrl) &&
        !reply.includes(primaryMatch.productUrl)
      ) {
        const label = isBengaliReply ? 'প্রোডাক্ট লিংক' : 'Product URL';
        reply = stripAsterisks(`${reply}\n${label}: ${primaryMatch.productUrl}`);
      }

      if ((asksForPaymentUrl || paymentLinkIntent?.sendLink) && !dynamicPaymentLinkSent && !orderCreated) {
        const extractQtyFromText = (raw: string): number | null => {
          const cleaned = normalizeDigits(raw)
            // strip URLs, emails, refs, phones, currency amounts, address numbers
            .replace(/https?:\/\/\S+/gi, ' ')
            .replace(/\S+@\S+/g, ' ')
            .replace(/\b(?:ord|pay|rdk|trx|txn)[-_]?[a-z0-9-]+\b/gi, ' ')
            .replace(/(?:\+?88)?01\d{9}/g, ' ')
            .replace(/\b\d{7,}\b/g, ' ')
            .replace(/\b\d+(?:\.\d+)?\s*(?:bdt|tk|taka|usd|টাকা)\b/gi, ' ')
            .replace(/\b(?:house|road|rd|level|floor|sector|block|flat|holding|apt|zip|post|postcode|dhaka)\s*[:#-]?\s*\d{1,5}\b/gi, ' ');

          const explicit = cleaned.match(
            /(?:qty|quantity|পরিমাণ|কয়টা|কোয়ান্টিটি)\s*[:=-]?\s*(\d{1,3})/i
          );
          if (explicit) {
            const n = Number(explicit[1]);
            if (n >= 1 && n <= 999) return Math.floor(n);
          }

          const withUnit = cleaned.match(
            /(\d{1,3})\s*(?:pcs?|pc|pieces?|pice|pics|units?|items?|ta|ti|x|×|টি|টা|পিস|খানা|খান|জোড়া)/i
          );
          if (withUnit) {
            const n = Number(withUnit[1]);
            if (n >= 1 && n <= 999) return Math.floor(n);
          }

          const multPrefix = cleaned.match(/(?:^|\s)[x×]\s*(\d{1,3})(?:\s|$|[,.!?])/i);
          if (multPrefix) {
            const n = Number(multPrefix[1]);
            if (n >= 1 && n <= 999) return Math.floor(n);
          }

          const actionPrefix = cleaned.match(
            /(?:order|need|want|buy|give\s+me|send|lagbe|chai|nibo|niye|অর্ডার|লাগবে|চাই|নিব|নিবো|দরকার|পাঠান)\s+(\d{1,3})(?:\s|$|[,.!?])/i
          );
          if (actionPrefix) {
            const n = Number(actionPrefix[1]);
            if (n >= 1 && n <= 999) return Math.floor(n);
          }

          const wordMap: Array<[RegExp, number]> = [
            [/(?:^|\s)(?:দশ(?:টা|টি|পিস)?|dosh\s*(?:ta|ti|pcs?)?|\bten\b)(?=\s|$|[,.!?])/i, 10],
            [/(?:^|\s)(?:নয়(?:টা|টি|পিস)?|নয়(?:টা|টি|পিস)?|noy\s*(?:ta|ti|pcs?)?|\bnine\b)(?=\s|$|[,.!?])/i, 9],
            [/(?:^|\s)(?:আট(?:টা|টি|পিস)?|\baat\s*(?:ta|ti|pcs?)?|\beight\b)(?=\s|$|[,.!?])/i, 8],
            [/(?:^|\s)(?:সাত(?:টা|টি|পিস)?|\bsat\s*(?:ta|ti|pcs?)?|\bseven\b)(?=\s|$|[,.!?])/i, 7],
            [/(?:^|\s)(?:ছয়(?:টা|টি|পিস)?|ছয়(?:টা|টি|পিস)?|\bchoy\s*(?:ta|ti|pcs?)?|\bsix\b)(?=\s|$|[,.!?])/i, 6],
            [/(?:^|\s)(?:পাঁচ(?:টা|টি|পিস)?|\bpach\s*(?:ta|ti|pcs?)?|\bpaach\s*(?:ta|ti|pcs?)?|\bfive\b)(?=\s|$|[,.!?])/i, 5],
            [/(?:^|\s)(?:চার(?:টা|টি|পিস)?|\bchar\s*(?:ta|ti|pcs?)?|\bcharta\b|\bfour\b)(?=\s|$|[,.!?])/i, 4],
            [/(?:^|\s)(?:তিন(?:টা|টি|পিস)?|\btin\s*(?:ta|ti|pcs?)?|\btinta\b|\bthree\b)(?=\s|$|[,.!?])/i, 3],
            [/(?:^|\s)(?:দুই(?:টা|টি|পিস)?|দুটি|\bdui\s*(?:ta|ti|pcs?)?|\bduita\b|\btwo\b)(?=\s|$|[,.!?])/i, 2],
            [/(?:^|\s)(?:একটা|একটি|\bek\s*(?:ta|ti|pcs?)\b|\bone\s+(?:pc|pcs|piece|item|unit)\b)(?=\s|$|[,.!?])/i, 1],
          ];
          for (const [re, val] of wordMap) {
            if (re.test(cleaned)) return val;
          }
          return null;
        };

        const aiLinkQty =
          Number.isFinite(Number(paymentLinkIntent?.quantity)) && Number(paymentLinkIntent?.quantity) >= 1
            ? Math.min(999, Math.floor(Number(paymentLinkIntent!.quantity)))
            : null;
        const aiOrderQty = (() => {
          const hit = orderIntent?.items?.find((it) => it?.productId === primaryMatch.id);
          const q = Number(hit?.quantity);
          return Number.isFinite(q) && q >= 1 ? Math.min(999, Math.floor(q)) : null;
        })();
        const latestMsgQty = extractQtyFromText(latestRawText);
        const historyMsgQty = (() => {
          const recentCustomerMsgs = publicMessages
            .filter((m) => m.senderType === 'customer')
            .slice(-8)
            .reverse();
          for (const m of recentCustomerMsgs) {
            const q = extractQtyFromText(m.content || '');
            if (q !== null) return q;
          }
          return null;
        })();

        const parsedQty = aiLinkQty ?? aiOrderQty ?? latestMsgQty ?? historyMsgQty ?? 1;
        const allowedOnlineMethods: EcommercePaymentMethod[] = [
          'bKash',
          'Nagad',
          'Rocket',
          'Card',
          'Bank',
          'Other',
        ];
        const linkMethod = allowedOnlineMethods.includes(
          paymentLinkIntent?.paymentMethod as EcommercePaymentMethod
        )
          ? (paymentLinkIntent!.paymentMethod as EcommercePaymentMethod)
          : allowedOnlineMethods.includes(orderIntent?.paymentMethod as EcommercePaymentMethod)
          ? (orderIntent!.paymentMethod as EcommercePaymentMethod)
          : 'bKash';

        const linkRes = await createDynamicPaymentLink({
          workspaceId,
          items: [
            {
              productId: primaryMatch.id,
              quantity: parsedQty,
              variant: (paymentLinkIntent?.variant || orderIntent?.items?.[0]?.variant || '').trim(),
            },
          ],
          conversationId: conversation.id,
          contactId,
          channel: conversation.channel,
          source: 'ai',
          customerName:
            (isRealValue(orderIntent?.customerName) ? orderIntent!.customerName! : '') ||
            (isRealValue(finalName) ? finalName : '') ||
            (isRealValue(existingProfile?.collectedName) ? existingProfile!.collectedName : ''),
          customerPhone:
            (isRealValue(orderIntent?.customerPhone) ? orderIntent!.customerPhone! : '') ||
            (isRealValue(finalPhone) ? finalPhone : '') ||
            (isRealValue(existingProfile?.collectedPhone) ? existingProfile!.collectedPhone : ''),
          customerEmail:
            orderIntent?.customerEmail || finalEmail || existingProfile?.collectedEmail || '',
          deliveryAddress: orderIntent?.deliveryAddress || '',
          city: orderIntent?.city || '',
          paymentMethod: linkMethod,
        });
        if (linkRes.ok) {
          dynamicPaymentLinkSent = true;
          const payMsg = formatPaymentLinkMessage({
            link: linkRes.link,
            paymentUrl: linkRes.paymentUrl,
            isBengali: isBengaliReply,
          });
          reply = stripAsterisks(`${reply}\n\n${payMsg}`);
        } else if (
          primaryMatch.paymentUrl &&
          /^https?:\/\//i.test(primaryMatch.paymentUrl) &&
          !reply.includes(primaryMatch.paymentUrl)
        ) {
          const label = isBengaliReply
            ? `${primaryMatch.name} পেমেন্ট লিংক`
            : `${primaryMatch.name} Payment URL`;
          reply = stripAsterisks(`${reply}\n${label}: ${primaryMatch.paymentUrl}`);
        }
      }
    }
  }

  return {
    replyText: reply,
    leadUpdated,
    orderCreated,
    orderUpdated,
    mediaAttachment,
    cancelPrompt,
    confidence,
    sentiment,
    intent: intent || undefined,
    translatedCustomerText: translatedCustomerText || undefined,
    conversationSummary: conversationSummary || undefined,
    extracted: {
      name: safeNameToPersist || orderCreated?.customerName || undefined,
      phone: safePhoneToPersist || orderCreated?.customerPhone || undefined,
      email: finalEmail || orderCreated?.customerEmail || undefined,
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
  const [imageBlock, brainEntries, ecommerceConfig, ecommerceProducts] = await Promise.all([
    resolveAttachmentImage(workspaceId, focusMessage?.attachment),
    dataStore.listAiBrainEntries(workspaceId, { contactId: conversation.contactId, onlyActive: true }),
    dataStore.getEcommerceConfig(workspaceId),
    dataStore.listEcommerceProducts(workspaceId, { onlyActive: true }),
  ]);
  const brain = formatBrainContext(brainEntries);
  const ecomContext =
    ecommerceConfig.enabled && ecommerceProducts.length > 0
      ? formatProductsForAiPrompt(
          searchProductsByKeyword(ecommerceProducts, focusMessage?.content || transcript, 6),
          ecommerceConfig.currency || 'BDT'
        )
      : '';

  const advancePaymentNumber = (ecommerceConfig.advancePaymentNumber || '').trim();
  const promptText = [
    `Tone: ${settings.tone}`,
    `Channel: ${conversation.channel} | Customer: ${contactName}`,
    'AI Brain Knowledge:',
    brain.factsText,
    'Human-Like Examples:',
    brain.humanMessagesText,
    'Knowledge Base:',
    formatKnowledgeContext(knowledge),
    ...(advancePaymentNumber
      ? [`Advance Payment Phone Number (bKash/Nagad/Rocket): ${advancePaymentNumber}`]
      : []),
    ...(ecomContext ? ['Ecommerce Product Matches:', ecomContext] : []),
    '',
    'Conversation History:',
    transcript,
    '',
    'Generate 2 distinct, concise, warm human-like draft replies written in the exact language used by the customer. If asked about advance payment, include the payment phone number. NEVER use the asterisk (*) character.',
  ].join('\n');

  const input = imageBlock
    ? [
        { type: 'image' as const, mime_type: imageBlock.mime_type, data: imageBlock.data },
        { type: 'text' as const, text: promptText },
      ]
    : promptText;

  const interaction = await runInteractionWithFallback({
    workspaceId,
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
    workspaceId,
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
