/**
 * Resolves a public asset path relative to Vite's configured `BASE_URL`
 * so assets work cleanly at `/` or under a GitHub Pages subpath.
 */
export function assetUrl(relativePath: string, baseUrl: string = import.meta.env.BASE_URL): string {
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const cleanPath = relativePath.replace(/^\/+/, '');
  return `${normalizedBase}${cleanPath}`;
}
