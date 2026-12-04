import { resolve } from 'node:path';
import dotenv from 'dotenv';
dotenv.config({ path: resolve(process.cwd(), '../../.env') });
import { stdout as output } from 'node:process';
import { PrismaClient, Role } from '@prisma/client';
import * as argon2 from 'argon2';

async function main() {
  const prisma = new PrismaClient();
  try {
    const name = process.env.ADMIN_NAME?.trim() ?? '';
    const email = process.env.ADMIN_EMAIL?.trim().toLowerCase() ?? '';
    const password = process.env.ADMIN_PASSWORD ?? '';
    if (!name || !/^\S+@\S+\.\S+$/.test(email) || password.length < 12) throw new Error('Enter a name, valid email, and a password of at least 12 characters.');
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(826374019);`;
      const count = await tx.user.count({ where: { role: Role.ADMIN } });
      if (count > 0) throw new Error('An Admin already exists. This one-time bootstrap is disabled.');
      await tx.user.create({ data: { name, email, passwordHash, role: Role.ADMIN } });
    });
    output.write(`First Admin created for ${email}.\n`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : 'Bootstrap failed'); process.exitCode = 1; });
