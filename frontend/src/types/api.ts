export type EmailStatus = 'SCHEDULED' | 'QUEUED' | 'SENDING' | 'SENT' | 'FAILED' | 'AMBIGUOUS';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
}

export interface EmailRecord {
  id: string;
  recipient: string;
  subject: string;
  body: string;
  status: EmailStatus;
  scheduledAt: string;
  sentAt: string | null;
  createdAt: string;
  smtpPreviewUrl?: string | null;
}

export interface Sender {
  id: string;
  email: string;
  displayName: string | null;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  isEnabled: boolean;
  createdAt: string;
}

export interface SlackStatus {
  connected: boolean;
  teamName?: string;
  channelName?: string | null;
  connectedAt?: string;
}

export interface ApiError {
  error?: { code?: string; message?: string };
}
