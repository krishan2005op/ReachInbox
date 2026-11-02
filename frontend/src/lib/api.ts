import type { ApiError, AuthUser, EmailRecord, Sender, SlackStatus } from '../types/api';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: {
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
      ...init?.headers,
    },
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({})) as ApiError;
    throw new Error(payload.error?.message ?? `Request failed (${response.status})`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const api = {
  getCurrentUser: () => request<{ user: AuthUser; authMode: 'google' | 'development' }>('/api/auth/me'),
  logout: () => request<void>('/api/auth/logout', { method: 'POST' }),
  listSenders: async () => (await request<{ senders: Sender[] }>('/api/senders')).senders,
  createSender: async (payload: {
    email: string;
    displayName?: string;
    smtpHost: string;
    smtpPort: number;
    smtpSecure: boolean;
    smtpUsername: string;
    smtpPassword: string;
  }) => (await request<{ sender: Sender }>('/api/senders', { method: 'POST', body: JSON.stringify({ ...payload, displayName: payload.displayName?.trim() || undefined }) })).sender,
  listEmails: async () => (await request<{ emails: EmailRecord[] }>('/api/emails?limit=500')).emails,
  searchEmails: async (query: string) => (await request<{ results: EmailRecord[] }>(`/api/search?q=${encodeURIComponent(query)}`)).results,
  schedule: (payload: {
    senderId: string;
    subject: string;
    body: string;
    recipients: string[];
    startAt: string;
    delayBetweenMs: number;
    hourlyLimit: number;
  }) => request<{ campaignId: string; totalEmails: number; reused: boolean }>('/api/schedules', {
    method: 'POST',
    headers: { 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify(payload),
  }),
  slackStatus: () => request<SlackStatus>('/api/integrations/slack/status'),
  disconnectSlack: () => request<void>('/api/integrations/slack/disconnect', { method: 'POST' }),
};
