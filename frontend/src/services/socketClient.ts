import { io, Socket } from 'socket.io-client';
import { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/hooks/useQueries';
import { triggerIncomingMessagePush } from '@/services/notifications';

export type SocketStatus = 'connecting' | 'connected' | 'disconnected';

export interface ServerToClientEvents {
  'message:created': (payload: { conversationId: string; messageId: string }) => void;
  'conversation:updated': (payload: { conversationId: string }) => void;
  'agent:availability': (payload: { agentId: string; availability: string }) => void;
  'workflow:executed': (payload: { workflowId: string }) => void;
  'messenger:webhook': (payload: { kind: string; ok: boolean; timestamp: string }) => void;
  'telegram:webhook': (payload: { kind: string; ok: boolean; timestamp: string }) => void;
  'ai:updated': (payload: { enabled?: boolean; autoReplyEnabled?: boolean; kind?: string }) => void;
  'ecommerce:updated': (payload: { kind: string; orderId?: string; orderNumber?: string }) => void;
  'billing:updated': (payload: { planId: string; cadence: string; invoiceId?: string }) => void;
  'ngrok:status': (payload: { active: boolean; url: string | null }) => void;
  'notification:new': (payload: {
    id: string;
    title: string;
    detail: string;
    time: string;
    conversationId?: string;
    avatarUrl?: string;
  }) => void;
}

export interface ClientToServerEvents {
  'workspace:join': (workspaceId: string) => void;
  'conversation:typing': (payload: { conversationId: string; isTyping: boolean }) => void;
}

const SOCKET_URL =
  import.meta.env.VITE_WS_URL ||
  import.meta.env.VITE_SERVER_ORIGIN ||
  '';

let socketInstance: Socket<ServerToClientEvents, ClientToServerEvents> | null = null;

export function isSocketLiveMode(): boolean {
  return typeof window !== 'undefined';
}

export function getSocketClient(): Socket<ServerToClientEvents, ClientToServerEvents> | null {
  if (!isSocketLiveMode()) return null;

  if (!socketInstance) {
    const target = SOCKET_URL || window.location.origin;
    socketInstance = io(target, {
      path: '/socket.io',
      autoConnect: false,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 20,
      reconnectionDelay: 1200,
    });
  }
  return socketInstance;
}

export function connectWorkspaceSocket(
  workspaceId: string,
  authToken: string | null,
  queryClient: QueryClient
): () => void {
  const socket = getSocketClient();
  if (!socket) {
    return () => {};
  }

  socket.auth = authToken ? { token: authToken } : {};
  if (!socket.connected) {
    socket.connect();
  }

  const handleConnect = () => {
    socket.emit('workspace:join', workspaceId);
    queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
    queryClient.invalidateQueries({ queryKey: queryKeys.messengerState });
  };

  const handleMessageCreated = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
    queryClient.invalidateQueries({ queryKey: queryKeys.contacts });
    queryClient.invalidateQueries({ queryKey: queryKeys.messengerState });
    queryClient.invalidateQueries({ queryKey: queryKeys.telegramState });
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    queryClient.invalidateQueries({ queryKey: queryKeys.ai });
  };

  const handleConversationUpdated = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
    queryClient.invalidateQueries({ queryKey: queryKeys.contacts });
    queryClient.invalidateQueries({ queryKey: queryKeys.messengerState });
    queryClient.invalidateQueries({ queryKey: queryKeys.telegramState });
  };

  const handleMessengerWebhook = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.messengerState });
    queryClient.invalidateQueries({ queryKey: queryKeys.channels });
    queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
    queryClient.invalidateQueries({ queryKey: queryKeys.contacts });
  };

  const handleTelegramWebhook = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.telegramState });
    queryClient.invalidateQueries({ queryKey: queryKeys.channels });
    queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
    queryClient.invalidateQueries({ queryKey: queryKeys.contacts });
  };

  const handleNgrokStatus = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.ngrokStatus });
    queryClient.invalidateQueries({ queryKey: queryKeys.messengerState });
    queryClient.invalidateQueries({ queryKey: queryKeys.channels });
  };

  const handleAgentAvailability = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.agents });
  };

  const handleWorkflowExecuted = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.executions });
    queryClient.invalidateQueries({ queryKey: queryKeys.workflows });
  };

  const handleNotification = (payload: {
    id: string;
    title: string;
    detail: string;
    time: string;
    conversationId?: string;
    avatarUrl?: string;
  }) => {
    triggerIncomingMessagePush(payload);
  };

  const handleAiUpdated = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.ai });
    queryClient.invalidateQueries({ queryKey: queryKeys.aiBrain });
    queryClient.invalidateQueries({ queryKey: queryKeys.contacts });
  };

  const handleBillingUpdated = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.billingAudit });
    queryClient.invalidateQueries({ queryKey: queryKeys.workspaces });
    queryClient.invalidateQueries({ queryKey: queryKeys.ai });
    queryClient.invalidateQueries({ queryKey: queryKeys.channels });
    queryClient.invalidateQueries({ queryKey: queryKeys.messengerState });
    queryClient.invalidateQueries({ queryKey: queryKeys.telegramState });
    queryClient.invalidateQueries({ queryKey: queryKeys.widgetConfig });
  };

  const handleEcommerceUpdated = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.ecommerce });
  };

  socket.on('connect', handleConnect);
  socket.on('message:created', handleMessageCreated);
  socket.on('conversation:updated', handleConversationUpdated);
  socket.on('messenger:webhook', handleMessengerWebhook);
  socket.on('telegram:webhook', handleTelegramWebhook);
  socket.on('ai:updated', handleAiUpdated);
  socket.on('ecommerce:updated', handleEcommerceUpdated);
  socket.on('billing:updated', handleBillingUpdated);
  socket.on('ngrok:status', handleNgrokStatus);
  socket.on('agent:availability', handleAgentAvailability);
  socket.on('workflow:executed', handleWorkflowExecuted);
  socket.on('notification:new', handleNotification);

  if (socket.connected) {
    socket.emit('workspace:join', workspaceId);
  }

  return () => {
    socket.off('connect', handleConnect);
    socket.off('message:created', handleMessageCreated);
    socket.off('conversation:updated', handleConversationUpdated);
    socket.off('messenger:webhook', handleMessengerWebhook);
    socket.off('telegram:webhook', handleTelegramWebhook);
    socket.off('ai:updated', handleAiUpdated);
    socket.off('ecommerce:updated', handleEcommerceUpdated);
    socket.off('billing:updated', handleBillingUpdated);
    socket.off('ngrok:status', handleNgrokStatus);
    socket.off('agent:availability', handleAgentAvailability);
    socket.off('workflow:executed', handleWorkflowExecuted);
    socket.off('notification:new', handleNotification);
  };
}

export function disconnectWorkspaceSocket(): void {
  if (socketInstance) {
    socketInstance.disconnect();
  }
}
