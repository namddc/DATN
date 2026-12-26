#!/bin/sh
set -e

echo "[HanyuAI] Pushing Prisma schema to PostgreSQL..."
npx prisma db push --skip-generate

echo "[HanyuAI] Seeding initial dataset..."
npx tsx prisma/seed.ts

echo "[HanyuAI] Starting Express server..."
exec node dist/index.js
