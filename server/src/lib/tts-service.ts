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

export type TtsGender = 'female' | 'male';
export type TtsVoiceMode =
  | 'female'
  | 'male'
  | 'dialogue'
  | 'vi'
  | 'vi_male'
  | 'bilingual'
  | 'bilingual_male';

/**
 * Single unified Microsoft Edge Neural voice standard across the entire HanyuAI platform:
 * - Female (default): zh-CN-XiaoxiaoNeural (Chinese) + vi-VN-HoaiMyNeural (Vietnamese, Neural fallback: en-US-AvaMultilingualNeural)
 * - Male:             zh-CN-YunxiNeural    (Chinese) + vi-VN-NamMinhNeural (Vietnamese, Neural fallback: en-US-BrianMultilingualNeural)
 * All voices share the identical 24kHz 48kbps Mono MP3 Neural codec.
 */
export const UNIFIED_VOICES = {
  zh: {
    female: 'zh-CN-XiaoxiaoNeural',
    male: 'zh-CN-YunxiNeural'
  },
  vi: {
    female: 'vi-VN-HoaiMyNeural',
    male: 'vi-VN-NamMinhNeural'
  },
  viNeuralFallback: {
    female: 'en-US-AvaMultilingualNeural',
    male: 'en-US-BrianMultilingualNeural'
  }
} as const;

const HAS_CJK_RE = /[\u4e00-\u9fff]/;
const HAS_SPEAKABLE_RE = /[\u4e00-\u9fffA-Za-zÀ-ỹ0-9]/;

function escapeXmlForSsml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeSpokenText(raw: string): string {
  return raw
    .replace(/[*_`#~]+/g, ' ')
    // Strip parenthetical pinyin right after Hanzi (e.g. "吃饭 (chīfàn)") so Neural TTS pronounces Hanzi cleanly
    .replace(/([\u4e00-\u9fff][，。？！]?)\s*[（(][A-Za-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü0-9\s'·,.\-?!]{1,80}[）)]/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface BilingualSegment {
  lang: 'vi' | 'zh-CN';
  gender: TtsGender;
  text: string;
}

/**
 * Splits mixed Vietnamese + Chinese text into contiguous chunks so Vietnamese
 * uses the unified Microsoft Edge Neural Vietnamese voice and Chinese uses the
 * exact same Microsoft Edge Neural Chinese voice as all lessons (Xiaoxiao / Yunxi).
 */
export function splitBilingualSegments(rawText: string, gender: TtsGender = 'female'): BilingualSegment[] {
  const cleaned = sanitizeSpokenText(rawText);
  if (!cleaned) return [];

  if (!HAS_CJK_RE.test(cleaned)) {
    return [{ lang: 'vi', gender, text: cleaned }];
  }
  if (!/[A-Za-zÀ-ỹ]/.test(cleaned)) {
    return [{ lang: 'zh-CN', gender, text: cleaned }];
  }

  const zhSpanRe = /[\u4e00-\u9fff]+(?:[\s，。？！、；：“”‘’·—…]*[\u4e00-\u9fff]+)*[，。？！、；：“”‘’]*/g;
  const rawSegments: BilingualSegment[] = [];
  let cursor = 0;

  for (const match of cleaned.matchAll(zhSpanRe)) {
    const start = match.index ?? 0;
    const zhText = match[0];

    if (start > cursor) {
      const viPart = cleaned.slice(cursor, start).replace(/^[\s.,;:!?·—\-]+/, '').trim();
      if (HAS_SPEAKABLE_RE.test(viPart)) {
        rawSegments.push({ lang: 'vi', gender, text: viPart });
      }
    }

    const trimmedZh = zhText.trim();
    if (HAS_CJK_RE.test(trimmedZh)) {
      rawSegments.push({ lang: 'zh-CN', gender, text: trimmedZh });
    }
    cursor = start + zhText.length;
  }

  if (cursor < cleaned.length) {
    const tail = cleaned.slice(cursor).replace(/^[\s.,;:!?·—\-]+/, '').trim();
    if (HAS_SPEAKABLE_RE.test(tail)) {
      rawSegments.push({ lang: 'vi', gender, text: tail });
    }
  }

  const merged: BilingualSegment[] = [];
  for (const seg of rawSegments) {
    const prev = merged[merged.length - 1];
    if (prev && prev.lang === seg.lang) {
      prev.text = `${prev.text} ${seg.text}`;
    } else {
      merged.push({ ...seg });
    }
  }

  return merged.length > 0 ? merged : [{ lang: 'vi', gender, text: cleaned }];
}

function normalizeRateToEdge(rateNum: number): string {
  const r = Number.isFinite(rateNum) ? Math.max(0.55, Math.min(1.4, rateNum)) : 1;
  const pct = Math.round((r - 1) * 100);
  if (pct === 0) return '+0%';
  return pct > 0 ? `+${pct}%` : `${pct}%`;
}

async function synthesizeEdgeVoice(
  text: string,
  edgeVoiceName: string,
  edgeRate: string,
  timeoutMs = 8000
): Promise<Buffer> {
  const safeText = escapeXmlForSsml(text.trim());
  if (!safeText) throw new Error('Empty TTS text');

  const tts = new MsEdgeTTS({
    connectionTimeoutMs: Math.min(timeoutMs, 6000),
    synthesisTimeoutMs: timeoutMs
  });
  try {
    await tts.setMetadata(edgeVoiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(safeText, { rate: edgeRate });

    return await new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      const timer = setTimeout(() => {
        reject(new Error(`Edge TTS timeout (${edgeVoiceName})`));
      }, timeoutMs);

      audioStream.on('data', (chunk: Buffer) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      audioStream.on('end', () => {
        clearTimeout(timer);
        const out = Buffer.concat(chunks);
        if (out.length < 100) {
          reject(new Error(`Empty Edge TTS audio (${edgeVoiceName})`));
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

async function synthesizeEmergencyGoogle(text: string, lang: 'zh-CN' | 'vi'): Promise<Buffer> {
  const chunks = text.match(/[^.?!。？！\n]{1,150}[.?!。？！]?/g) || [text.slice(0, 160)];
  const gBufs: Buffer[] = [];
  for (const c of chunks) {
    const part = c.trim();
    if (!part) continue;
    gBufs.push(await fetchGoogleTtsChunk(part, lang));
  }
  return Buffer.concat(gBufs);
}

/**
 * Synthesizes a segment using 100% Microsoft Edge Studio Neural voices:
 * - Chinese: zh-CN-XiaoxiaoNeural (female) / zh-CN-YunxiNeural (male) — same as all Chinese lessons.
 * - Vietnamese: tries vi-VN-HoaiMyNeural (female) / vi-VN-NamMinhNeural (male) first;
 *   if Edge drops the vi-VN node, falls back seamlessly to Edge Multilingual Neural
 *   (en-US-AvaMultilingualNeural female / en-US-BrianMultilingualNeural male) so audio
 *   stays 100% smooth Studio Neural (never dropping to robotic Google TTS unless Edge is totally offline).
 */
async function synthesizeUnifiedNeuralSegment(seg: BilingualSegment, edgeRate: string): Promise<Buffer> {
  if (seg.lang === 'zh-CN') {
    const primaryZh = UNIFIED_VOICES.zh[seg.gender];
    try {
      return await synthesizeEdgeVoice(seg.text, primaryZh, edgeRate, 8000);
    } catch {
      // One fast retry on the exact same studio voice before emergency fallback
      try {
        return await synthesizeEdgeVoice(seg.text, primaryZh, edgeRate, 8000);
      } catch {
        return synthesizeEmergencyGoogle(seg.text, 'zh-CN');
      }
    }
  }

  // Vietnamese segment: Studio Edge Neural native Vietnamese first, then Edge Neural Multilingual same gender
  const primaryVi = UNIFIED_VOICES.vi[seg.gender];
  const fallbackNeural = UNIFIED_VOICES.viNeuralFallback[seg.gender];

  try {
    return await synthesizeEdgeVoice(seg.text, primaryVi, edgeRate, 4500);
  } catch {
    try {
      return await synthesizeEdgeVoice(seg.text, fallbackNeural, edgeRate, 6500);
    } catch {
      return synthesizeEmergencyGoogle(seg.text, 'vi');
    }
  }
}

interface DialogueTurn {
  gender: TtsGender;
  text: string;
}

const SPEAKER_PREFIX_RE = /^(男|女|甲|乙|问|答|A|B|医生|病人|服务员|顾客|老师|学生|妈妈|爸爸|哥哥|姐姐|小王|小李)\s*[:：]\s*/i;

function parseDialogueTurns(rawText: string): DialogueTurn[] | null {
  const lines = rawText
    .split(/\r?\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  let rawTurns: string[] = lines;
  if (lines.length === 1 && /(?:男|女|A|B|甲|乙)\s*[:：]/.test(lines[0])) {
    rawTurns = lines[0]
      .split(/(?=(?:男|女|A|B|甲|乙|问|答)\s*[:：])/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  const hasExplicitSpeakers = rawTurns.length >= 2 && rawTurns.some((t) => SPEAKER_PREFIX_RE.test(t));
  if (!hasExplicitSpeakers) return null;

  const speakerVoiceMap = new Map<string, TtsGender>();
  let nextToggle: TtsGender = 'female';

  const turns: DialogueTurn[] = [];
  for (const raw of rawTurns) {
    const match = raw.match(SPEAKER_PREFIX_RE);
    let gender: TtsGender = nextToggle;
    let spoken = raw;

    if (match) {
      const label = match[1].toUpperCase();
      spoken = raw.slice(match[0].length).trim();
      if (label === '男' || label === '爸爸' || label === '哥哥' || label === 'A' || label === '甲') {
        gender = 'male';
      } else if (label === '女' || label === '妈妈' || label === '姐姐' || label === 'B' || label === '乙') {
        gender = 'female';
      } else if (speakerVoiceMap.has(label)) {
        gender = speakerVoiceMap.get(label)!;
      } else {
        gender = nextToggle;
        speakerVoiceMap.set(label, gender);
        nextToggle = nextToggle === 'female' ? 'male' : 'female';
      }
    } else {
      nextToggle = nextToggle === 'female' ? 'male' : 'female';
    }

    if (spoken) {
      turns.push({ gender, text: spoken });
    }
  }

  return turns.length >= 2 ? turns : null;
}

/**
 * Generates an array of clean Studio Microsoft Edge Neural MP3 clips (base64)
 * using the unified single Female (Xiaoxiao + HoaiMy) or single Male (Yunxi + NamMinh) voice.
 */
export async function generateBilingualTtsClips(
  rawText: string,
  rateNum = 1,
  gender: TtsGender = 'female'
): Promise<string[]> {
  const cleanText = rawText.trim().slice(0, 650);
  if (!cleanText) return [];
  const edgeRate = normalizeRateToEdge(rateNum);
  const segments = splitBilingualSegments(cleanText, gender).slice(0, 12);
  if (segments.length === 0) return [];

  const buffers = await Promise.all(
    segments.map(async (seg) => {
      const segHash = crypto
        .createHash('sha1')
        .update(`neuralClip2|${seg.lang}|${seg.gender}|${edgeRate}|${seg.text}`)
        .digest('hex');
      const segCache = path.join(CACHE_DIR, `${segHash}.mp3`);
      if (fs.existsSync(segCache)) {
        return fs.promises.readFile(segCache);
      }
      const buf = await synthesizeUnifiedNeuralSegment(seg, edgeRate);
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
    .update(`neuralV4|${voiceMode}|${edgeRate}|${cleanText}`)
    .digest('hex');
  const cachePath = path.join(CACHE_DIR, `${hash}.mp3`);

  if (fs.existsSync(cachePath)) {
    return fs.promises.readFile(cachePath);
  }

  let audioBuf: Buffer | null = null;

  if (voiceMode === 'bilingual' || voiceMode === 'bilingual_male') {
    const gender: TtsGender = voiceMode === 'bilingual_male' ? 'male' : 'female';
    const segments = splitBilingualSegments(cleanText, gender).slice(0, 12);
    const segBuffers = await Promise.all(
      segments.map((seg) => synthesizeUnifiedNeuralSegment(seg, edgeRate))
    );
    audioBuf = Buffer.concat(segBuffers);
  } else if (voiceMode === 'vi' || voiceMode === 'vi_male') {
    const gender: TtsGender = voiceMode === 'vi_male' ? 'male' : 'female';
    audioBuf = await synthesizeUnifiedNeuralSegment({ lang: 'vi', gender, text: cleanText }, edgeRate);
  } else if (voiceMode === 'dialogue') {
    const turns = parseDialogueTurns(cleanText);
    if (turns) {
      const turnBuffers = await Promise.all(
        turns.map((t) => synthesizeUnifiedNeuralSegment({ lang: 'zh-CN', gender: t.gender, text: t.text }, edgeRate))
      );
      audioBuf = Buffer.concat(turnBuffers);
    } else {
      audioBuf = await synthesizeUnifiedNeuralSegment({ lang: 'zh-CN', gender: 'female', text: cleanText }, edgeRate);
    }
  } else {
    const gender: TtsGender = voiceMode === 'male' ? 'male' : 'female';
    audioBuf = await synthesizeUnifiedNeuralSegment({ lang: 'zh-CN', gender, text: cleanText }, edgeRate);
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
