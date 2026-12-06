// Optional ambient declaration for `undici`. The package is not a hard
// dependency: OS_PROXY_URL (OpenSubtitles HTTP proxy) is an opt-in feature,
// and its use goes through a dynamic import guarded by try/catch in
// providers/base.ts. When undici is not installed the proxy simply does not
// apply — the ambient declaration keeps typecheck green either way.
declare module 'undici' {
  export class ProxyAgent {
    constructor(url: string, options?: unknown);
    [key: string]: unknown;
  }
  const _default: { ProxyAgent: typeof ProxyAgent };
  export default _default;
}
