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
export type TtsVoiceMode = 'female' | 'male' | 'dialogue' | 'tutor_female' | 'tutor_male';

/**
 * Single unified Microsoft Edge Studio Neural voice standard across HanyuAI:
 * - Pure Chinese (lessons, vocab, grammar, listening, HSK, dictionary, slow replay):
 *     Female: zh-CN-XiaoxiaoNeural  |  Male: zh-CN-YunxiNeural
 * - Guided Bilingual Voice Tutor (speaks natural Vietnamese + Mandarin seamlessly in 1 single voice):
 *     Female: en-US-EmmaMultilingualNeural  (backup: en-US-AvaMultilingualNeural)
 *     Male:   en-US-BrianMultilingualNeural (backup: en-US-AndrewMultilingualNeural)
 * All voices share the identical 24kHz 48kbps Mono MP3 Neural codec.
 */
export const UNIFIED_VOICES: Record<TtsGender, string> = {
  female: 'zh-CN-XiaoxiaoNeural',
  male: 'zh-CN-YunxiNeural'
};

export const TUTOR_MULTILINGUAL_VOICES: Record<TtsGender, { primary: string; backup: string }> = {
  female: {
    primary: 'en-US-EmmaMultilingualNeural',
    backup: 'en-US-AvaMultilingualNeural'
  },
  male: {
    primary: 'en-US-BrianMultilingualNeural',
    backup: 'en-US-AndrewMultilingualNeural'
  }
};

function escapeXmlForSsml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Strips any accidental JSON tokens, markdown symbols, or parenthetical pinyin
 * so TTS NEVER reads raw code/JSON/brackets aloud.
 */
export function sanitizeChineseTtsText(raw: string): string {
  let text = (raw || '').trim();
  if (!text) return '';

  // If raw string looks like JSON array/object (e.g. [{"text":"我想去上学","pinyin":...}]), extract Chinese text only
  if (/^\s*[\[{]/.test(text)) {
    try {
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      const extracted = list
        .map((item: any) =>
          typeof item === 'string'
            ? item
            : item?.text || item?.hanzi || item?.replyHanzi || item?.chinese || ''
        )
        .filter(Boolean)
        .join(' ');
      if (extracted) text = extracted;
    } catch {
      // Fallback: extract Chinese spans directly
      const zhOnly = text.match(/[\u4e00-\u9fff]+[，。？！、；：]*/g);
      if (zhOnly && zhOnly.length > 0) text = zhOnly.join('');
    }
  }

  return text
    .replace(/[*_`#~{}\[\]"]/g, ' ')
    .replace(/([\u4e00-\u9fff][，。？！]?)\s*[（(][A-Za-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü0-9\s'·,.\-?!]{1,80}[）)]/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeRateToEdge(rateNum: number): string {
  const r = Number.isFinite(rateNum) ? Math.max(0.55, Math.min(1.4, rateNum)) : 1;
  const pct = Math.round((r - 1) * 100);
  if (pct === 0) return '+0%';
  return pct > 0 ? `+${pct}%` : `${pct}%`;
}

async function synthesizeEdgeNamedVoice(
  text: string,
  voiceName: string,
  edgeRate: string,
  timeoutMs = 8000,
  localeOverride?: string
): Promise<Buffer> {
  const safeText = escapeXmlForSsml(text.trim());
  if (!safeText) throw new Error('Empty TTS text');

  const tts = new MsEdgeTTS({
    connectionTimeoutMs: Math.min(timeoutMs, 6000),
    synthesisTimeoutMs: timeoutMs
  });
  try {
    await tts.setMetadata(
      voiceName,
      OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3,
      localeOverride ? { voiceLocale: localeOverride } : undefined
    );
    const { audioStream } = tts.toStream(safeText, { rate: edgeRate });

    return await new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      const timer = setTimeout(() => {
        reject(new Error(`Edge TTS timeout (${voiceName})`));
      }, timeoutMs);

      audioStream.on('data', (chunk: Buffer) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      audioStream.on('end', () => {
        clearTimeout(timer);
        const out = Buffer.concat(chunks);
        if (out.length < 100) {
          reject(new Error(`Empty Edge TTS audio (${voiceName})`));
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

async function synthesizeEdgeChinese(
  text: string,
  gender: TtsGender,
  edgeRate: string,
  timeoutMs = 8000
): Promise<Buffer> {
  return synthesizeEdgeNamedVoice(text, UNIFIED_VOICES[gender], edgeRate, timeoutMs);
}

async function synthesizeTutorMultilingual(
  text: string,
  gender: TtsGender,
  edgeRate: string
): Promise<Buffer> {
  const pair = TUTOR_MULTILINGUAL_VOICES[gender];
  try {
    return await synthesizeEdgeNamedVoice(text, pair.primary, edgeRate, 10000, 'vi-VN');
  } catch {
    try {
      return await synthesizeEdgeNamedVoice(text, pair.backup, edgeRate, 10000, 'vi-VN');
    } catch {
      const lang: 'vi' | 'zh-CN' = /[A-Za-zÀ-ỹ]/.test(text) ? 'vi' : 'zh-CN';
      const chunks = text.match(/[^.?!。？！\n]{1,150}[.?!。？！]?/g) || [text.slice(0, 160)];
      const bufs: Buffer[] = [];
      for (const c of chunks) {
        const part = c.trim();
        if (!part) continue;
        bufs.push(await fetchGoogleFallback(part, lang));
      }
      return Buffer.concat(bufs);
    }
  }
}

function fetchGoogleFallback(text: string, lang: 'zh-CN' | 'vi' = 'zh-CN'): Promise<Buffer> {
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

async function synthesizeChineseResilient(text: string, gender: TtsGender, edgeRate: string): Promise<Buffer> {
  try {
    return await synthesizeEdgeChinese(text, gender, edgeRate, 8000);
  } catch {
    // 1 fast retry on the exact same studio voice before emergency fallback
    try {
      return await synthesizeEdgeChinese(text, gender, edgeRate, 8000);
    } catch {
      const chunks = text.match(/[^。？！\n]{1,150}[。？！]?/g) || [text.slice(0, 160)];
      const gBufs: Buffer[] = [];
      for (const c of chunks) {
        const part = c.trim();
        if (!part) continue;
        gBufs.push(await fetchGoogleFallback(part, 'zh-CN'));
      }
      return Buffer.concat(gBufs);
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
 * Generates ONE seamless single-voice MP3 clip (base64) for the guided bilingual voice tutor:
 * Speaks natural Vietnamese guidance + Mandarin words/examples in ONE single Studio Neural voice
 * (en-US-EmmaMultilingualNeural for Female, en-US-BrianMultilingualNeural for Male) — zero voice jumping!
 */
export async function generateGuidedTutorClip(
  rawSpokenDialogue: string,
  rateNum = 1,
  gender: TtsGender = 'female'
): Promise<string[]> {
  const clean = sanitizeChineseTtsText(rawSpokenDialogue).slice(0, 360);
  if (!clean) return [];
  const mode: TtsVoiceMode = gender === 'male' ? 'tutor_male' : 'tutor_female';
  const mp3 = await generateChineseTtsMp3(clean, mode, rateNum);
  return mp3.length > 100 ? [mp3.toString('base64')] : [];
}

/**
 * Generates ONE clean Studio Chinese MP3 clip (base64) spoken strictly by
 * zh-CN-XiaoxiaoNeural (female) or zh-CN-YunxiNeural (male).
 */
export async function generateSingleChineseClip(
  rawChineseText: string,
  rateNum = 1,
  gender: TtsGender = 'female'
): Promise<string[]> {
  const clean = sanitizeChineseTtsText(rawChineseText).slice(0, 320);
  if (!clean || !/[\u4e00-\u9fff]/.test(clean)) return [];
  const mp3 = await generateChineseTtsMp3(clean, gender, rateNum);
  return mp3.length > 100 ? [mp3.toString('base64')] : [];
}

export async function generateChineseTtsMp3(
  rawText: string,
  voiceMode: TtsVoiceMode = 'female',
  rateNum = 1
): Promise<Buffer> {
  const cleanText = sanitizeChineseTtsText(rawText).slice(0, 650);
  if (!cleanText) {
    throw new Error('Nội dung đọc trống.');
  }

  const edgeRate = normalizeRateToEdge(rateNum);
  const hash = crypto
    .createHash('sha1')
    .update(`zhUnifiedV6|${voiceMode}|${edgeRate}|${cleanText}`)
    .digest('hex');
  const cachePath = path.join(CACHE_DIR, `${hash}.mp3`);

  if (fs.existsSync(cachePath)) {
    return fs.promises.readFile(cachePath);
  }

  let audioBuf: Buffer | null = null;

  if (voiceMode === 'tutor_female' || voiceMode === 'tutor_male') {
    const gender: TtsGender = voiceMode === 'tutor_male' ? 'male' : 'female';
    audioBuf = await synthesizeTutorMultilingual(cleanText, gender, edgeRate);
  } else if (voiceMode === 'dialogue') {
    const turns = parseDialogueTurns(cleanText);
    if (turns) {
      const turnBuffers = await Promise.all(
        turns.map((t) => synthesizeChineseResilient(t.text, t.gender, edgeRate))
      );
      audioBuf = Buffer.concat(turnBuffers);
    } else {
      audioBuf = await synthesizeChineseResilient(cleanText, 'female', edgeRate);
    }
  } else {
    const gender: TtsGender = voiceMode === 'male' ? 'male' : 'female';
    audioBuf = await synthesizeChineseResilient(cleanText, gender, edgeRate);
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
