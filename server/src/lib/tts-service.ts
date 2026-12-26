import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

const CACHE_DIR =
  process.env.VERCEL === '1'
    ? path.join(os.tmpdir(), 'hanyuai-tts-cache')
    : path.resolve(__dirname, '../../cache/tts');
const MAX_TTS_CACHE_FILES = process.env.VERCEL === '1' ? 300 : 2500;
let ttsWritesSincePrune = 0;

try {
  if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
  }
} catch {
  // Ignore if filesystem is read-only
}

async function pruneTtsCacheIfNeeded(): Promise<void> {
  ttsWritesSincePrune += 1;
  if (ttsWritesSincePrune < 40) return;
  ttsWritesSincePrune = 0;
  try {
    const names = await fs.promises.readdir(CACHE_DIR);
    if (names.length <= MAX_TTS_CACHE_FILES) return;
    const stats = await Promise.all(
      names.map(async (name) => {
        const full = path.join(CACHE_DIR, name);
        try {
          const st = await fs.promises.stat(full);
          return { full, mtimeMs: st.mtimeMs };
        } catch {
          return null;
        }
      })
    );
    const valid = stats.filter((s): s is { full: string; mtimeMs: number } => Boolean(s));
    valid.sort((a, b) => a.mtimeMs - b.mtimeMs);
    const toRemove = valid.slice(0, Math.max(0, valid.length - Math.floor(MAX_TTS_CACHE_FILES * 0.8)));
    await Promise.all(toRemove.map((f) => fs.promises.unlink(f.full).catch(() => undefined)));
  } catch {
    // non-fatal cleanup
  }
}

export type TtsVoiceMode = 'female' | 'male' | 'dialogue';

const VOICE_MAP: Record<'female' | 'male', string> = {
  female: 'zh-CN-XiaoxiaoNeural',
  male: 'zh-CN-YunxiNeural'
};

function normalizeRateToEdge(rateNum: number): string {
  const r = Number.isFinite(rateNum) ? Math.max(0.55, Math.min(1.4, rateNum)) : 1;
  const pct = Math.round((r - 1) * 100);
  if (pct === 0) return '+0%';
  return pct > 0 ? `+${pct}%` : `${pct}%`;
}

async function synthesizeEdgeSegment(text: string, voice: 'female' | 'male', edgeRate: string): Promise<Buffer> {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(VOICE_MAP[voice], OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  const { audioStream } = tts.toStream(text, { rate: edgeRate });

  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => {
      reject(new Error('Edge TTS timeout'));
    }, 12000);

    audioStream.on('data', (chunk: Buffer) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    audioStream.on('end', () => {
      clearTimeout(timer);
      const out = Buffer.concat(chunks);
      if (out.length < 100) {
        reject(new Error('Empty Edge TTS audio'));
        return;
      }
      resolve(out);
    });
    audioStream.on('error', (err: Error) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function fetchGoogleTtsChunk(text: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const url =
      'https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=zh-CN&q=' +
      encodeURIComponent(text);
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        },
        timeout: 8000
      },
      (res) => {
        if (res.statusCode !== 200) {
          reject(new Error(`Google TTS status ${res.statusCode}`));
          return;
        }
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => resolve(Buffer.concat(chunks)));
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Google TTS timeout'));
    });
  });
}

interface DialogueTurn {
  voice: 'female' | 'male';
  text: string;
}

const SPEAKER_PREFIX_RE = /^(男|女|甲|乙|问|答|A|B|医生|病人|服务员|顾客|老师|学生|妈妈|爸爸|哥哥|姐姐|小王|小李)\s*[:：]\s*/i;

function parseDialogueTurns(rawText: string): DialogueTurn[] | null {
  const lines = rawText
    .split(/\r?\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  // Also support single-line dialogues like "男：你好！ 女：你好！"
  let rawTurns: string[] = lines;
  if (lines.length === 1 && /(?:男|女|A|B|甲|乙)\s*[:：]/.test(lines[0])) {
    rawTurns = lines[0]
      .split(/(?=(?:男|女|A|B|甲|乙|问|答)\s*[:：])/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  const hasExplicitSpeakers = rawTurns.length >= 2 && rawTurns.some((t) => SPEAKER_PREFIX_RE.test(t));
  if (!hasExplicitSpeakers) return null;

  const speakerVoiceMap = new Map<string, 'female' | 'male'>();
  let nextToggle: 'female' | 'male' = 'female';

  const turns: DialogueTurn[] = [];
  for (const raw of rawTurns) {
    const match = raw.match(SPEAKER_PREFIX_RE);
    let voice: 'female' | 'male' = nextToggle;
    let spoken = raw;

    if (match) {
      const label = match[1].toUpperCase();
      spoken = raw.slice(match[0].length).trim();
      if (label === '男' || label === '爸爸' || label === '哥哥' || label === 'A' || label === '甲') {
        voice = 'male';
      } else if (label === '女' || label === '妈妈' || label === '姐姐' || label === 'B' || label === '乙') {
        voice = 'female';
      } else if (speakerVoiceMap.has(label)) {
        voice = speakerVoiceMap.get(label)!;
      } else {
        voice = nextToggle;
        speakerVoiceMap.set(label, voice);
        nextToggle = nextToggle === 'female' ? 'male' : 'female';
      }
    } else {
      nextToggle = nextToggle === 'female' ? 'male' : 'female';
    }

    if (spoken) {
      turns.push({ voice, text: spoken });
    }
  }

  return turns.length >= 2 ? turns : null;
}

export async function generateChineseTtsMp3(
  rawText: string,
  voiceMode: TtsVoiceMode = 'female',
  rateNum = 1
): Promise<Buffer> {
  const cleanText = rawText.trim().slice(0, 650);
  if (!cleanText) {
    throw new Error('Nội dung đọc trống.');
  }

  const edgeRate = normalizeRateToEdge(rateNum);
  const hash = crypto
    .createHash('sha1')
    .update(`v1|${voiceMode}|${edgeRate}|${cleanText}`)
    .digest('hex');
  const cachePath = path.join(CACHE_DIR, `${hash}.mp3`);

  if (fs.existsSync(cachePath)) {
    return fs.promises.readFile(cachePath);
  }

  let audioBuf: Buffer | null = null;

  try {
    if (voiceMode === 'dialogue') {
      const turns = parseDialogueTurns(cleanText);
      if (turns) {
        const turnBuffers: Buffer[] = [];
        for (const t of turns) {
          const seg = await synthesizeEdgeSegment(t.text, t.voice, edgeRate);
          turnBuffers.push(seg);
        }
        audioBuf = Buffer.concat(turnBuffers);
      } else {
        audioBuf = await synthesizeEdgeSegment(cleanText, 'female', edgeRate);
      }
    } else {
      audioBuf = await synthesizeEdgeSegment(cleanText, voiceMode, edgeRate);
    }
  } catch (edgeErr) {
    console.warn('[TTS] Edge Neural failed, falling back to Google TTS:', edgeErr);
    // Split into <=160 char chunks for Google TTS
    const stripped = cleanText.replace(SPEAKER_PREFIX_RE, '').replace(/\s+/g, ' ');
    const chunks = stripped.match(/[^。？！\n]{1,150}[。？！]?/g) || [stripped.slice(0, 160)];
    const gBufs: Buffer[] = [];
    for (const c of chunks) {
      const part = c.trim();
      if (!part) continue;
      gBufs.push(await fetchGoogleTtsChunk(part));
    }
    audioBuf = Buffer.concat(gBufs);
  }

  if (audioBuf && audioBuf.length > 100) {
    fs.promises
      .writeFile(cachePath, audioBuf)
      .then(() => pruneTtsCacheIfNeeded())
      .catch(() => undefined);
    return audioBuf;
  }

  throw new Error('Không thể tạo âm thanh đọc tiếng Trung.');
}
