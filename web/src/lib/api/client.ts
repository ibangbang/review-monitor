export type ApiErrorPayload = {
  code: string;
  message: string;
  details?: unknown;
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, payload: ApiErrorPayload) {
    super(payload.message);
    this.name = 'ApiError';
    this.status = status;
    this.code = payload.code;
    this.details = payload.details;
  }
}

// 默认同域走 /api/v1（Vite dev 与同域反代都适用）；跨域部署时用
// VITE_API_BASE 指定完整地址，例如 https://api.example.com/api/v1。
const BASE_URL = ((import.meta.env.VITE_API_BASE as string | undefined)?.replace(/\/+$/, '') || '/api/v1');

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  workspaceId?: string | null;
  query?: Record<string, string | number | boolean | null | undefined>;
};

/**
 * 静默续期：access token 只有 15 分钟，refresh token 是滑动续期的长期会话。
 * 任何 401 先尝试续期一次再重发原请求；只有续期也失败才广播掉线。
 * 并发请求共用同一个 Promise，避免多个请求同时轮换 refresh token 触发
 * 服务端的「令牌重用」保护（会吊销全部会话）。
 */
let refreshPromise: Promise<boolean> | null = null;

function refreshSession(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const response = await fetch(`${BASE_URL}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
        });
        return response.ok;
      } catch {
        return false;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

function isAuthEntryPath(path: string): boolean {
  return (
    path.startsWith('/auth/login') ||
    path.startsWith('/auth/register') ||
    path.startsWith('/auth/refresh') ||
    path.startsWith('/auth/logout')
  );
}

export type RawResponse<T> = {
  data: T;
  meta: { requestId?: string; page?: number; pageSize?: number; total?: number };
};

export async function request<T>(path: string, options: RequestOptions = {}): Promise<RawResponse<T>> {
  const { method = 'GET', body, workspaceId, query } = options;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const queryString = search.toString();
  const url = `${BASE_URL}${path}${queryString ? `?${queryString}` : ''}`;

  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (workspaceId) headers['X-Workspace-Id'] = workspaceId;

  const init: RequestInit = {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'include',
  };

  let response: Response;
  try {
    response = await fetch(url, init);
    if (response.status === 401 && !isAuthEntryPath(path)) {
      const refreshed = await refreshSession();
      if (refreshed) response = await fetch(url, init);
      if (response.status === 401) {
        window.dispatchEvent(new CustomEvent('reviewmonitor:unauthorized'));
      }
    }
  } catch {
    throw new ApiError(0, { code: 'NETWORK_ERROR', message: '网络异常，请检查 API 服务是否运行' });
  }

  if (response.status === 204) {
    return { data: undefined as T, meta: {} };
  }

  const text = await response.text();
  const payload = text ? (JSON.parse(text) as Record<string, unknown>) : {};

  if (!response.ok) {
    const error = (payload.error ?? {}) as ApiErrorPayload;
    throw new ApiError(response.status, {
      code: error.code ?? 'REQUEST_FAILED',
      message: error.message ?? `请求失败（${response.status}）`,
      details: error.details,
    });
  }

  if (!('data' in payload)) {
    return { data: payload as T, meta: {} };
  }
  return payload as unknown as RawResponse<T>;
}

export async function requestData<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { data } = await request<T>(path, options);
  return data;
}

export type ListResult<T> = { items: T[]; total: number; page: number; pageSize: number };

export async function requestList<T>(
  path: string,
  options: RequestOptions & { page?: number; pageSize?: number } = {},
): Promise<ListResult<T>> {
  const { page, pageSize, query, method, body, workspaceId, ...rest } = options;
  // 其余平铺字段（applicationId / status / keyword / sort…）都是查询参数，必须落到 query 上，
  // 否则筛选条件根本不会发到服务端（曾经导致评论列表「选了应用还是全部数据」）。
  const response = await request<T[]>(path, {
    method,
    body,
    workspaceId,
    query: { ...(rest as Record<string, string | number | boolean | null | undefined>), ...query, page, pageSize },
  });
  const data = Array.isArray(response.data) ? response.data : [];
  return {
    items: data,
    total: response.meta.total ?? data.length,
    page: response.meta.page ?? page ?? 1,
    pageSize: response.meta.pageSize ?? pageSize ?? 20,
  };
}

/**
 * 二进制下载（CSV 导出）。响应不是 JSON 信封，所以单独走一条通道，
 * 仍然复用 401 广播与错误体解析。
 */
export async function requestBlob(
  path: string,
  options: { workspaceId?: string | null; query?: Record<string, string | number | boolean | null | undefined> } = {},
): Promise<{ blob: Blob; filename: string }> {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const queryString = search.toString();
  const headers: Record<string, string> = {};
  if (options.workspaceId) headers['X-Workspace-Id'] = options.workspaceId;

  const url = `${BASE_URL}${path}${queryString ? `?${queryString}` : ''}`;
  const init: RequestInit = { headers, credentials: 'include' };
  let response: Response;
  try {
    response = await fetch(url, init);
    if (response.status === 401 && !isAuthEntryPath(path)) {
      const refreshed = await refreshSession();
      if (refreshed) response = await fetch(url, init);
      if (response.status === 401) {
        window.dispatchEvent(new CustomEvent('reviewmonitor:unauthorized'));
      }
    }
  } catch {
    throw new ApiError(0, { code: 'NETWORK_ERROR', message: '网络异常，请检查 API 服务是否运行' });
  }
  if (!response.ok) {
    const text = await response.text();
    let error: ApiErrorPayload = { code: 'REQUEST_FAILED', message: `导出失败（${response.status}）` };
    try {
      const payload = JSON.parse(text) as { error?: ApiErrorPayload };
      if (payload.error) error = payload.error;
    } catch {
      // 非 JSON 错误体，用默认文案
    }
    throw new ApiError(response.status, error);
  }
  const disposition = response.headers.get('content-disposition') ?? '';
  const match = /filename="?([^";]+)"?/.exec(disposition);
  return { blob: await response.blob(), filename: match?.[1] ?? 'reviews.csv' };
}
