import dotenv from 'dotenv';
dotenv.config();

const nodeEnv = process.env.NODE_ENV || 'development';
const rawJwtSecret = (process.env.JWT_SECRET || '').trim();
const WEAK_SECRET_RE = /^(|hanyuai-dev-secret-key-change-me|change-me|secret|123456|dev-secret.*)$/i;

if (nodeEnv === 'production' && (rawJwtSecret.length < 32 || WEAK_SECRET_RE.test(rawJwtSecret))) {
  throw new Error(
    '[Security] JWT_SECRET quá yếu hoặc chưa được cấu hình (cần tối thiểu 32 ký tự ngẫu nhiên khi chạy production).'
  );
}

export const env = {
  nodeEnv,
  port: Number(process.env.PORT || 4000),
  databaseUrl: process.env.DATABASE_URL || 'postgresql://hanyuai:hanyuai_secret@localhost:5432/hanyuai?schema=public',
  jwtSecret: rawJwtSecret || 'hanyuai-dev-secret-key-change-me',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  aiBaseUrl: process.env.AI_BASE_URL || 'https://ai.expsolution.io/v1',
  aiApiKey: process.env.AI_API_KEY || '',
  aiModel: process.env.AI_MODEL || 'qwen3.8-flash',
  aiVisionModel: process.env.AI_VISION_MODEL || 'qwen3.8-flash'
};
