import type { AiProviderKind, AiProviderPreset } from '../types';

export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    provider: 'gemini',
    name: 'Google Gemini',
    defaultBaseUrl: '',
    defaultModel: 'gemini-3.5-flash-lite',
    suggestedModels: [
      'gemini-3.5-flash-lite',
      'gemini-helium',
      'gemini-4-hydrogen',
      'gemini-4-neon',
      'gemini-4-carbon',
      'gemini-4-argon',
    ],
    isFreeTier: true,
    requiresBaseUrl: false,
    description: 'Add multiple Gemini API keys or models for automatic quota failover.',
  },
  {
    provider: 'groq',
    name: 'Groq (Free Tier)',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    suggestedModels: [
      'llama-3.3-70b-versatile',
      'llama-3.1-8b-instant',
      'mixtral-8x7b-32768',
      'gemma2-9b-it',
    ],
    isFreeTier: true,
    requiresBaseUrl: true,
    description: 'Ultra-fast free-tier text generation API compatible with OpenAI format.',
  },
  {
    provider: 'openrouter',
    name: 'OpenRouter (Free Models)',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'meta-llama/llama-3.3-70b-instruct:free',
    suggestedModels: [
      'meta-llama/llama-3.3-70b-instruct:free',
      'google/gemma-3-27b-it:free',
      'deepseek/deepseek-chat-v3-0324:free',
      'qwen/qwen-2.5-72b-instruct:free',
    ],
    isFreeTier: true,
    requiresBaseUrl: true,
    description: 'Access dozens of :free text AI models with one API key.',
  },
  {
    provider: 'mistral',
    name: 'Mistral AI',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'mistral-small-latest',
    suggestedModels: ['mistral-small-latest', 'open-mistral-nemo', 'mistral-large-latest'],
    isFreeTier: true,
    requiresBaseUrl: true,
    description: 'Fast multilingual models great for Bangla, Banglish, and English.',
  },
  {
    provider: 'huggingface',
    name: 'Hugging Face Router',
    defaultBaseUrl: 'https://router.huggingface.co/v1',
    defaultModel: 'meta-llama/Llama-3.1-8B-Instruct',
    suggestedModels: [
      'meta-llama/Llama-3.1-8B-Instruct',
      'Qwen/Qwen2.5-7B-Instruct',
      'mistralai/Mistral-7B-Instruct-v0.3',
    ],
    isFreeTier: true,
    requiresBaseUrl: true,
    description: 'Open-weights free-tier inference endpoints via Hugging Face.',
  },
  {
    provider: 'together',
    name: 'Together AI',
    defaultBaseUrl: 'https://api.together.xyz/v1',
    defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo-Free',
    suggestedModels: [
      'meta-llama/Llama-3.3-70B-Instruct-Turbo-Free',
      'meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo',
    ],
    isFreeTier: true,
    requiresBaseUrl: true,
    description: 'Serverless open-source LLM API with free starter models.',
  },
  {
    provider: 'deepseek',
    name: 'DeepSeek',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    isFreeTier: false,
    requiresBaseUrl: true,
    description: 'High-efficiency reasoning and chat API compatible with OpenAI format.',
  },
  {
    provider: 'custom_openai',
    name: 'Custom OpenAI-Compatible API',
    defaultBaseUrl: '',
    defaultModel: '',
    suggestedModels: [],
    isFreeTier: true,
    requiresBaseUrl: true,
    description: 'Connect any public HTTPS OpenAI-compatible text generation endpoint.',
  },
];

export function getAiProviderPreset(provider: AiProviderKind): AiProviderPreset {
  return (
    AI_PROVIDER_PRESETS.find((p) => p.provider === provider) ||
    AI_PROVIDER_PRESETS[AI_PROVIDER_PRESETS.length - 1]
  );
}

function isBlockedHostnameOrIp(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower === '169.254.169.254' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }

  // Block private IPv4 ranges & link-local metadata addresses (SSRF protection)
  const ipv4 = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // Block IPv6 private / link-local ranges
  if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) {
    return true;
  }

  return false;
}

export function validateAiProviderBaseUrl(rawUrl: string): {
  ok: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return { ok: false, normalized: '', error: 'API Base URL is required for this provider.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, normalized: '', error: 'API Base URL must be a valid HTTPS URL.' };
  }

  if (parsed.protocol !== 'https:') {
    return {
      ok: false,
      normalized: '',
      error: 'Only HTTPS endpoints are allowed for external AI model APIs.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      normalized: '',
      error: 'Credentials must not be embedded in the API Base URL.',
    };
  }

  if (isBlockedHostnameOrIp(parsed.hostname)) {
    return {
      ok: false,
      normalized: '',
      error: 'Private, loopback, or internal hosts are blocked for security.',
    };
  }

  return { ok: true, normalized: trimmed };
}
