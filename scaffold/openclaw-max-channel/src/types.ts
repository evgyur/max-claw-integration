export type MaxAuthMode = "raw" | "bearer";

export type MaxAccountConfig = {
  enabled?: boolean;
  apiBaseUrl: string;
  apiToken: string;
  authMode?: MaxAuthMode;
  webhookSecret?: string;
  botName?: string;
  requestTimeoutMs?: number;
  sendPath?: string;
  updatesPath?: string;
  retryMaxAttempts?: number;
  retryBaseDelayMs?: number;
  defaultFormat?: "markdown" | "html";
};

export type MaxChannelConfig = {
  enabled?: boolean;
  accounts: Record<string, MaxAccountConfig>;
};

export type MaxSendMessageRequest = {
  target: { kind: "chat"; id: string } | { kind: "user"; id: string };
  text: string;
  replyToMessageId?: string;
  format?: "markdown" | "html";
  notify?: boolean;
};

export type MaxInboundUpdate = {
  updateId: string;
  updateType?: string;
  chatId: string;
  senderId: string;
  senderName?: string;
  messageId: string;
  text?: string;
  timestamp?: string;
  raw?: unknown;
};

export type DedupeStore = {
  has: (key: string) => boolean;
  put: (key: string) => void;
};
