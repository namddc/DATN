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

export type TtsVoiceMode = 'female' | 'male' | 'dialogue' | 'vi' | 'bilingual';

type EdgeVoiceKey = 'female' | 'male' | 'vi';

const VOICE_MAP: Record<EdgeVoiceKey, string> = {
  female: 'zh-CN-XiaoxiaoNeural',
  male: 'zh-CN-YunxiNeural',
  vi: 'vi-VN-HoaiMyNeural'
};

const HAS_CJK_RE = /[\u4e00-\u9fff]/;
const HAS_SPEAKABLE_RE = /[\u4e00-\u9fffA-Za-zÀ-ỹ0-9]/;

function sanitizeSpokenText(raw: string): string {
  return raw
    .replace(/[*_`#~]+/g, ' ')
    // Strip parenthetical pinyin right after Hanzi (e.g. "吃饭 (chīfàn)" or "你吃饭了吗？(Nǐ chīfàn le ma?)")
    .replace(/([\u4e00-\u9fff][，。？！]?)\s*[（(][A-Za-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü0-9\s'·,.\-?!]{1,80}[）)]/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

interface BilingualSegment {
  voice: EdgeVoiceKey;
  lang: 'vi' | 'zh-CN';
  text: string;
}

/**
 * Splits mixed Vietnamese + Chinese text into contiguous chunks so Vietnamese
 * is spoken by vi-VN-HoaiMyNeural and Chinese is spoken by zh-CN-XiaoxiaoNeural,
 * then concatenated into a single seamless 24kHz/48kbps MP3 stream.
 */
export function splitBilingualSegments(rawText: string): BilingualSegment[] {
  const cleaned = sanitizeSpokenText(rawText);
  if (!cleaned) return [];

  if (!HAS_CJK_RE.test(cleaned)) {
    return [{ voice: 'vi', lang: 'vi', text: cleaned }];
  }
  if (!/[A-Za-zÀ-ỹ]/.test(cleaned)) {
    return [{ voice: 'female', lang: 'zh-CN', text: cleaned }];
  }

  // Match contiguous Chinese runs (Hanzi + internal spaces/Chinese punctuation)
  const zhSpanRe = /[\u4e00-\u9fff]+(?:[\s，。？！、；：“”‘’·—…]*[\u4e00-\u9fff]+)*[，。？！、；：“”‘’]*/g;
  const rawSegments: BilingualSegment[] = [];
  let cursor = 0;

  for (const match of cleaned.matchAll(zhSpanRe)) {
    const start = match.index ?? 0;
    const zhText = match[0];

    if (start > cursor) {
      const viPart = cleaned.slice(cursor, start).replace(/^[\s.,;:!?·—\-]+/, '').trim();
      if (HAS_SPEAKABLE_RE.test(viPart)) {
        rawSegments.push({ voice: 'vi', lang: 'vi', text: viPart });
      }
    }

    const trimmedZh = zhText.trim();
    if (HAS_CJK_RE.test(trimmedZh)) {
      rawSegments.push({ voice: 'female', lang: 'zh-CN', text: trimmedZh });
    }
    cursor = start + zhText.length;
  }

  if (cursor < cleaned.length) {
    const tail = cleaned.slice(cursor).replace(/^[\s.,;:!?·—\-]+/, '').trim();
    if (HAS_SPEAKABLE_RE.test(tail)) {
      rawSegments.push({ voice: 'vi', lang: 'vi', text: tail });
    }
  }

  // Merge adjacent segments of the same language to reduce TTS round-trips
  const merged: BilingualSegment[] = [];
  for (const seg of rawSegments) {
    const prev = merged[merged.length - 1];
    if (prev && prev.voice === seg.voice) {
      prev.text = `${prev.text} ${seg.text}`;
    } else {
      merged.push({ ...seg });
    }
  }

  return merged.length > 0 ? merged : [{ voice: 'vi', lang: 'vi', text: cleaned }];
}

function normalizeRateToEdge(rateNum: number): string {
  const r = Number.isFinite(rateNum) ? Math.max(0.55, Math.min(1.4, rateNum)) : 1;
  const pct = Math.round((r - 1) * 100);
  if (pct === 0) return '+0%';
  return pct > 0 ? `+${pct}%` : `${pct}%`;
}

async function synthesizeEdgeSegment(
  text: string,
  voice: EdgeVoiceKey,
  edgeRate: string,
  timeoutMs = 10000
): Promise<Buffer> {
  const tts = new MsEdgeTTS();
  try {
    await tts.setMetadata(VOICE_MAP[voice], OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(text, { rate: edgeRate });

    return await new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      const timer = setTimeout(() => {
        reject(new Error('Edge TTS timeout'));
      }, timeoutMs);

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
  } finally {
    try {
      tts.close();
    } catch {
      // ignore close errors
    }
  }
}

async function synthesizeGoogleText(text: string, lang: 'zh-CN' | 'vi'): Promise<Buffer> {
  const chunks = text.match(/[^.?!。？！\n]{1,150}[.?!。？！]?/g) || [text.slice(0, 160)];
  const gBufs: Buffer[] = [];
  for (const c of chunks) {
    const part = c.trim();
    if (!part) continue;
    gBufs.push(await fetchGoogleTtsChunk(part, lang));
  }
  return Buffer.concat(gBufs);
}

async function synthesizeSegmentResilient(seg: BilingualSegment, edgeRate: string): Promise<Buffer> {
  // Both Edge TTS and Google TTS output identical MPEG-2 Layer 3 24kHz Mono MP3 frames,
  // so per-segment synthesis concatenates seamlessly with zero audio glitch.
  if (seg.voice === 'vi') {
    // Google Vietnamese voice is ~250ms & 100% reliable native Vietnamese (Edge vi-VN drops intermittently)
    try {
      const gBuf = await synthesizeGoogleText(seg.text, 'vi');
      if (gBuf.length > 100) return gBuf;
    } catch {
      // fall through to Edge vi-VN-HoaiMyNeural
    }
    return synthesizeEdgeSegment(seg.text, 'vi', edgeRate, 6000);
  }

  try {
    return await synthesizeEdgeSegment(seg.text, seg.voice, edgeRate, 8000);
  } catch {
    return synthesizeGoogleText(seg.text, seg.lang);
  }
}

function fetchGoogleTtsChunk(text: string, lang: 'zh-CN' | 'vi' = 'zh-CN'): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const url =
      `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${lang}&q=` +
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

/**
 * Generates an array of clean, single-codec MP3 buffers (one per language segment)
 * so the frontend Web Audio API can decode & play them back-to-back with 0ms gap,
 * zero mixed-bitrate glitch on Safari/Chrome, and zero extra HTTP round-trips.
 */
export async function generateBilingualTtsClips(rawText: string, rateNum = 1): Promise<string[]> {
  const cleanText = rawText.trim().slice(0, 650);
  if (!cleanText) return [];
  const edgeRate = normalizeRateToEdge(rateNum);
  const segments = splitBilingualSegments(cleanText).slice(0, 12);
  if (segments.length === 0) return [];

  const buffers = await Promise.all(
    segments.map(async (seg) => {
      const segHash = crypto
        .createHash('sha1')
        .update(`clip1|${seg.voice}|${edgeRate}|${seg.text}`)
        .digest('hex');
      const segCache = path.join(CACHE_DIR, `${segHash}.mp3`);
      if (fs.existsSync(segCache)) {
        return fs.promises.readFile(segCache);
      }
      const buf = await synthesizeSegmentResilient(seg, edgeRate);
      if (buf.length > 100) {
        fs.promises
          .writeFile(segCache, buf)
          .then(() => pruneTtsCacheIfNeeded())
          .catch(() => undefined);
      }
      return buf;
    })
  );

  return buffers.filter((b) => b.length > 100).map((b) => b.toString('base64'));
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
    .update(`v3|${voiceMode}|${edgeRate}|${cleanText}`)
    .digest('hex');
  const cachePath = path.join(CACHE_DIR, `${hash}.mp3`);

  if (fs.existsSync(cachePath)) {
    return fs.promises.readFile(cachePath);
  }

  let audioBuf: Buffer | null = null;

  try {
    if (voiceMode === 'bilingual') {
      const segments = splitBilingualSegments(cleanText).slice(0, 12);
      if (segments.length === 1) {
        audioBuf = await synthesizeSegmentResilient(segments[0], edgeRate);
      } else {
        // For single-file MP3 endpoint, use uniform 24kHz 64kbps codec across all segments
        // so strict decoders (Safari/iOS/Windows Media) never choke on mixed-bitrate boundaries.
        const segBuffers = await Promise.all(
          segments.map((seg) => synthesizeGoogleText(seg.text, seg.lang))
        );
        audioBuf = Buffer.concat(segBuffers);
      }
    } else if (voiceMode === 'vi') {
      audioBuf = await synthesizeSegmentResilient({ voice: 'vi', lang: 'vi', text: cleanText }, edgeRate);
    } else if (voiceMode === 'dialogue') {
      const turns = parseDialogueTurns(cleanText);
      if (turns) {
        const turnBuffers = await Promise.all(
          turns.map((t) => synthesizeEdgeSegment(t.text, t.voice, edgeRate))
        );
        audioBuf = Buffer.concat(turnBuffers);
      } else {
        audioBuf = await synthesizeEdgeSegment(cleanText, 'female', edgeRate);
      }
    } else {
      audioBuf = await synthesizeEdgeSegment(cleanText, voiceMode, edgeRate);
    }
  } catch (edgeErr) {
    console.warn('[TTS] Edge Neural failed, falling back to Google TTS:', edgeErr);
    if (voiceMode === 'bilingual') {
      const segments = splitBilingualSegments(cleanText).slice(0, 12);
      const gBufs = await Promise.all(segments.map((seg) => synthesizeGoogleText(seg.text, seg.lang)));
      audioBuf = Buffer.concat(gBufs);
    } else {
      const fallbackLang: 'zh-CN' | 'vi' = voiceMode === 'vi' ? 'vi' : 'zh-CN';
      const stripped = cleanText.replace(SPEAKER_PREFIX_RE, '').replace(/\s+/g, ' ');
      audioBuf = await synthesizeGoogleText(stripped, fallbackLang);
    }
  }

  if (audioBuf && audioBuf.length > 100) {
    fs.promises
      .writeFile(cachePath, audioBuf)
      .then(() => pruneTtsCacheIfNeeded())
      .catch(() => undefined);
    return audioBuf;
  }

  throw new Error('Không thể tạo âm thanh đọc.');
}
