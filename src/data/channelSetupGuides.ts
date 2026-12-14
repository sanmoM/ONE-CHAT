import { ChannelType } from '@/types';

export type SetupGuideKey = ChannelType | 'meta_suite';

export interface PlatformSetupGuide {
  key: SetupGuideKey;
  title: string;
  subtitle: string;
  channelType?: ChannelType;
  authMethod: string;
  callbackUrlTemplate: string;
  primaryIdLabel: string;
  primaryIdExample: string;
  secondaryIdLabel?: string;
  secondaryIdExample?: string;
  secretEnvHint: string;
  requiredScopes: string[];
  webhookEvents: string[];
  complianceNote?: string;
  steps: Array<{
    title: string;
    detail: string;
  }>;
}

export const PLATFORM_SETUP_GUIDES: Record<SetupGuideKey, PlatformSetupGuide> = {
  meta_suite: {
    key: 'meta_suite',
    title: 'Meta All-Platform Chat',
    subtitle: 'Unified Meta Business App linking WhatsApp Cloud, Instagram Direct, and Facebook Messenger',
    authMethod: 'Unified Meta Business OAuth 2.0 + Shared Webhook',
    callbackUrlTemplate: 'https://api.relaydesk.app/webhooks/meta/ws_acme',
    primaryIdLabel: 'Meta App ID',
    primaryIdExample: '92841029384712',
    secondaryIdLabel: 'Meta Business Portfolio ID',
    secondaryIdExample: 'meta_biz_849201',
    secretEnvHint: 'META_APP_SECRET & System User Access Token stored server-side only',
    requiredScopes: [
      'pages_messaging',
      'instagram_manage_messages',
      'whatsapp_business_messaging',
      'whatsapp_business_management',
      'business_management',
    ],
    webhookEvents: ['messages', 'messaging_postbacks', 'message_deliveries', 'message_reads'],
    complianceNote:
      'One Meta App in developers.facebook.com can serve Messenger, Instagram, and WhatsApp simultaneously via a single webhook callback and verify token.',
    steps: [
      {
        title: 'Create or select a Meta Business App',
        detail:
          'In Meta for Developers, choose Business App type and link your verified Meta Business Portfolio.',
      },
      {
        title: 'Add Messenger, Instagram & WhatsApp products',
        detail:
          'Inside the Meta App Dashboard, add Messenger, Instagram API with Instagram Login / Page link, and WhatsApp Cloud API.',
      },
      {
        title: 'Configure single shared Webhook Callback & Verify Token',
        detail:
          'Point the Webhook Callback URL to https://api.relaydesk.app/webhooks/meta/ws_acme and paste the workspace Verify Token.',
      },
      {
        title: 'Subscribe webhook fields & assign System User token',
        detail:
          'Subscribe to messages and messaging_postbacks, then connect your Page, IG Professional Account, and WABA Phone Number ID in the Meta Hub tab.',
      },
    ],
  },
  whatsapp: {
    key: 'whatsapp',
    title: 'WhatsApp Business Cloud',
    subtitle: 'Official Meta Cloud API for verified business numbers & message templates',
    channelType: 'whatsapp',
    authMethod: 'Meta Embedded Signup / System User OAuth',
    callbackUrlTemplate: 'https://api.relaydesk.app/webhooks/meta/ws_acme',
    primaryIdLabel: 'Phone Number ID',
    primaryIdExample: '104928371029384',
    secondaryIdLabel: 'WhatsApp Business Account (WABA) ID',
    secondaryIdExample: 'waba_8492014421',
    secretEnvHint: 'WHATSAPP_ACCESS_TOKEN & META_APP_SECRET stored on backend server',
    requiredScopes: ['whatsapp_business_messaging', 'whatsapp_business_management', 'business_management'],
    webhookEvents: ['messages', 'message_template_status_update'],
    steps: [
      {
        title: 'Register a phone number in WhatsApp Manager',
        detail:
          'Verify your business display name and phone number via SMS/Voice OTP inside Meta Business Manager (must not be active on personal WhatsApp).',
      },
      {
        title: 'Copy Phone Number ID and WABA ID',
        detail:
          'Open Meta App > WhatsApp > API Setup to copy the numeric Phone Number ID and WhatsApp Business Account ID.',
      },
      {
        title: 'Set Webhook URL & Verify Token',
        detail:
          'Under WhatsApp > Configuration, paste the Callback URL and Verify Token, then subscribe to the "messages" webhook field.',
      },
      {
        title: 'Test live delivery handshake',
        detail:
          'Save the Phone Number ID in RelayDesk and run Test Webhook Handshake to verify inbound/outbound Cloud API delivery.',
      },
    ],
  },
  instagram: {
    key: 'instagram',
    title: 'Instagram Direct',
    subtitle: 'Instagram Professional / Creator DMs, story replies, and mentions',
    channelType: 'instagram',
    authMethod: 'Meta OAuth 2.0 (Professional Account)',
    callbackUrlTemplate: 'https://api.relaydesk.app/webhooks/meta/ws_acme',
    primaryIdLabel: 'IG Business Account ID',
    primaryIdExample: '17841405793187218',
    secondaryIdLabel: 'Linked Facebook Page ID',
    secondaryIdExample: 'fb_page_10928475',
    secretEnvHint: 'META_IG_ACCESS_TOKEN stored server-side via OAuth token exchange',
    requiredScopes: ['instagram_basic', 'instagram_manage_messages', 'pages_manage_metadata'],
    webhookEvents: ['messages', 'messaging_postbacks', 'story_insights'],
    steps: [
      {
        title: 'Switch account to Instagram Professional',
        detail:
          'Ensure the Instagram handle is set to Business or Creator and enable "Allow access to messages" under Settings > Messages and story replies.',
      },
      {
        title: 'Link Instagram to your Facebook Page',
        detail:
          'In Meta Business Suite or Page Settings > Linked Accounts, connect the Instagram Professional account.',
      },
      {
        title: 'Grant Instagram Messaging OAuth scopes',
        detail:
          'Authorize instagram_manage_messages and pages_manage_metadata so RelayDesk can receive DMs and story replies.',
      },
      {
        title: 'Subscribe Instagram webhook object',
        detail:
          'In Meta App Webhooks, choose the Instagram object, subscribe to messages & messaging_postbacks, and run handshake verification.',
      },
    ],
  },
  facebook: {
    key: 'facebook',
    title: 'Facebook Messenger',
    subtitle: 'Real Meta Webhooks & Graph Send API integration for your Facebook Page',
    channelType: 'facebook',
    authMethod: 'Meta Webhooks (GET Verification + HMAC-SHA256 POST) & Page Access Token',
    callbackUrlTemplate: '/api/webhooks/messenger',
    primaryIdLabel: 'Facebook Page ID',
    primaryIdExample: 'From Page > About > Page transparency',
    secondaryIdLabel: 'Meta App ID',
    secondaryIdExample: 'From developers.facebook.com',
    secretEnvHint: 'MESSENGER_APP_SECRET & MESSENGER_PAGE_ACCESS_TOKEN stay on the backend server only',
    requiredScopes: ['pages_messaging', 'pages_show_list', 'pages_manage_metadata'],
    webhookEvents: ['messages', 'messaging_postbacks', 'message_deliveries', 'message_reads'],
    steps: [
      {
        title: 'Copy your live Callback URL & Verify Token',
        detail:
          'Open Messenger Webhook Setup in Channels to copy this server’s live HTTPS /api/webhooks/messenger URL and your active Verify Token.',
      },
      {
        title: 'Verify & Save in Meta for Developers',
        detail:
          'In developers.facebook.com > Your App > Messenger > Webhooks, click Add Callback URL, paste the URL + Verify Token, and click Verify and Save.',
      },
      {
        title: 'Subscribe Page & Webhook Fields',
        detail:
          'Subscribe your Facebook Page to messages, messaging_postbacks, message_deliveries, and message_reads.',
      },
      {
        title: 'Add App Secret & Page Access Token on Server',
        detail:
          'Save your Meta App Secret (for X-Hub-Signature-256 verification) and Page Access Token (for sending replies back to Messenger) via the server vault form or Secrets panel.',
      },
    ],
  },
  telegram: {
    key: 'telegram',
    title: 'Telegram Support Bot',
    subtitle: 'Official Bot API integration powered by @BotFather',
    channelType: 'telegram',
    authMethod: 'BotFather Bot Token + Secret Webhook Header',
    callbackUrlTemplate: 'https://api.relaydesk.app/webhooks/telegram/ws_acme',
    primaryIdLabel: 'Telegram Bot Username',
    primaryIdExample: '@NorthstarHelpBot',
    secretEnvHint: 'TELEGRAM_BOT_TOKEN & X-Telegram-Bot-Api-Secret-Token stored on backend',
    requiredScopes: ['bot:setWebhook', 'bot:sendMessage', 'bot:getUpdates'],
    webhookEvents: ['message', 'edited_message', 'callback_query'],
    complianceNote:
      'Telegram supports official BotFather bots only. Personal Telegram user accounts are intentionally unsupported.',
    steps: [
      {
        title: 'Create your support bot in @BotFather',
        detail:
          'Open @BotFather on Telegram, send /newbot, set the display name and @username ending in "bot", and copy the issued bot token.',
      },
      {
        title: 'Submit token transiently in RelayDesk',
        detail:
          'Enter your @BotUsername and pass the BotFather token during connection so the backend registers setWebhook with a secret header.',
      },
      {
        title: 'Confirm Webhook Registration (setWebhook)',
        detail:
          'Backend calls api.telegram.org/bot<TOKEN>/setWebhook pointing to https://api.relaydesk.app/webhooks/telegram/ws_acme.',
      },
      {
        title: 'Verify command & media routing',
        detail:
          'Send /start to your bot in Telegram and confirm the thread appears in Unified Inbox under the assigned support team.',
      },
    ],
  },
  webchat: {
    key: 'webchat',
    title: 'Website Live Chat',
    subtitle: 'Embeddable real-time browser widget with pre-chat lead capture & domain allowlist',
    channelType: 'webchat',
    authMethod: 'Domain Allowlist + Workspace Widget Key',
    callbackUrlTemplate: 'https://cdn.relaydesk.app/widget.js?ws=ws_acme',
    primaryIdLabel: 'Widget Workspace Key',
    primaryIdExample: 'ws_acme_live_widget',
    secretEnvHint: 'Public embed key verified against strict Origin / Domain Allowlist',
    requiredScopes: ['widget:embed', 'realtime:socket', 'prechat:lead_capture'],
    webhookEvents: ['visitor.session_started', 'visitor.message_sent', 'offline.form_submitted'],
    steps: [
      {
        title: 'Customize widget branding & pre-chat fields',
        detail:
          'Open Website Widget Settings to set brand colors, welcome copy, agent avatars, position, and offline contact form.',
      },
      {
        title: 'Configure Domain Allowlist',
        detail:
          'Add your production and staging hostnames (e.g. shop.northstar.co) so unauthorized domains cannot load the widget.',
      },
      {
        title: 'Paste the <script> embed snippet before </body>',
        detail:
          'Copy the generated async <script src="https://cdn.relaydesk.app/widget.js?ws=ws_acme"> snippet into your website or storefront theme.',
      },
      {
        title: 'Test live Socket.IO session',
        detail:
          'Open your site in a browser, start a chat session, and confirm instant delivery in the RelayDesk Unified Inbox.',
      },
    ],
  },
  tiktok: {
    key: 'tiktok',
    title: 'TikTok Business Messages',
    subtitle: 'TikTok Direct Messages for Business Accounts (Partner API approval required)',
    channelType: 'tiktok',
    authMethod: 'TikTok for Developers OAuth 2.0 + Webhook Verification',
    callbackUrlTemplate: 'https://api.relaydesk.app/webhooks/tiktok/ws_acme',
    primaryIdLabel: 'TikTok App ID',
    primaryIdExample: 'tt_app_7391048271',
    secondaryIdLabel: 'TikTok Business Account ID',
    secondaryIdExample: 'tt_biz_northstar',
    secretEnvHint: 'TIKTOK_CLIENT_SECRET stored on backend server after API approval',
    requiredScopes: ['message.list', 'message.send', 'user.info.basic'],
    webhookEvents: ['im_receive_msg', 'im_send_msg_result'],
    complianceNote:
      'TikTok messaging remains conditional on TikTok Business Messaging API access and partner app review approval.',
    steps: [
      {
        title: 'Apply for TikTok Business Messaging API access',
        detail:
          'In TikTok for Developers, submit your Business App for Business Messaging API review (message.list & message.send scopes).',
      },
      {
        title: 'Register Webhook Callback URL in TikTok Console',
        detail:
          'Set the event callback endpoint to https://api.relaydesk.app/webhooks/tiktok/ws_acme and subscribe to im_receive_msg events.',
      },
      {
        title: 'Link TikTok Business Account via OAuth',
        detail:
          'Once approved, authorize your @business handle via TikTok OAuth and confirm your TikTok App ID in RelayDesk.',
      },
      {
        title: 'Promote channel from API Pending to Connected',
        detail:
          'Run Test Webhook Handshake after partner approval to activate live TikTok DM routing.',
      },
    ],
  },
  linkedin: {
    key: 'linkedin',
    title: 'LinkedIn Messaging',
    subtitle: 'Verified LinkedIn Company Page conversations & lead inbox integration',
    channelType: 'linkedin',
    authMethod: 'LinkedIn OAuth 2.0 (Organization Admin + Community Management API)',
    callbackUrlTemplate: 'https://api.relaydesk.app/webhooks/linkedin/ws_acme',
    primaryIdLabel: 'Organization URN',
    primaryIdExample: 'urn:li:organization:91827364',
    secondaryIdLabel: 'LinkedIn App Client ID',
    secondaryIdExample: 'li_client_78a9x2k1',
    secretEnvHint: 'LINKEDIN_CLIENT_SECRET & HMAC webhook key stored server-side only',
    requiredScopes: ['r_organization_admin', 'w_organization_social', 'r_organization_social'],
    webhookEvents: ['ORGANIZATION_SOCIAL_ACTION_NOTIFICATIONS', 'CONVERSATION_MESSAGE_CREATED'],
    complianceNote:
      'Requires a Verified LinkedIn Company/Organization Page and approved Community Management or Organization Messaging API tier.',
    steps: [
      {
        title: 'Create LinkedIn Developer App & verify Company Page',
        detail:
          'In LinkedIn Developer Portal, create an app, associate your Verified LinkedIn Company Page, and copy the Client ID.',
      },
      {
        title: 'Request Community Management / Messaging API access',
        detail:
          'Under Products, request Community Management API (including organization messaging permissions) and complete LinkedIn review.',
      },
      {
        title: 'Configure Webhook Endpoint & HMAC verification',
        detail:
          'Add https://api.relaydesk.app/webhooks/linkedin/ws_acme as the webhook listener and answer LinkedIn challenge-response validation.',
      },
      {
        title: 'Authorize Organization URN in RelayDesk',
        detail:
          'Authenticate as a Super Admin of the Company Page, save urn:li:organization:<ID>, and run Test Webhook Handshake.',
      },
    ],
  },
};
