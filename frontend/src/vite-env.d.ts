/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_NAME?: string;
  readonly VITE_APP_ENV?: string;
  readonly VITE_APP_PUBLIC_URL?: string;
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_SERVER_ORIGIN?: string;
  readonly VITE_WS_URL?: string;
  readonly VITE_HEALTH_CHECK_URL?: string;
  readonly VITE_PROXY_TARGET?: string;
  readonly VITE_REQUEST_TIMEOUT_MS?: string;
  readonly VITE_ENABLE_SOCKET?: string;
  readonly VITE_SOCKET_RECONNECT_ATTEMPTS?: string;
  readonly VITE_SOCKET_RECONNECT_DELAY_MS?: string;
  readonly VITE_REQUIRE_DB_CONNECTION?: string;
  readonly VITE_DB_CHECK_INTERVAL_MS?: string;
  readonly VITE_DB_HEARTBEAT_INTERVAL_MS?: string;
  readonly VITE_REQUIRE_ORIGIN_VERIFICATION?: string;
  readonly VITE_TRUSTED_BACKEND_ORIGINS?: string;
  readonly VITE_ENABLE_DEBUG_LOGS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
