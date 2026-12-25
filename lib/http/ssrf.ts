import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

// SSRF guards shared by the image proxy and the push-subscription endpoint: block requests to
// loopback, link-local and private ranges so an attacker-supplied hostname can't reach internal
// services. Extracted from app/api/image/route.ts; covered by tests/image-route.test.ts.

const normalizeHostname = (hostname: string): string =>
  hostname
    .trim()
    .toLowerCase()
    .replace(/^\[(.*)\]$/, "$1")
    .replace(/\.+$/, "");

const isPrivateIpv4Address = (address: string): boolean => {
  const parts = address.split(".");
  if (parts.length !== 4 || parts.some((part) => !/^\d+$/.test(part))) {
    return false;
  }

  const [first, second] = parts.map((part) => Number.parseInt(part, 10));
  if (first === 0 || first === 10 || first === 127) {
    return true;
  }

  if (first === 169 && second === 254) {
    return true;
  }

  if (first === 172 && second >= 16 && second <= 31) {
    return true;
  }

  if (first === 192 && second === 168) {
    return true;
  }

  return first === 100 && second >= 64 && second <= 127;
};

const parseIpv6HexGroup = (value: string): number | null => {
  if (!/^[\da-f]{1,4}$/i.test(value)) {
    return null;
  }

  return Number.parseInt(value, 16);
};

const expandIpv6Address = (address: string): number[] | null => {
  const normalized = normalizeHostname(address);
  if (normalized.includes(".")) {
    return null;
  }

  const parts = normalized.split("::");
  if (parts.length > 2) {
    return null;
  }

  const left = parts[0]?.split(":").filter(Boolean) ?? [];
  const right = parts[1]?.split(":").filter(Boolean) ?? [];
  const missingGroups = 8 - (left.length + right.length);

  if ((parts.length === 1 && left.length !== 8) || missingGroups < 0) {
    return null;
  }

  const groups = [
    ...left,
    ...Array(parts.length === 2 ? missingGroups : 0).fill("0"),
    ...right,
  ];

  if (groups.length !== 8) {
    return null;
  }

  const parsedGroups = groups.map((group) => parseIpv6HexGroup(group));
  return parsedGroups.every((group) => group !== null) ? parsedGroups : null;
};

const isExpandedIpv6Loopback = (groups: number[]): boolean =>
  groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1;

const isExpandedIpv6Unspecified = (groups: number[]): boolean =>
  groups.every((group) => group === 0);

const extractMappedIpv4Address = (address: string): string | null => {
  const normalized = normalizeHostname(address);
  const dottedQuadMatch = normalized.match(/(?:^|:)ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (dottedQuadMatch) {
    return dottedQuadMatch[1];
  }

  const groups = expandIpv6Address(normalized);
  if (!groups) {
    return null;
  }

  const isMappedIpv4 = groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff;
  if (!isMappedIpv4) {
    return null;
  }

  return [
    groups[6] >> 8,
    groups[6] & 0xff,
    groups[7] >> 8,
    groups[7] & 0xff,
  ].join(".");
};

const isPrivateIpv6Address = (address: string): boolean => {
  const normalized = normalizeHostname(address);
  const expandedGroups = expandIpv6Address(normalized);
  if (expandedGroups && (isExpandedIpv6Unspecified(expandedGroups) || isExpandedIpv6Loopback(expandedGroups))) {
    return true;
  }

  if (
    normalized.startsWith("fe8")
    || normalized.startsWith("fe9")
    || normalized.startsWith("fea")
    || normalized.startsWith("feb")
    || normalized.startsWith("fc")
    || normalized.startsWith("fd")
  ) {
    return true;
  }

  const mappedIpv4Address = extractMappedIpv4Address(normalized);
  return mappedIpv4Address ? isPrivateIpv4Address(mappedIpv4Address) : false;
};

const isUnsafeIpAddress = (address: string): boolean => {
  const normalized = normalizeHostname(address);
  const family = isIP(normalized);

  if (family === 4) {
    return isPrivateIpv4Address(normalized);
  }

  if (family === 6) {
    return isPrivateIpv6Address(normalized);
  }

  return false;
};

const isUnsafeHostname = (hostname: string): boolean => {
  const normalized = normalizeHostname(hostname);
  if (!normalized) {
    return true;
  }

  if (
    normalized === "localhost"
    || normalized.endsWith(".localhost")
  ) {
    return true;
  }

  return isUnsafeIpAddress(normalized);
};

export { isUnsafeHostname, isUnsafeIpAddress, normalizeHostname };

// Resolve a hostname and return the first address that lands in an unsafe range, or null when every
// resolved address is public. A literal IP is checked directly without DNS.
export const resolveToUnsafeAddress = async (hostname: string): Promise<string | null> => {
  const normalized = normalizeHostname(hostname);
  if (isIP(normalized)) {
    return isUnsafeIpAddress(normalized) ? normalized : null;
  }

  const results = await lookup(normalized, { all: true, verbatim: true });
  const unsafe = results.find((result) => isUnsafeIpAddress(normalizeHostname(result.address)));
  return unsafe ? normalizeHostname(unsafe.address) : null;
};
