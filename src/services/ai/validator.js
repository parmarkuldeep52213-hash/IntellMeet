/**
 * Strict validator and sanitizer for AI-generated meeting summaries and action items.
 *
 * Guarantees schema conformity, enforces max lengths, strips unknown fields,
 * and validates ISO date formats without external runtime dependencies.
 */

/**
 * Validates and sanitizes the parsed AI output.
 *
 * @param {unknown} data - Parsed JSON data from LLM.
 * @returns {{ summary: { text: string, keyPoints: string[], decisions: string[] }, actionItems: Array<{ text: string, assigneeName: string | null, priority: string, dueDate: string | null }> }}
 * @throws {Error} If data does not satisfy minimal structural requirements.
 */
export const validateAiOutput = (data) => {
  if (!data || typeof data !== 'object') {
    throw new Error('AI output must be a non-null object');
  }

  const raw = data;

  // 1. Validate summary object
  if (!raw.summary || typeof raw.summary !== 'object') {
    throw new Error('AI output missing "summary" object');
  }

  const rawSummary = raw.summary;
  const summaryText = typeof rawSummary.text === 'string' ? rawSummary.text.trim().slice(0, 5000) : '';

  if (!summaryText) {
    throw new Error('AI summary text cannot be empty');
  }

  const cleanKeyPoints = Array.isArray(rawSummary.keyPoints)
    ? rawSummary.keyPoints
        .filter((k) => typeof k === 'string' && k.trim().length > 0)
        .map((k) => k.trim().slice(0, 500))
        .slice(0, 10)
    : [];

  const cleanDecisions = Array.isArray(rawSummary.decisions)
    ? rawSummary.decisions
        .filter((d) => typeof d === 'string' && d.trim().length > 0)
        .map((d) => d.trim().slice(0, 500))
        .slice(0, 10)
    : [];

  // 2. Validate action items array
  const rawActionItems = Array.isArray(raw.actionItems) ? raw.actionItems : [];

  const cleanActionItems = rawActionItems
    .filter((item) => item && typeof item === 'object')
    .map((item) => {
      const text = typeof item.text === 'string' ? item.text.trim().slice(0, 500) : '';
      if (!text) return null;

      let assigneeName = null;
      if (typeof item.assigneeName === 'string' && item.assigneeName.trim()) {
        const cleaned = item.assigneeName.trim().slice(0, 100);
        if (!['null', 'unknown', 'unassigned', 'none'].includes(cleaned.toLowerCase())) {
          assigneeName = cleaned;
        }
      }

      const priority = ['low', 'medium', 'high'].includes(item.priority) ? item.priority : 'medium';

      let dueDate = null;
      if (item.dueDate && typeof item.dueDate === 'string') {
        const parsedDate = new Date(item.dueDate);
        if (!isNaN(parsedDate.getTime())) {
          dueDate = parsedDate.toISOString();
        }
      }

      return {
        text,
        assigneeName,
        priority,
        dueDate,
      };
    })
    .filter(Boolean)
    .slice(0, 15);

  return {
    summary: {
      text: summaryText,
      keyPoints: cleanKeyPoints,
      decisions: cleanDecisions,
    },
    actionItems: cleanActionItems,
  };
};
