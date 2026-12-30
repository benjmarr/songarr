import { createHash, randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { Role, User } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { isProduction } from "@/lib/env";
import { isHttpsRequest } from "@/lib/http/protocol";

export const SESSION_COOKIE = "songarr_session";
const SESSION_TTL_DAYS = 14;

// Per request, not from the App URL: an http App URL left cookies unprotected through an https
// tunnel, and an https one broke sign-in on the plain http LAN address
const shouldUseSecureCookies = async (req: Pick<NextRequest, "headers" | "url">): Promise<boolean> =>
  isProduction && (await isHttpsRequest(req.headers, req.url));

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export const createSession = async (userId: string) => {
  const token = randomBytes(48).toString("hex");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);

  await prisma.session.deleteMany({ where: { expiresAt: { lte: new Date() } } });
  await prisma.session.create({
    data: {
      userId,
      tokenHash,
      expiresAt
    }
  });

  return { token, expiresAt };
};

export const attachSessionCookie = async (
  req: Pick<NextRequest, "headers" | "url">,
  response: NextResponse,
  token: string,
  expiresAt: Date
): Promise<NextResponse> => {
  const secure = await shouldUseSecureCookies(req);
  response.cookies.set({
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    expires: expiresAt
  });

  return response;
};

export const clearSessionCookie = async (
  req: Pick<NextRequest, "headers" | "url">,
  response: NextResponse
): Promise<NextResponse> => {
  const secure = await shouldUseSecureCookies(req);
  response.cookies.set({
    name: SESSION_COOKIE,
    value: "",
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    expires: new Date(0)
  });

  return response;
};

export const deleteSessionToken = async (token: string | undefined) => {
  if (!token) return;

  await prisma.session.deleteMany({
    where: {
      tokenHash: hashToken(token)
    }
  });
};

export const getAuthenticatedUser = async (req: NextRequest): Promise<User | null> => {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const now = new Date();
  const session = await prisma.session.findFirst({
    where: {
      tokenHash: hashToken(token),
      expiresAt: { gt: now }
    },
    include: {
      user: true
    }
  });

  return session?.user && !session.user.blockedAt ? session.user : null;
};

export const requireUser = async (req: NextRequest): Promise<User> => {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    throw Object.assign(new Error("Unauthorized"), { status: 401 });
  }

  return user;
};

export const requireAdmin = async (req: NextRequest): Promise<User> => {
  const user = await requireUser(req);
  if (user.role !== Role.ADMIN) {
    throw Object.assign(new Error("Forbidden"), { status: 403 });
  }

  return user;
};
