import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "crypto";
import { promisify } from "util";

const scrypt = promisify(scryptCb);

const KEYLEN = 64;

export const hashPassword = async (password: string): Promise<string> => {
  const salt = randomBytes(16).toString("hex");
  const derived = (await scrypt(password, salt, KEYLEN)) as Buffer;
  return `${salt}:${derived.toString("hex")}`;
};

// Used when no user/passwordHash exists, so a login attempt still pays the cost of a real scrypt
// verify. Without this, an unknown username returns ~instantly while a known one takes as long as
// scrypt does, letting an attacker enumerate valid usernames purely from response time.
let dummyPasswordHashPromise: Promise<string> | null = null;

export const getDummyPasswordHash = async (): Promise<string> => {
  if (!dummyPasswordHashPromise) {
    dummyPasswordHashPromise = hashPassword(randomBytes(32).toString("hex"));
  }

  return dummyPasswordHashPromise;
};

export const verifyPassword = async (password: string, stored: string): Promise<boolean> => {
  const [salt, hashHex] = stored.split(":");
  if (!salt || !hashHex) {
    return false;
  }

  const derived = (await scrypt(password, salt, KEYLEN)) as Buffer;
  const storedHash = Buffer.from(hashHex, "hex");

  if (storedHash.length !== derived.length) {
    return false;
  }

  return timingSafeEqual(storedHash, derived);
};
