import siteJson from '../data/site.json' with { type: 'json' };

const FORBIDDEN_SUBDOMAIN_PREFIXES = ['www.', 'blog.', 'go.', 'm.', 'cdn.'];

export function normalizeApexOrigin(raw?: string | null): string | null {
  if (!raw) return null;
  let candidate = String(raw).trim();
  if (!candidate) return null;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    let host = parsed.hostname.toLowerCase();
    for (const prefix of FORBIDDEN_SUBDOMAIN_PREFIXES) {
      if (host.startsWith(prefix)) {
        host = host.slice(prefix.length);
      }
    }
    if (!host || !host.includes('.')) return null;
    const portSuffix = parsed.port ? `:${parsed.port}` : '';
    return `https://${host}${portSuffix}`;
  } catch {
    return null;
  }
}

/** Single-source canonical apex origin resolver with zero-subdomain enforcement. */
export function getSiteOrigin(): string {
  const fromEnv =
    normalizeApexOrigin(process.env.SITE_URL) ??
    normalizeApexOrigin(process.env.SITE_DOMAIN);
  if (fromEnv) return fromEnv;
  const fromJson =
    normalizeApexOrigin(siteJson.base_url) ?? normalizeApexOrigin(siteJson.domain);
  return fromJson ?? 'https://2027mofashangwang.example';
}

export function getSiteHost(): string {
  return new URL(getSiteOrigin()).host;
}
