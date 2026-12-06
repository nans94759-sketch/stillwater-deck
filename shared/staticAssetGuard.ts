const STATIC_ASSET_EXT_RE =
  /\.(?:js|mjs|cjs|css|map|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|eot|avif|wasm)$/i;

/**
 * Returns true if the request path targets a built static asset (e.g. /assets/*.js)
 * that must NEVER fall through to the SPA index.html handler.
 */
export function isStaticAssetRequestPath(reqPath: string): boolean {
  const clean = reqPath.split('?')[0].split('#')[0];
  if (clean.startsWith('/assets/')) return true;
  return STATIC_ASSET_EXT_RE.test(clean);
}
