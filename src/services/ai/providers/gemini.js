/**
 * Google Gemini AI Provider (REST Integration via Node.js native fetch)
 *
 * Implements:
 * 1. Native fetch HTTP calls with secure header-based authentication (x-goog-api-key).
 * 2. Structured JSON response schema enforcement at the model level.
 * 3. Configurable timeout via AbortController (default 45s) mapping to HTTP 504.
 * 4. Automatic single retry with backoff for transient 429 / 5xx responses.
 * 5. Map-Reduce chunking for transcripts exceeding 12,000 characters.
 * 6. Sanitized error handling that prevents secret leaks and masks raw vendor bodies to HTTP 502.
 */

import HttpError from '../../../utils/httpError.js';
import {
  buildSystemInstruction,
  buildUserPrompt,
  buildMergePrompt,
  SUMMARY_JSON_SCHEMA,
} from '../../../prompts/summary.js';
import { validateAiOutput } from '../validator.js';

const CHUNK_SIZE_THRESHOLD = 12000;
const TARGET_CHUNK_SIZE = 9000;

/**
 * Splits a long transcript into coherent chunks along paragraph or newline boundaries.
 */
function chunkTranscript(text, targetSize = TARGET_CHUNK_SIZE) {
  const paragraphs = text.split(/\n\s*\n/);
  const chunks = [];
  let currentChunk = '';

  for (const para of paragraphs) {
    if ((currentChunk + '\n\n' + para).length > targetSize && currentChunk.length > 0) {
      chunks.push(currentChunk.trim());
      currentChunk = para;
    } else {
      currentChunk = currentChunk ? `${currentChunk}\n\n${para}` : para;
    }
  }

  if (currentChunk.trim()) {
    chunks.push(currentChunk.trim());
  }

  return chunks;
}

/**
 * Executes a single generateContent call to the Gemini REST API with timeout and retry.
 */
async function callGeminiApi({ prompt, apiKey, model, timeoutMs, isRetry = false }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const payload = {
    systemInstruction: {
      parts: [{ text: buildSystemInstruction() }],
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: prompt }],
      },
    ],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: 'application/json',
      responseSchema: SUMMARY_JSON_SCHEMA,
    },
  };

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    clearTimeout(timer);

    // Handle retry on transient 429 or 5xx server errors
    if (!response.ok) {
      const isTransient = response.status === 429 || (response.status >= 500 && response.status <= 599);

      if (isTransient && !isRetry) {
        // Backoff for 2000ms and attempt a single retry
        await new Promise((resolve) => setTimeout(resolve, 2000));
        return callGeminiApi({ prompt, apiKey, model, timeoutMs, isRetry: true });
      }

      // Map status codes cleanly without leaking raw vendor payload
      if (response.status === 429) {
        throw new HttpError('AI rate limit reached. Please try again shortly.', 429);
      }

      throw new HttpError(
        'AI service provider encountered an error while generating summary.',
        502
      );
    }

    const data = await response.json();
    const candidateText = data?.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!candidateText || typeof candidateText !== 'string') {
      throw new HttpError('AI provider returned an empty or malformed candidate response.', 502);
    }

    let parsed;
    try {
      parsed = JSON.parse(candidateText);
    } catch {
      throw new HttpError('Failed to parse AI output as structured JSON.', 502);
    }

    return validateAiOutput(parsed);
  } catch (err) {
    clearTimeout(timer);

    // Timeout triggered by AbortController
    if (err.name === 'AbortError') {
      throw new HttpError('AI provider request timed out. Please try with a shorter transcript.', 504);
    }

    // Re-throw operational HttpErrors directly
    if (err.isOperational) {
      throw err;
    }

    // Fallback error wrapper: mask underlying network or unexpected runtime failures
    throw new HttpError(
      'AI service communication failed. Please check network connectivity or provider availability.',
      502
    );
  }
}

/**
 * Summarizes meeting transcript using Gemini REST API.
 * Employs Map-Reduce chunking for long transcripts.
 */
export async function summarizeWithGemini({
  transcript,
  participantNames = [],
  meetingTitle = '',
}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new HttpError('AI provider configuration missing API key.', 502);
  }

  const model = process.env.AI_MODEL || 'gemini-2.5-flash';
  const timeoutMs = parseInt(process.env.AI_TIMEOUT_MS || '45000', 10);

  // Path 1: Direct single-turn call for transcripts under threshold
  if (transcript.length <= CHUNK_SIZE_THRESHOLD) {
    const userPrompt = buildUserPrompt({ transcript, participantNames, meetingTitle });
    const validated = await callGeminiApi({ prompt: userPrompt, apiKey, model, timeoutMs });

    return {
      summary: {
        ...validated.summary,
        generatedAt: new Date(),
        provider: 'gemini',
        model,
      },
      actionItems: validated.actionItems,
    };
  }

  // Path 2: Map-Reduce for long transcripts (>12,000 chars)
  const chunks = chunkTranscript(transcript);
  const intermediateSummaries = [];

  for (const chunk of chunks) {
    const chunkPrompt = buildUserPrompt({
      transcript: chunk,
      participantNames,
      meetingTitle: `${meetingTitle} (Segment)`,
    });

    const chunkResult = await callGeminiApi({ prompt: chunkPrompt, apiKey, model, timeoutMs });
    intermediateSummaries.push(chunkResult);
  }

  // Reduce step: Synthesize chunk takeaways into unified final summary
  const mergePrompt = buildMergePrompt({
    chunkSummaries: intermediateSummaries,
    participantNames,
    meetingTitle,
  });

  const finalValidated = await callGeminiApi({ prompt: mergePrompt, apiKey, model, timeoutMs });

  return {
    summary: {
      ...finalValidated.summary,
      generatedAt: new Date(),
      provider: 'gemini',
      model,
    },
    actionItems: finalValidated.actionItems,
  };
}
