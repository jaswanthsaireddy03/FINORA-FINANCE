import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { User } from "@prisma/client";
import { db } from "@/lib/db";

export const SESSION_COOKIE = "yoca_session";
const SESSION_DAYS = 30;

function getSecret(): string {
  return process.env.AUTH_SECRET || "yoca-dev-secret-f3a9c2e7b1d4";
}

// ---------- Password hashing (scrypt, no external deps) ----------

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    const [salt, hash] = stored.split(":");
    if (!salt || !hash) return false;
    const candidate = scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, "hex");
    return candidate.length === expected.length && timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

// ---------- Session token (HMAC-signed) ----------

function sign(payload: string): string {
  return createHmac("sha256", getSecret()).update(payload).digest("hex");
}

export function createSessionToken(userId: string): { token: string; maxAge: number } {
  const expires = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000;
  const payload = `${userId}.${expires}`;
  return { token: `${payload}.${sign(payload)}`, maxAge: SESSION_DAYS * 24 * 60 * 60 };
}

export function verifySessionToken(token: string): string | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [userId, expires, sig] = parts;
    const payload = `${userId}.${expires}`;
    const expected = sign(payload);
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    if (Number(expires) < Date.now()) return null;
    return userId;
  } catch {
    return null;
  }
}

export async function setSessionCookie(userId: string) {
  const { token, maxAge } = createSessionToken(userId);
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    // SameSite=Lax cookies are rejected by browsers inside cross-site iframes
    // (e.g. the sandbox preview panel), which silently broke login: the API
    // succeeded but the session cookie was never stored, so /api/auth/me kept
    // returning null. SameSite=None + Secure + Partitioned (CHIPS) keeps the
    // session working in embedded previews, top-level tabs, and even when
    // third-party cookies are blocked. localhost counts as a trustworthy
    // origin, so Secure cookies are accepted in local development too.
    sameSite: "none",
    secure: true,
    partitioned: true,
    path: "/",
    maxAge,
  });
}

export async function clearSessionCookie() {
  const store = await cookies();
  // Attributes must mirror setSessionCookie so partitioned cookies are matched
  // and actually removed on sign-out.
  store.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "none",
    secure: true,
    partitioned: true,
    path: "/",
    maxAge: 0,
  });
}

export function unauthorizedResponse() {
  return NextResponse.json(
    { error: "Unauthorized. Please sign in to access your financial data." },
    { status: 401 }
  );
}

/**
 * Cryptographically verifies the signed session cookie locally without a DB query.
 * Data routes should still check `userExists(userId)` in parallel with their queries.
 */
export async function getVerifiedCookieUserId(): Promise<string | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}

/** Lightweight DB existence check (primary-key index lookup only, no avatar/password transfer). */
export async function userExists(userId: string): Promise<boolean> {
  const u = await db.user.findUnique({ where: { id: userId }, select: { id: true } });
  return Boolean(u);
}

/** Lightweight auth helper selecting only `id` (avoids transferring passwordHash/avatarUrl). */
export async function requireUserId(): Promise<{ userId: string } | { response: NextResponse }> {
  const userId = await getVerifiedCookieUserId();
  if (!userId || !(await userExists(userId))) {
    return { response: unauthorizedResponse() };
  }
  return { userId };
}

/** Returns the authenticated user or null. All private data is scoped to this user. */
export async function getSessionUser(): Promise<User | null> {
  const userId = await getVerifiedCookieUserId();
  if (!userId) return null;
  return db.user.findUnique({ where: { id: userId } });
}

/** API helper: returns 401 response or the user. */
export async function requireUser(): Promise<{ user: User } | { response: NextResponse }> {
  const user = await getSessionUser();
  if (!user) {
    return { response: unauthorizedResponse() };
  }
  return { user };
}

export function isAuthResponse(x: { user: User } | { response: NextResponse }): x is { response: NextResponse } {
  return "response" in x;
}

export const publicUser = (u: User) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  avatarUrl: u.avatarUrl,
  createdAt: u.createdAt,
});
