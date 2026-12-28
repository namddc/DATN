const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_CACHE_TTL_MS = 120_000;
const RETRY_DELAY_MS = 300;
const SESSION_CACHE_PREFIX = 'hanyuai_api_v1:';
const MAX_SESSION_ITEM_CHARS = 180_000;

interface CacheEntry<T = unknown> {
  data: T;
  fetchedAt: number;
}

const apiCache = new Map<string, CacheEntry>();
const inflightGets = new Map<string, Promise<unknown>>();

function readSessionCache<T>(path: string): CacheEntry<T> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(`${SESSION_CACHE_PREFIX}${path}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (parsed && typeof parsed.fetchedAt === 'number' && 'data' in parsed) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeSessionCache<T>(path: string, entry: CacheEntry<T>): void {
  if (typeof window === 'undefined') return;
  try {
    const serialized = JSON.stringify(entry);
    if (serialized.length > MAX_SESSION_ITEM_CHARS) return;
    window.sessionStorage.setItem(`${SESSION_CACHE_PREFIX}${path}`, serialized);
  } catch {
    // ignore quota errors
  }
}

function clearSessionCache(prefixes?: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const k = window.sessionStorage.key(i);
      if (!k || !k.startsWith(SESSION_CACHE_PREFIX)) continue;
      const apiPath = k.slice(SESSION_CACHE_PREFIX.length);
      if (!prefixes || prefixes.length === 0 || prefixes.some((p) => apiPath.startsWith(p))) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) {
      window.sessionStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

const syncChannel =
  typeof window !== 'undefined' && 'BroadcastChannel' in window
    ? new BroadcastChannel('hanyuai_data_sync')
    : null;

function applyLocalInvalidation(prefixes?: string[]): void {
  if (!prefixes || prefixes.length === 0) {
    apiCache.clear();
    clearSessionCache();
    return;
  }
  for (const key of apiCache.keys()) {
    if (prefixes.some((p) => key.startsWith(p))) {
      apiCache.delete(key);
    }
  }
  clearSessionCache(prefixes);
}

syncChannel?.addEventListener('message', (evt: MessageEvent) => {
  const payload = evt.data as { type?: string; prefixes?: string[] } | undefined;
  if (payload?.type === 'invalidate') {
    applyLocalInvalidation(payload.prefixes);
  } else if (payload?.type === 'clear') {
    apiCache.clear();
    inflightGets.clear();
    clearSessionCache();
  }
});

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function getCachedApi<T>(path: string): T | null {
  const mem = apiCache.get(path);
  if (mem) return mem.data as T;
  const persisted = readSessionCache<T>(path);
  if (persisted) {
    apiCache.set(path, persisted);
    return persisted.data;
  }
  return null;
}

export function setCachedApi<T>(path: string, data: T): void {
  const entry: CacheEntry<T> = { data, fetchedAt: Date.now() };
  apiCache.set(path, entry);
  writeSessionCache(path, entry);
}

export function invalidateApiCache(prefixes?: string[], broadcast = true): void {
  applyLocalInvalidation(prefixes);
  if (broadcast && syncChannel) {
    try {
      syncChannel.postMessage({ type: 'invalidate', prefixes });
    } catch {
      // ignore closed channel
    }
  }
}

export function clearApiCache(broadcast = true): void {
  apiCache.clear();
  inflightGets.clear();
  clearSessionCache();
  if (broadcast && syncChannel) {
    try {
      syncChannel.postMessage({ type: 'clear' });
    } catch {
      // ignore closed channel
    }
  }
}

function invalidateByMutationPath(path: string): void {
  if (path.startsWith('/auth/logout') || path.startsWith('/admin/sync-cache')) {
    clearApiCache();
    return;
  }
  if (path.startsWith('/admin/vocab')) {
    invalidateApiCache(['/admin/vocab', '/admin/stats', '/admin/ai-telemetry', '/vocab', '/dictionary', '/dashboard', '/stats/public']);
  } else if (path.startsWith('/admin/exams')) {
    invalidateApiCache(['/admin/exams', '/admin/stats', '/exams', '/dashboard', '/stats/public']);
  } else if (path.startsWith('/admin/users')) {
    invalidateApiCache(['/admin/users', '/admin/stats', '/auth/me']);
  } else if (path.startsWith('/admin')) {
    invalidateApiCache(['/admin/stats', '/admin/ai-telemetry', '/stats/public']);
  } else if (path.startsWith('/roadmap')) {
    invalidateApiCache(['/roadmap', '/dashboard', '/streak']);
  } else if (path.startsWith('/vocab')) {
    invalidateApiCache(['/vocab', '/dictionary', '/dashboard', '/streak']);
  } else if (path.startsWith('/grammar')) {
    invalidateApiCache(['/grammar', '/roadmap', '/dashboard', '/streak']);
  } else if (path.startsWith('/skills')) {
    invalidateApiCache(['/skills', '/roadmap', '/dashboard', '/streak']);
  } else if (path.startsWith('/exams')) {
    invalidateApiCache(['/exams', '/roadmap', '/dashboard', '/streak']);
  } else if (path.startsWith('/ai/profile')) {
    invalidateApiCache(['/roadmap', '/dashboard', '/ai/profile']);
  } else if (path.startsWith('/ai/copilot')) {
    invalidateApiCache(['/dashboard', '/ai/profile', '/streak']);
  } else if (path.startsWith('/ai/voice-turn')) {
    invalidateApiCache(['/roadmap', '/dashboard', '/ai/profile', '/streak', '/ai/sessions']);
  } else if (path.startsWith('/ai/sessions')) {
    invalidateApiCache(['/ai/sessions', '/dashboard']);
  } else if (path.startsWith('/streak')) {
    invalidateApiCache(['/streak', '/dashboard']);
  } else if (path.startsWith('/auth/profile')) {
    invalidateApiCache(['/auth/me', '/dashboard', '/roadmap']);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeout(url: string, options: RequestInit, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Yêu cầu quá thời gian chờ.')), timeoutMs);
  const externalSignal = options.signal;

  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

async function rawApiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const isGet = method === 'GET';
  const maxAttempts = isGet ? 2 : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetchWithTimeout(`/api${path}`, {
        ...options,
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(options.headers || {})
        }
      });

      if (isGet && attempt < maxAttempts && (res.status === 502 || res.status === 503 || res.status === 504)) {
        await sleep(RETRY_DELAY_MS);
        continue;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new ApiError(data.error || `Lỗi máy chủ (${res.status})`, res.status);
      }

      if (!isGet) {
        invalidateByMutationPath(path);
      }
      return data as T;
    } catch (err: any) {
      const callerAborted = Boolean(options.signal?.aborted);
      if (isGet && attempt < maxAttempts && !callerAborted && !(err instanceof ApiError)) {
        await sleep(RETRY_DELAY_MS);
        continue;
      }
      if (err?.name === 'AbortError' && !callerAborted) {
        throw new ApiError('Kết nối máy chủ bị quá thời gian. Vui lòng thử lại.', 408);
      }
      throw err;
    }
  }

  throw new ApiError('Không thể kết nối máy chủ.', 503);
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  return rawApiFetch<T>(path, options);
}

export async function apiFetchCached<T>(
  path: string,
  opts: { ttlMs?: number; force?: boolean } = {}
): Promise<T> {
  const ttlMs = opts.ttlMs ?? DEFAULT_CACHE_TTL_MS;
  let hit = apiCache.get(path);
  if (!hit) {
    const persisted = readSessionCache<T>(path);
    if (persisted) {
      apiCache.set(path, persisted);
      hit = persisted;
    }
  }
  if (!opts.force && hit && Date.now() - hit.fetchedAt < ttlMs) {
    return hit.data as T;
  }

  const pending = inflightGets.get(path);
  if (pending) {
    return pending as Promise<T>;
  }

  const promise = rawApiFetch<T>(path)
    .then((data) => {
      setCachedApi(path, data);
      return data;
    })
    .finally(() => {
      inflightGets.delete(path);
    });

  inflightGets.set(path, promise);
  return promise;
}

export async function streamAiMessage(
  sessionId: string,
  content: string,
  mode: string,
  onDelta: (delta: string) => void,
  onDone: (payload: { message: any; sessionTitle?: string; isFallback: boolean }) => void,
  signal?: AbortSignal,
  imageBase64?: string
): Promise<void> {
  const res = await fetch(`/api/ai/sessions/${sessionId}/messages`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      content,
      mode,
      ...(imageBase64 ? { imageBase64 } : {})
    }),
    signal
  });

  if (!res.ok || !res.body) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Không thể kết nối AI Gia sư.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const raw = trimmed.slice(5).trim();
      if (!raw) continue;
      let evt: any;
      try {
        evt = JSON.parse(raw);
      } catch {
        continue;
      }
      if (evt.type === 'delta' && evt.delta) onDelta(evt.delta);
      if (evt.type === 'done') {
        invalidateApiCache(['/dashboard', '/ai/profile', '/streak', '/ai/sessions']);
        onDone(evt);
      }
      if (evt.type === 'error') {
        throw new Error(evt.error || 'AI error');
      }
    }
  }
}
