/**
 * Creates (or repairs) the default FINORA admin account — idempotent.
 *
 *   bun run db:seed-admin              → create if missing, ensure ADMIN role
 *   bun run db:seed-admin -- --reset   → also reset the password to the default
 *
 * Default credentials (override with ADMIN_EMAIL / ADMIN_PASSWORD env vars):
 *   email:    admin@yoca.app
 *   password: Admin@123
 *
 * The password hash uses the exact same scrypt scheme as src/lib/auth.ts
 * (salt:hash, scryptSync 64 bytes), so the account logs in through the normal
 * /api/auth/login flow. Default categories + user settings are seeded the same
 * way registration does, so the account is immediately usable.
 */
import { PrismaClient } from "@prisma/client";
import { randomBytes, scryptSync } from "node:crypto";
import { DEFAULT_CATEGORIES } from "../src/lib/constants";

const prisma = new PrismaClient();

const ADMIN_EMAIL = (process.env.ADMIN_EMAIL ?? "admin@yoca.app").toLowerCase().trim();
const ADMIN_NAME = process.env.ADMIN_NAME ?? "FINORA Admin";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "Admin@123";
const RESET_PASSWORD = process.argv.includes("--reset");

// Mirrors hashPassword() from src/lib/auth.ts — kept duplicated so this
// standalone script does not pull next/headers into the import graph.
function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

async function main() {
  const existing = await prisma.user.findUnique({ where: { email: ADMIN_EMAIL } });

  const user = existing
    ? await prisma.user.update({
        where: { id: existing.id },
        data: { role: "ADMIN", ...(RESET_PASSWORD ? { passwordHash: hashPassword(ADMIN_PASSWORD) } : {}) },
      })
    : await prisma.user.create({
        data: { name: ADMIN_NAME, email: ADMIN_EMAIL, passwordHash: hashPassword(ADMIN_PASSWORD), role: "ADMIN" },
      });

  // Seed default categories exactly once (same as registration).
  const catCount = await prisma.category.count({ where: { userId: user.id } });
  if (catCount === 0) {
    await prisma.category.createMany({
      data: DEFAULT_CATEGORIES.map((c) => ({
        userId: user.id,
        name: c.name,
        type: c.type,
        color: c.color,
        isCustom: false,
      })),
    });
  }

  // Ensure default settings exist.
  await prisma.userSettings.upsert({
    where: { userId: user.id },
    update: {},
    create: { userId: user.id },
  });

  console.log(
    existing
      ? `Admin account already exists (role ensured${RESET_PASSWORD ? ", password reset" : ""}).`
      : "Default admin account created."
  );
  console.log(`  Email:    ${ADMIN_EMAIL}`);
  console.log(`  Password: ${existing && !RESET_PASSWORD ? "(unchanged — use -- --reset to restore the default)" : ADMIN_PASSWORD}`);
  console.log(`  Role:     ADMIN`);
  console.log(`  Categories seeded: ${catCount === 0 ? DEFAULT_CATEGORIES.length : catCount} (total)`);
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
