/**
 * Pages Functions 反代：把同源 /api/* 转发到 edge Worker。
 *
 * 为什么不用 VITE_API_BASE 直连 Worker：pages.dev 与 workers.dev 属于不同站点，
 * 会话 Cookie 是 SameSite=Lax，跨站请求不会带上，登录态会直接失效。
 * 这里保持同源，Cookie 由浏览器挂在 pages.dev 上，Worker 那边只需把
 * WEB_ORIGIN / DASH_ORIGIN 配成 Pages 域名（Origin 校验照旧生效）。
 */
interface Env {
  /** 覆盖时填 Worker 源，例如 https://reviewmonitor-edge.wkgw.workers.dev */
  API_UPSTREAM?: string;
}

const DEFAULT_UPSTREAM = 'https://reviewmonitor-edge.wkgw.workers.dev';

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> => {
  const { request, env } = context;
  const url = new URL(request.url);
  const upstream = (env.API_UPSTREAM || DEFAULT_UPSTREAM).replace(/\/+$/, '');
  const target = `${upstream}${url.pathname}${url.search}`;

  const headers = new Headers(request.headers);
  headers.delete('host');
  headers.delete('cf-connecting-ip');
  headers.delete('cf-ipcountry');
  if (request.headers.get('cf-connecting-ip')) {
    headers.set('x-forwarded-for', request.headers.get('cf-connecting-ip') as string);
  }

  const upstreamResponse = await fetch(target, {
    method: request.method,
    headers,
    body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
    redirect: 'manual',
  });

  const responseHeaders = new Headers(upstreamResponse.headers);
  // 多个 Set-Cookie 会被 Headers 合并，必须逐个取出来重新 append。
  const cookies = (upstreamResponse.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie?.() ?? [];
  responseHeaders.delete('set-cookie');
  for (const cookie of cookies) responseHeaders.append('set-cookie', cookie);
  responseHeaders.delete('content-encoding');
  responseHeaders.delete('content-length');

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    headers: responseHeaders,
  });
};
