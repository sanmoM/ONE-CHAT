import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  aiApi,
  billingApi,
  channelApi,
  contactApi,
  ecommerceApi,
  inboxApi,
  messengerApi,
  ngrokApi,
  settingsApi,
  teamApi,
  telegramApi,
  usersApi,
  workspaceApi,
} from '@/services/apiClient';
import {
  AiSettings,
  ChatWidgetConfig,
  Conversation,
  ConversationStatus,
  SmtpConfigUpdatePayload,
  SubscriptionState,
  Team,
  WebhookEndpointConfig,
} from '@/types';

export const queryKeys = {
  dashboard: ['dashboard'] as const,
  workspaces: ['workspaces'] as const,
  conversations: ['conversations'] as const,
  channels: ['channels'] as const,
  messengerState: ['messenger-state'] as const,
  telegramState: ['telegram-state'] as const,
  ngrokStatus: ['ngrok-status'] as const,
  contacts: ['contacts'] as const,
  agents: ['agents'] as const,
  teams: ['teams'] as const,
  ai: ['ai'] as const,
  aiProviders: ['ai', 'providers'] as const,
  aiBrain: ['ai-brain'] as const,
  ecommerce: ['ecommerce'] as const,
  billingAudit: ['billing-audit'] as const,
  settingsDeveloper: ['settings-developer'] as const,
  smtpConfig: ['smtp-config'] as const,
  widgetConfig: ['widget-config'] as const,
  sessions: ['sessions'] as const,
  users: ['users'] as const,
  rolePermissions: ['role-permissions'] as const,
};

export function useDashboardQuery() {
  return useQuery({ queryKey: queryKeys.dashboard, queryFn: workspaceApi.getDashboard });
}

export function useWorkspacesQuery() {
  return useQuery({ queryKey: queryKeys.workspaces, queryFn: workspaceApi.getWorkspaces });
}

export function useConversationsQuery() {
  return useQuery({
    queryKey: queryKeys.conversations,
    queryFn: inboxApi.listConversations,
    refetchInterval: 6_000,
  });
}

export function useSendMessageMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: inboxApi.sendMessage,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.conversations });
      qc.invalidateQueries({ queryKey: queryKeys.messengerState });
      qc.invalidateQueries({ queryKey: queryKeys.telegramState });
    },
  });
}

export function useUpdateConversationMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      conversationId: string;
      status?: ConversationStatus;
      priority?: Conversation['priority'];
      important?: boolean;
      isSpam?: boolean;
      assignedAgentId?: string | null;
      assignedTeam?: string;
      tags?: string[];
    }) => inboxApi.updateMeta(payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.conversations }),
  });
}

export function useChannelsQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.channels,
    queryFn: channelApi.list,
    enabled,
    retry: false,
  });
}

export function useCreateChannelMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: channelApi.create,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.channels }),
  });
}

export function useUpdateChannelMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: channelApi.update,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.channels }),
  });
}

export function useVerifyChannelWebhookMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: channelApi.verifyWebhook,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.channels }),
  });
}

export function useConnectMetaSuiteMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: channelApi.connectMetaSuite,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.channels });
      qc.invalidateQueries({ queryKey: queryKeys.messengerState });
    },
  });
}

export function useMessengerStateQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.messengerState,
    queryFn: messengerApi.getState,
    enabled,
    retry: false,
    refetchInterval: enabled ? 15_000 : false,
  });
}

export function useSaveMessengerConfigMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: messengerApi.saveConfig,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.messengerState });
      qc.invalidateQueries({ queryKey: queryKeys.channels });
    },
  });
}

export function useTestMessengerVerifyMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: messengerApi.testVerify,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.messengerState });
      qc.invalidateQueries({ queryKey: queryKeys.channels });
    },
  });
}

export function useClearMessengerEventsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: messengerApi.clearEvents,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.messengerState }),
  });
}

export function useSyncMessengerMessagesMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: messengerApi.syncMessages,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.messengerState });
      qc.invalidateQueries({ queryKey: queryKeys.conversations });
      qc.invalidateQueries({ queryKey: queryKeys.contacts });
      qc.invalidateQueries({ queryKey: queryKeys.channels });
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
  });
}

export function useTelegramStateQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.telegramState,
    queryFn: telegramApi.getState,
    enabled,
    retry: false,
    refetchInterval: enabled ? 10_000 : false,
  });
}

export function useSaveTelegramConfigMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: telegramApi.saveConfig,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.telegramState });
      qc.invalidateQueries({ queryKey: queryKeys.channels });
    },
  });
}

export function useTestTelegramBotMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: telegramApi.testBot,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.telegramState });
      qc.invalidateQueries({ queryKey: queryKeys.channels });
    },
  });
}

export function useSyncTelegramMessagesMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: telegramApi.syncMessages,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.telegramState });
      qc.invalidateQueries({ queryKey: queryKeys.conversations });
      qc.invalidateQueries({ queryKey: queryKeys.contacts });
      qc.invalidateQueries({ queryKey: queryKeys.channels });
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
  });
}

export function useSetTelegramWebhookMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: telegramApi.setWebhook,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.telegramState });
      qc.invalidateQueries({ queryKey: queryKeys.channels });
    },
  });
}

export function useEnableTelegramPollingMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: telegramApi.enablePolling,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.telegramState });
      qc.invalidateQueries({ queryKey: queryKeys.channels });
      qc.invalidateQueries({ queryKey: queryKeys.conversations });
      qc.invalidateQueries({ queryKey: queryKeys.contacts });
    },
  });
}

export function useClearTelegramEventsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: telegramApi.clearEvents,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.telegramState }),
  });
}

export function useNgrokStatusQuery() {
  return useQuery({
    queryKey: queryKeys.ngrokStatus,
    queryFn: ngrokApi.getStatus,
    refetchInterval: 20_000,
  });
}

export function useStartNgrokMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ngrokApi.start,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.ngrokStatus });
      qc.invalidateQueries({ queryKey: queryKeys.messengerState });
      qc.invalidateQueries({ queryKey: queryKeys.channels });
    },
  });
}

export function useStopNgrokMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ngrokApi.stop,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.ngrokStatus });
      qc.invalidateQueries({ queryKey: queryKeys.messengerState });
      qc.invalidateQueries({ queryKey: queryKeys.channels });
    },
  });
}

export function useContactsQuery() {
  return useQuery({
    queryKey: queryKeys.contacts,
    queryFn: contactApi.list,
    refetchInterval: 10_000,
  });
}

export function useCreateContactMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: contactApi.create,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.contacts }),
  });
}

export function useAddContactNoteMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: contactApi.addNote,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.contacts }),
  });
}

export function useUpdateContactTagsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: contactApi.updateTags,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.contacts }),
  });
}

export function useUpdateContactProfileMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: contactApi.updateProfile,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.contacts }),
  });
}

export function useAgentsQuery() {
  return useQuery({ queryKey: queryKeys.agents, queryFn: teamApi.listAgents });
}

export function useInviteAgentMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: teamApi.inviteAgent,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.agents }),
  });
}

export function useUpdateAgentAvailabilityMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: teamApi.updateAvailability,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.agents }),
  });
}

export function useUpdateAgentDetailsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: teamApi.updateAgentDetails,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.agents }),
  });
}

export function useTeamsQuery() {
  return useQuery({ queryKey: queryKeys.teams, queryFn: teamApi.listTeams });
}

export function useCreateTeamMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: teamApi.createTeam,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.teams }),
  });
}

export function useUpdateTeamMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (team: Team) => teamApi.updateTeam(team),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.teams }),
  });
}

export function useAiBundleQuery() {
  return useQuery({ queryKey: queryKeys.ai, queryFn: aiApi.getBundle });
}

export function useUpdateAiSettingsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (settings: AiSettings) => aiApi.updateSettings(settings),
    onMutate: async (nextSettings) => {
      await qc.cancelQueries({ queryKey: queryKeys.ai });
      const previous = qc.getQueryData<{
        settings: AiSettings;
        knowledge: unknown[];
        usage: unknown;
      }>(queryKeys.ai);
      if (previous) {
        qc.setQueryData(queryKeys.ai, {
          ...previous,
          settings: nextSettings,
        });
      }
      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) {
        qc.setQueryData(queryKeys.ai, context.previous);
      }
    },
    onSuccess: (saved) => {
      const current = qc.getQueryData<{
        settings: AiSettings;
        knowledge: unknown[];
        usage: unknown;
      }>(queryKeys.ai);
      if (current) {
        qc.setQueryData(queryKeys.ai, {
          ...current,
          settings: saved,
        });
      }
      qc.invalidateQueries({ queryKey: queryKeys.ai });
      if (saved.autoReplyEnabled) {
        qc.invalidateQueries({ queryKey: queryKeys.conversations });
        qc.invalidateQueries({ queryKey: queryKeys.messengerState });
        qc.invalidateQueries({ queryKey: queryKeys.telegramState });
      }
    },
  });
}

export function useToggleAiAutoReplyMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: aiApi.toggleAutoReply,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.ai });
      qc.invalidateQueries({ queryKey: queryKeys.conversations });
      qc.invalidateQueries({ queryKey: queryKeys.messengerState });
      qc.invalidateQueries({ queryKey: queryKeys.telegramState });
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
  });
}

export function useAddKnowledgeMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: aiApi.addKnowledge,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.ai }),
  });
}

export function useDeleteKnowledgeMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: aiApi.deleteKnowledge,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.ai }),
  });
}

export function useAiReplyMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: aiApi.replyConversation,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.conversations });
      qc.invalidateQueries({ queryKey: queryKeys.messengerState });
      qc.invalidateQueries({ queryKey: queryKeys.telegramState });
      qc.invalidateQueries({ queryKey: queryKeys.ai });
      qc.invalidateQueries({ queryKey: queryKeys.dashboard });
    },
  });
}

export function useAiSuggestionsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: aiApi.suggestReplies,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.ai }),
  });
}

export function useAiSandboxMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: aiApi.runSandbox,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.ai }),
  });
}

export function useAiBrainQuery(contactId?: string) {
  return useQuery({
    queryKey: contactId ? ([...queryKeys.aiBrain, contactId] as const) : queryKeys.aiBrain,
    queryFn: () => aiApi.getBrain(contactId),
    refetchInterval: 15_000,
  });
}

export function useCreateBrainEntryMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: aiApi.createBrainEntry,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.aiBrain }),
  });
}

export function useUpdateBrainEntryMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: aiApi.updateBrainEntry,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.aiBrain }),
  });
}

export function useDeleteBrainEntryMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: aiApi.deleteBrainEntry,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.aiBrain }),
  });
}

export function useUpsertBrainUserMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: aiApi.upsertBrainUser,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.aiBrain });
      qc.invalidateQueries({ queryKey: queryKeys.contacts });
      qc.invalidateQueries({ queryKey: queryKeys.conversations });
    },
  });
}

export function useDeleteBrainUserMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: aiApi.deleteBrainUser,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.aiBrain }),
  });
}

export function useAiProvidersQuery() {
  return useQuery({
    queryKey: queryKeys.aiProviders,
    queryFn: aiApi.getProviders,
  });
}

export function useCreateAiProviderMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: aiApi.createProvider,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.aiProviders }),
  });
}

export function useUpdateAiProviderMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: aiApi.updateProvider,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.aiProviders }),
  });
}

export function useDeleteAiProviderMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: aiApi.deleteProvider,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.aiProviders }),
  });
}

export function useTestAiProviderMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: aiApi.testProvider,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.aiProviders }),
  });
}

export function useBillingAuditQuery() {
  return useQuery({ queryKey: queryKeys.billingAudit, queryFn: billingApi.getBundle });
}

export function useUpdateSubscriptionMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<SubscriptionState>) => billingApi.updateSubscription(patch),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.billingAudit });
      qc.invalidateQueries({ queryKey: queryKeys.workspaces });
      qc.invalidateQueries({ queryKey: queryKeys.ai });
      qc.invalidateQueries({ queryKey: queryKeys.channels });
      qc.invalidateQueries({ queryKey: queryKeys.messengerState });
      qc.invalidateQueries({ queryKey: queryKeys.telegramState });
      qc.invalidateQueries({ queryKey: queryKeys.widgetConfig });
    },
  });
}

export function useBillingCheckoutMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: billingApi.checkout,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.billingAudit });
      qc.invalidateQueries({ queryKey: queryKeys.workspaces });
      qc.invalidateQueries({ queryKey: queryKeys.ai });
      qc.invalidateQueries({ queryKey: queryKeys.channels });
      qc.invalidateQueries({ queryKey: queryKeys.messengerState });
      qc.invalidateQueries({ queryKey: queryKeys.telegramState });
      qc.invalidateQueries({ queryKey: queryKeys.widgetConfig });
    },
  });
}

export function useCreateBillingInvoiceMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: billingApi.createInvoice,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.billingAudit });
    },
  });
}

export function useMarkBillingInvoicePaidMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: billingApi.markInvoicePaid,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.billingAudit });
    },
  });
}

export function useUpdatePaymentMethodMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: billingApi.updatePaymentMethod,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.billingAudit }),
  });
}

export function useWidgetConfigQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.widgetConfig,
    queryFn: settingsApi.getWidget,
    enabled,
    retry: false,
  });
}

export function useUpdateWidgetConfigMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (config: ChatWidgetConfig) => settingsApi.updateWidget(config),
    onSuccess: (updated) => {
      qc.setQueryData(queryKeys.widgetConfig, updated);
    },
  });
}

export function useSettingsBundleQuery() {
  return useQuery({ queryKey: queryKeys.settingsDeveloper, queryFn: settingsApi.getBundle });
}

export function useCreateApiKeyMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: settingsApi.createApiKey,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.settingsDeveloper }),
  });
}

export function useRevokeApiKeyMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: settingsApi.revokeApiKey,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.settingsDeveloper }),
  });
}

export function useUpdateWebhookConfigMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (config: WebhookEndpointConfig) => settingsApi.updateWebhookConfig(config),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.settingsDeveloper }),
  });
}

export function useSmtpConfigQuery() {
  return useQuery({
    queryKey: queryKeys.smtpConfig,
    queryFn: settingsApi.getSmtp,
    retry: false,
  });
}

export function useUpdateSmtpConfigMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: SmtpConfigUpdatePayload) => settingsApi.updateSmtp(payload),
    onSuccess: (updated) => {
      qc.setQueryData(queryKeys.smtpConfig, updated);
      qc.invalidateQueries({ queryKey: queryKeys.billingAudit });
    },
  });
}

export function useTestSmtpConfigMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: settingsApi.testSmtp,
    onSuccess: (res) => {
      if (res.config) {
        qc.setQueryData(queryKeys.smtpConfig, res.config);
      }
      qc.invalidateQueries({ queryKey: queryKeys.billingAudit });
    },
  });
}

export function useSessionsQuery() {
  return useQuery({ queryKey: queryKeys.sessions, queryFn: settingsApi.listSessions });
}

export function useRevokeSessionMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: settingsApi.revokeSession,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.sessions }),
  });
}

export function useEcommerceOverviewQuery() {
  return useQuery({
    queryKey: queryKeys.ecommerce,
    queryFn: ecommerceApi.getOverview,
  });
}

export function useUpdateEcommerceConfigMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ecommerceApi.updateConfig,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.ecommerce }),
  });
}

export function useSyncEcommerceProductsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ecommerceApi.syncProducts,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.ecommerce }),
  });
}

export function useCreateEcommerceProductMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ecommerceApi.createProduct,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.ecommerce }),
  });
}

export function useUpdateEcommerceProductMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ecommerceApi.updateProduct,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.ecommerce }),
  });
}

export function useDeleteEcommerceProductMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ecommerceApi.deleteProduct,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.ecommerce }),
  });
}

export function useImportEcommerceProductsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ecommerceApi.importProducts,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.ecommerce }),
  });
}



export function useCreateEcommerceOrderMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ecommerceApi.createOrder,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.ecommerce }),
  });
}

export function useUpdateEcommerceOrderStatusMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ecommerceApi.updateOrderStatus,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.ecommerce }),
  });
}

export function useUpdateEcommerceOrderPaymentStatusMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ecommerceApi.updateOrderPaymentStatus,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.ecommerce }),
  });
}

export function useUpdateEcommerceCancelRequestMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ecommerceApi.updateOrderCancelRequest,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.ecommerce }),
  });
}

export function useDeleteEcommerceOrderMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ecommerceApi.deleteOrder,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.ecommerce }),
  });
}

export function useCreateEcommercePaymentMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ecommerceApi.createPayment,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.ecommerce }),
  });
}



export function useCreatePaymentApiMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ecommerceApi.createPaymentApi,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.ecommerce }),
  });
}

export function useUpdatePaymentApiMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ecommerceApi.updatePaymentApi,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.ecommerce }),
  });
}

export function useDeletePaymentApiMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ecommerceApi.deletePaymentApi,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.ecommerce }),
  });
}

export function useSyncEcommercePaymentsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params?: string | { apiId?: string; tranId?: string }) =>
      ecommerceApi.syncPayments(params),
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.ecommerce }),
  });
}

export function useDeleteEcommercePaymentMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ecommerceApi.deletePayment,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.ecommerce }),
  });
}

export function useUsersQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.users,
    queryFn: usersApi.list,
    enabled,
    retry: false,
  });
}

export function useCreateUserMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: usersApi.create,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.users });
      qc.invalidateQueries({ queryKey: queryKeys.agents });
      qc.invalidateQueries({ queryKey: queryKeys.billingAudit });
    },
  });
}

export function useUpdateUserMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: usersApi.update,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.users });
      qc.invalidateQueries({ queryKey: queryKeys.agents });
      qc.invalidateQueries({ queryKey: queryKeys.billingAudit });
    },
  });
}

export function useDeleteUserMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: usersApi.remove,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.users });
      qc.invalidateQueries({ queryKey: queryKeys.billingAudit });
    },
  });
}

export function useRolePermissionsQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.rolePermissions,
    queryFn: usersApi.getRolePermissions,
    enabled,
    retry: false,
  });
}

export function useUpdateRolePermissionsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: usersApi.updateRolePermissions,
    onSuccess: (updated) => {
      qc.setQueryData(queryKeys.rolePermissions, updated);
      qc.invalidateQueries({ queryKey: queryKeys.users });
      qc.invalidateQueries({ queryKey: queryKeys.agents });
      qc.invalidateQueries({ queryKey: queryKeys.billingAudit });
    },
  });
}

