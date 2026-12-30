import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { NextRequest, NextResponse } from "next/server";
import { requestPinnedUrl, type ResolvedAddress } from "@/lib/http/pinned-request";
import { isUnsafeHostname, isUnsafeIpAddress, normalizeHostname } from "@/lib/http/ssrf";
import { verifySignedImageParams } from "@/lib/images";
import { getJellyfinAuthHeader } from "@/lib/jellyfin/client";
import { getRuntimeConfig } from "@/lib/settings/store";

export const runtime = "nodejs";

const CACHE_CONTROL = "private, max-age=3600, stale-while-revalidate=86400";
const MAX_REDIRECTS = 3;
const INVALID_IMAGE_SOURCE_ERROR = "Invalid image source";
const IMAGE_TIMEOUT_ERROR = "Image request timed out";
const FALLBACK_IMAGE_CONTENT_TYPES = new Map<string, string>([
  [".avif", "image/avif"],
  [".bmp", "image/bmp"],
  [".gif", "image/gif"],
  [".ico", "image/x-icon"],
  [".jpeg", "image/jpeg"],
  [".jpg", "image/jpeg"],
  [".png", "image/png"],
  [".webp", "image/webp"],
]);

type ImageOriginSet = Set<string>;
type ImageRequestContext = {
  allowedPrivateOrigins: ImageOriginSet;
  jellyfinOrigin?: string;
  jellyfinApiKey?: string;
  lidarrOrigin?: string;
  lidarrApiKey?: string;
};

type UpstreamImageResponse = {
  body: ReadableStream<Uint8Array> | null;
  headers: Headers;
  status: number;
};

const createTimeoutError = (): Error & { status: number } =>
  Object.assign(new Error(IMAGE_TIMEOUT_ERROR), { status: 504 });

const withAbortDeadline = async <T>(operation: Promise<T>, signal?: AbortSignal): Promise<T> => {
  if (!signal) {
    return operation;
  }

  if (signal.aborted) {
    throw createTimeoutError();
  }

  return await new Promise<T>((resolve, reject) => {
    const handleAbort = () => reject(createTimeoutError());

    signal.addEventListener("abort", handleAbort, { once: true });
    operation.then(resolve, reject).finally(() => {
      signal.removeEventListener("abort", handleAbort);
    });
  });
};

const getOrigin = (value: string | null | undefined): string | undefined => {
  if (!value) {
    return undefined;
  }

  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return undefined;
    }

    return url.origin;
  } catch {
    return undefined;
  }
};

const getImageRequestContext = async (): Promise<ImageRequestContext> => {
  const config = await getRuntimeConfig();
  const lidarrOrigin = getOrigin(config.lidarrUrl);
  const jellyfinOrigin = getOrigin(config.jellyfinUrl);

  return {
    allowedPrivateOrigins: new Set(
      [lidarrOrigin, jellyfinOrigin]
      .filter((origin): origin is string => Boolean(origin))
    ),
    jellyfinApiKey: config.jellyfinApiKey ?? undefined,
    jellyfinOrigin,
    lidarrApiKey: config.lidarrApiKey ?? undefined,
    lidarrOrigin,
  };
};

const isAllowedPrivateImageOrigin = (url: URL, allowedOrigins: ImageOriginSet): boolean =>
  allowedOrigins.has(url.origin);

const getFallbackImageContentType = (url: URL): string | undefined => {
  const pathname = url.pathname.toLowerCase();

  for (const [extension, contentType] of FALLBACK_IMAGE_CONTENT_TYPES) {
    if (pathname.endsWith(extension)) {
      return contentType;
    }
  }

  return undefined;
};

const getSafeImageContentType = (contentType: string | null, url: URL): string | null => {
  const normalizedContentType = contentType?.split(";", 1)[0]?.trim().toLowerCase();
  // SVG can carry scripts that would run on our own address
  if (normalizedContentType === "image/svg+xml") {
    return null;
  }

  if (normalizedContentType?.startsWith("image/")) {
    return contentType ?? normalizedContentType;
  }

  if (
    !normalizedContentType
    || normalizedContentType === "application/octet-stream"
    || normalizedContentType === "binary/octet-stream"
  ) {
    return getFallbackImageContentType(url) ?? null;
  }

  return null;
};

const resolveHostnameAddresses = async (
  hostname: string,
  signal?: AbortSignal,
): Promise<ResolvedAddress[]> => {
  const normalized = normalizeHostname(hostname);
  const family = isIP(normalized);
  if (family === 4 || family === 6) {
    return [{ address: normalized, family }];
  }

  const results = await withAbortDeadline(
    lookup(normalized, {
      all: true,
      verbatim: true,
    }),
    signal,
  );

  return results
    .filter((result) => result.family === 4 || result.family === 6)
    .map((result) => ({
      address: normalizeHostname(result.address),
      family: result.family as 4 | 6,
    }));
};

const resolveSafeAddresses = async (
  url: URL,
  allowedPrivateOrigins: ImageOriginSet,
  signal?: AbortSignal,
): Promise<ResolvedAddress[]> => {
  const addresses = await resolveHostnameAddresses(url.hostname, signal);
  if (addresses.length === 0) {
    return [];
  }

  if (
    !isAllowedPrivateImageOrigin(url, allowedPrivateOrigins)
    && addresses.some((address) => isUnsafeIpAddress(address.address))
  ) {
    return [];
  }

  return addresses;
};

const getUpstreamImageHeaders = (
  url: URL,
  context: ImageRequestContext,
): Record<string, string> | undefined => {
  if (context.lidarrApiKey && context.lidarrOrigin === url.origin) {
    return { "X-Api-Key": context.lidarrApiKey };
  }

  if (context.jellyfinApiKey && context.jellyfinOrigin === url.origin) {
    return { Authorization: getJellyfinAuthHeader(context.jellyfinApiKey) };
  }

  return undefined;
};

const toUpstreamImageResponse = (response: Response): UpstreamImageResponse => ({
  body: response.body,
  headers: response.headers,
  status: response.status,
});

const fetchPublicImageResponse = async (
  url: URL,
  headers: Record<string, string> | undefined,
  signal?: AbortSignal,
): Promise<UpstreamImageResponse> => {
  const response = await fetch(url, {
    headers,
    redirect: "manual",
    signal,
  });

  return toUpstreamImageResponse(response);
};

const requestSafePinnedResponse = async (
  url: URL,
  resolvedAddresses: ResolvedAddress[],
  context: ImageRequestContext,
  signal?: AbortSignal,
): Promise<UpstreamImageResponse> => {
  let lastError: unknown;
  const headers = getUpstreamImageHeaders(url, context);

  if (!isAllowedPrivateImageOrigin(url, context.allowedPrivateOrigins)) {
    return fetchPublicImageResponse(url, headers, signal);
  }

  for (const resolvedAddress of resolvedAddresses) {
    try {
      return await requestPinnedUrl(url, resolvedAddress, { headers, signal });
    } catch (error) {
      if (signal?.aborted) {
        throw error;
      }

      lastError = error;
    }
  }

  throw lastError ?? Object.assign(new Error("Failed to load image"), { status: 502 });
};

const fetchSafeImageResponse = async (
  initialUrl: URL,
  context: ImageRequestContext,
  signal?: AbortSignal,
): Promise<UpstreamImageResponse> => {
  let currentUrl = initialUrl;

  for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
    if (isUnsafeHostname(currentUrl.hostname) && !isAllowedPrivateImageOrigin(currentUrl, context.allowedPrivateOrigins)) {
      throw Object.assign(new Error(INVALID_IMAGE_SOURCE_ERROR), { status: 400 });
    }

    const resolvedAddresses = await resolveSafeAddresses(currentUrl, context.allowedPrivateOrigins, signal);
    if (resolvedAddresses.length === 0) {
      throw Object.assign(new Error(INVALID_IMAGE_SOURCE_ERROR), { status: 400 });
    }

    const response = await requestSafePinnedResponse(currentUrl, resolvedAddresses, context, signal);
    const location = response.headers.get("location");
    if (response.status < 300 || response.status >= 400 || !location) {
      return response;
    }

    currentUrl = new URL(location, currentUrl);
  }

  throw Object.assign(new Error("Too many image redirects"), { status: 502 });
};

export async function GET(req: NextRequest) {
  try {
    const src = await verifySignedImageParams(req.nextUrl.searchParams);
    if (!src) {
      return NextResponse.json({ error: "Invalid image signature" }, { status: 400 });
    }

    const url = new URL(src);
    const imageRequestContext = await getImageRequestContext();
    const timeoutSignal = typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
      ? AbortSignal.timeout(5_000)
      : undefined;
    const response = await fetchSafeImageResponse(url, imageRequestContext, timeoutSignal);

    if (response.status < 200 || response.status >= 300) {
      return NextResponse.json({ error: "Failed to fetch image" }, { status: response.status });
    }

    const contentType = getSafeImageContentType(response.headers.get("content-type"), url);
    if (!contentType) {
      return NextResponse.json({ error: "Invalid upstream image response" }, { status: 415 });
    }

    const headers = new Headers();
    headers.set("Content-Type", contentType);
    headers.set("Cache-Control", CACHE_CONTROL);
    headers.set("Referrer-Policy", "no-referrer");
    headers.set("X-Content-Type-Options", "nosniff");

    return new NextResponse(response.body, {
      status: 200,
      headers
    });
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    const message = error instanceof Error && error.message === INVALID_IMAGE_SOURCE_ERROR
      ? INVALID_IMAGE_SOURCE_ERROR
      : "Failed to load image";
    return NextResponse.json({ error: message }, { status });
  }
}
