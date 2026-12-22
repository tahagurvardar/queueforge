const LOCAL_SERVICE = "http://127.0.0.1:* http://localhost:*";

/**
 * The optional service runs on the computer of the person who uses it. A
 * public site must not be able to reach it, so Vercel builds leave it out.
 */
export function contentSecurityPolicy(allowLocalService: boolean): string {
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${allowLocalService ? ` ${LOCAL_SERVICE}` : ""}`,
    "worker-src 'self' blob:",
    "child-src 'self' blob:",
    "media-src 'none'",
    "manifest-src 'self'",
  ].join("; ");
}

export interface SecurityHeader {
  readonly key: string;
  readonly value: string;
}

export function buildSecurityHeaders(
  vercelEnvironment = process.env.VERCEL_ENV,
): readonly SecurityHeader[] {
  const headers: SecurityHeader[] = [
    {
      key: "Content-Security-Policy",
      value: contentSecurityPolicy(vercelEnvironment === undefined),
    },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value:
        "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
    },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  ];
  if (vercelEnvironment === "production") {
    headers.push({
      key: "Strict-Transport-Security",
      value: "max-age=63072000; includeSubDomains; preload",
    });
  }
  return headers;
}
