import { GoogleGenAI, ApiError } from '@google/genai';

// Models are tried in order: if one is busy or over its quota, the next one is used.
// Set GEMINI_MODEL in .env to put your preferred model first.
const MODELS = [...new Set([
  process.env.GEMINI_MODEL,
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
].filter(Boolean))];

// Errors worth retrying on the next model: unknown model, rate/quota limit, server busy.
const RETRYABLE = new Set([404, 429, 500, 503, 504]);

async function generateWithFallback(request) {
  let lastErr;
  for (const model of MODELS) {
    try {
      return await getClient().models.generateContent({ ...request, model });
    } catch (err) {
      lastErr = err;
      if (!(err instanceof ApiError && RETRYABLE.has(err.status))) throw err;
      console.warn(`[summary] ${model} unavailable (${err.status}), trying next model`);
    }
  }
  throw lastErr;
}

const SYSTEM_PROMPT = `You write concise, accurate meeting notes from a speech-to-text transcript and chat log.
The transcript comes from browser speech recognition, so expect missing punctuation and misheard words; infer meaning carefully and never invent facts, names, dates or decisions that are not supported by the text.
Write GitHub-flavored Markdown with these sections, in order, omitting any section that would be empty:
## Overview (2-4 sentences)
## Key points (bullets)
## Decisions (bullets)
## Action items (bullets as "- [ ] Owner: task (due date if mentioned)"; use "Unassigned" if no owner is clear)
## Open questions (bullets)
Do not add any preamble before the first heading.`;

let client;
function getClient() {
  if (!process.env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY is not set.');
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return client;
}

const fmtTime = (ts) => new Date(ts).toISOString().slice(11, 19);

function uniqueNames(attendees) {
  return [...new Set(attendees.map((a) => a.name))];
}

/**
 * Summarize a meeting with Gemini, falling back to a basic local summary if the API
 * is not configured or the call fails.
 */
export async function summarizeMeeting({ code, startedAt, attendees, transcript, chat }) {
  const people = uniqueNames(attendees);
  const durationMin = Math.max(1, Math.round((Date.now() - startedAt) / 60000));

  if (transcript.length === 0 && chat.length === 0) {
    return {
      source: 'none',
      summary:
        '## Nothing to summarize yet\n\nNo one has spoken with captions on and there are no chat messages. ' +
        'Turn on **Captions** (CC) so speech is transcribed, then try again.',
    };
  }

  const transcriptText = transcript.map((t) => `[${fmtTime(t.ts)}] ${t.name}: ${t.text}`).join('\n');
  const chatText = chat.map((c) => `[${fmtTime(c.ts)}] ${c.name}: ${c.text}`).join('\n');

  const userContent = `Meeting code: ${code}
Participants: ${people.join(', ') || 'unknown'}
Duration so far: about ${durationMin} minute(s)

<transcript>
${transcriptText || '(no spoken transcript)'}
</transcript>

<chat>
${chatText || '(no chat messages)'}
</chat>

Write the meeting notes.`;

  try {
    const response = await generateWithFallback({
      contents: userContent,
      config: {
        systemInstruction: SYSTEM_PROMPT,
        maxOutputTokens: 8192,
      },
    });

    if (response.promptFeedback?.blockReason) {
      throw new Error(`The model declined to summarize this meeting (${response.promptFeedback.blockReason}).`);
    }
    const text = response.text?.trim();
    if (!text) throw new Error('Empty summary returned.');
    return { source: 'ai', provider: 'gemini', model: response.modelVersion, summary: text };
  } catch (err) {
    console.warn('[summary] Gemini summary unavailable, using local fallback:', err?.message ?? err);
    const keyProblem = !process.env.GEMINI_API_KEY
      || (err instanceof ApiError && [400, 401, 403].includes(err.status) && /api key|permission|credential/i.test(String(err.message)));
    return {
      source: 'local',
      note: keyProblem
        ? 'Set a valid GEMINI_API_KEY in vidora/.env for AI-written summaries.'
        : 'AI summary was unavailable, so this is a basic summary.',
      summary: localSummary({ people, durationMin, transcript, chat }),
    };
  }
}

// ---------- Basic extractive fallback ----------
const STOP_WORDS = new Set(
  'a an and are as at be but by can do for from have he her his i if in is it its just like me my no not of on or our so that the their them then there they this to up us was we were what when which who will with would you your yeah okay ok um uh going get got know think really right also about all been more one some very want need lets let im its dont thats yes'.split(' '),
);
const ACTION_RE = /\b(will|i'll|we'll|need to|needs to|should|todo|to do|action item|follow up|follow-up|by (monday|tuesday|wednesday|thursday|friday|tomorrow|next week|eod|end of))\b/i;

function localSummary({ people, durationMin, transcript, chat }) {
  const lines = [...transcript, ...chat];
  const wordsBySpeaker = new Map();
  const freq = new Map();
  for (const { name, text } of lines) {
    const words = text.toLowerCase().match(/[a-z][a-z'-]{2,}/g) ?? [];
    wordsBySpeaker.set(name, (wordsBySpeaker.get(name) ?? 0) + words.length);
    for (const w of words) if (!STOP_WORDS.has(w)) freq.set(w, (freq.get(w) ?? 0) + 1);
  }
  const topics = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([w]) => w);
  const actions = lines.filter((l) => ACTION_RE.test(l.text)).slice(0, 10);
  const highlights = lines.filter((l) => l.text.split(' ').length >= 6).slice(0, 5);

  let md = `## Overview\n\nA ${durationMin}-minute meeting with ${people.join(', ') || 'participants'}. `;
  md += `${transcript.length} transcribed line(s) and ${chat.length} chat message(s) were captured.\n\n`;
  if (topics.length) md += `## Frequent topics\n\n${topics.map((t) => `- ${t}`).join('\n')}\n\n`;
  if (highlights.length) md += `## Highlights\n\n${highlights.map((h) => `- **${h.name}:** ${h.text}`).join('\n')}\n\n`;
  if (actions.length) md += `## Possible action items\n\n${actions.map((a) => `- [ ] ${a.name}: ${a.text}`).join('\n')}\n\n`;
  md += `## Participation\n\n${[...wordsBySpeaker.entries()].sort((a, b) => b[1] - a[1]).map(([n, c]) => `- ${n}: ~${c} words`).join('\n')}\n`;
  return md;
}
