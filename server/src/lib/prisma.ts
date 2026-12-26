import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  __hanyuaiPrisma?: PrismaClient;
};

export const prisma = globalForPrisma.__hanyuaiPrisma ?? new PrismaClient();

if (!globalForPrisma.__hanyuaiPrisma) {
  globalForPrisma.__hanyuaiPrisma = prisma;
}
