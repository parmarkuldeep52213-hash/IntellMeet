/**
 * AI Service Dispatcher
 *
 * Provides a unified provider-agnostic interface for meeting summarization.
 * Automatically falls back to the offline mock provider if GEMINI_API_KEY is not configured,
 * logging a single transparent warning at startup.
 */

import { summarizeWithGemini } from './providers/gemini.js';
import { summarizeWithMock } from './providers/mock.js';

let hasLoggedFallbackWarning = false;

/**
 * Summarizes meeting transcript using the active AI provider.
 *
 * @param {Object} params
 * @param {string} params.transcript - Raw meeting dialogue.
 * @param {string[]} [params.participantNames] - Array of registered attendee names.
 * @param {string} [params.meetingTitle] - Contextual meeting title.
 * @returns {Promise<{ summary: Object, actionItems: Array<Object> }>}
 */
export async function summarizeMeeting({
  transcript,
  participantNames = [],
  meetingTitle = '',
}) {
  const selectedProvider = (process.env.AI_PROVIDER || 'gemini').toLowerCase().trim();
  const apiKey = process.env.GEMINI_API_KEY;

  // 1. Explicit mock provider requested
  if (selectedProvider === 'mock') {
    return summarizeWithMock({ transcript, participantNames, meetingTitle });
  }

  // 2. Gemini requested but API key is missing -> fallback to mock with single startup warning
  if (selectedProvider === 'gemini' && !apiKey) {
    if (!hasLoggedFallbackWarning) {
      console.warn(
        '[AI Service] Warning: GEMINI_API_KEY is not configured in environment. Automatically falling back to offline mock heuristic provider.'
      );
      hasLoggedFallbackWarning = true;
    }
    return summarizeWithMock({ transcript, participantNames, meetingTitle });
  }

  // 3. Dispatch to official Gemini REST provider
  return summarizeWithGemini({ transcript, participantNames, meetingTitle });
}
