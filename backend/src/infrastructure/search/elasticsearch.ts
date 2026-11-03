import { env } from '../../config/env.js';
import { AppError } from '../../domain/errors/app-error.js';

export const EMAIL_SEARCH_INDEX = 'reachinbox-emails';

function headers(json = true): HeadersInit {
  const result: Record<string, string> = json ? { 'content-type': 'application/json' } : {};
  if (env.elasticsearchUsername && env.elasticsearchPassword) {
    result.authorization = `Basic ${Buffer.from(`${env.elasticsearchUsername}:${env.elasticsearchPassword}`).toString('base64')}`;
  }
  return result;
}

function endpoint(path: string) {
  return `${env.elasticsearchUrl.replace(/\/$/, '')}${path}`;
}

export async function ensureEmailSearchIndex() {
  const head = await fetch(endpoint(`/${EMAIL_SEARCH_INDEX}`), { method: 'HEAD', headers: headers(false), signal: AbortSignal.timeout(10_000) });
  if (head.ok) return;
  if (head.status !== 404) throw new AppError('Elasticsearch index check failed', 503, 'SEARCH_UNAVAILABLE');
  const create = await fetch(endpoint(`/${EMAIL_SEARCH_INDEX}`), {
    method: 'PUT',
    headers: headers(),
    body: JSON.stringify({
      mappings: {
        properties: {
          id: { type: 'keyword' },
          userId: { type: 'keyword' },
          recipient: { type: 'text', fields: { keyword: { type: 'keyword' } } },
          subject: { type: 'text' },
          body: { type: 'text' },
          status: { type: 'keyword' },
          scheduledAt: { type: 'date' },
          sentAt: { type: 'date' },
        },
      },
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!create.ok && create.status !== 400) throw new AppError('Elasticsearch index could not be created', 503, 'SEARCH_UNAVAILABLE');
}

export async function putEmailDocument(id: string, document: Record<string, unknown>) {
  await ensureEmailSearchIndex();
  const response = await fetch(endpoint(`/${EMAIL_SEARCH_INDEX}/_doc/${encodeURIComponent(id)}`), {
    method: 'PUT',
    headers: headers(),
    body: JSON.stringify(document),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new AppError('Elasticsearch could not index an email', 503, 'SEARCH_INDEX_FAILED');
}

export async function searchEmailDocuments(userId: string, query: string) {
  await ensureEmailSearchIndex();
  const response = await fetch(endpoint(`/${EMAIL_SEARCH_INDEX}/_search`), {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({
      size: 100,
      query: {
        bool: {
          filter: [{ term: { userId } }],
          // Match complete earlier terms and allow the final typed term to be a prefix,
          // so queries like "Deployin" can find a subject containing "Deploying".
          must: [{ multi_match: { query, fields: ['recipient', 'subject', 'body'], type: 'bool_prefix' } }],
        },
      },
      sort: [{ scheduledAt: { order: 'desc' } }],
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new AppError('Elasticsearch search failed', 503, 'SEARCH_UNAVAILABLE');
  const result = await response.json() as { hits?: { hits?: Array<{ _source?: Record<string, unknown> }> } };
  return (result.hits?.hits ?? []).map((hit) => hit._source).filter(Boolean);
}
