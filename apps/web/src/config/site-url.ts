const LOCAL_APP_URL = "http://localhost:3000";

export function parseAppUrl(value: string | undefined): URL | null {
  if (value === undefined || value.trim() === "") {
    return null;
  }
  try {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username !== "" ||
      url.password !== "" ||
      url.pathname !== "/" ||
      url.search !== "" ||
      url.hash !== ""
    ) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

export function getAppUrl(
  value: string | undefined = process.env.NEXT_PUBLIC_APP_URL,
  vercelProductionUrl: string | undefined = process.env
    .VERCEL_PROJECT_PRODUCTION_URL,
  vercelDeploymentUrl: string | undefined = process.env.VERCEL_URL,
): URL {
  return (
    parseAppUrl(value) ??
    parseVercelHostname(vercelProductionUrl) ??
    parseVercelHostname(vercelDeploymentUrl) ??
    new URL(LOCAL_APP_URL)
  );
}

export function canonicalUrl(
  pathname: string,
  value: string | undefined = process.env.NEXT_PUBLIC_APP_URL,
): string {
  const relativePath = pathname.replace(/^\/+/, "");
  return new URL(relativePath, getAppUrl(value)).toString();
}

function parseVercelHostname(value: string | undefined): URL | null {
  if (value === undefined || value.trim() === "") {
    return null;
  }
  return parseAppUrl(value.includes("://") ? value : `https://${value.trim()}`);
}

export function readLocalRecordId(value: unknown): string | null {
  return typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    /^[a-zA-Z0-9._:-]+$/.test(value)
    ? value
    : null;
}
