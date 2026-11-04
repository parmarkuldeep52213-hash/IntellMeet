
/**
 * Strict validator and sanitizer for AI-generated meeting summaries.
 */

export const validateAiOutput = (data) => {
  // Validate root object
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('AI output must be a non-null object');
  }

  // Validate summary
  const rawSummary = data.summary;

  if (
    !rawSummary ||
    typeof rawSummary !== 'object' ||
    Array.isArray(rawSummary)
  ) {
    throw new Error('AI output missing valid "summary" object');
  }

  const summaryText =
    typeof rawSummary.text === 'string'
      ? rawSummary.text.trim().slice(0, 5000)
      : '';

  if (!summaryText) {
    throw new Error('AI summary text cannot be empty');
  }

  if (!Array.isArray(rawSummary.keyPoints)) {
    throw new Error('"keyPoints" must be an array');
  }

  if (!Array.isArray(rawSummary.decisions)) {
    throw new Error('"decisions" must be an array');
  }

  const cleanKeyPoints = rawSummary.keyPoints
    .filter((item) => typeof item === 'string' && item.trim())
    .map((item) => item.trim().slice(0, 500))
    .slice(0, 10);

  const cleanDecisions = rawSummary.decisions
    .filter((item) => typeof item === 'string' && item.trim())
    .map((item) => item.trim().slice(0, 500))
    .slice(0, 10);

  // Validate action items
  if (!Array.isArray(data.actionItems)) {
    throw new Error('"actionItems" must be an array');
  }

  const cleanActionItems = data.actionItems
    .filter(
      (item) =>
        item &&
        typeof item === 'object' &&
        !Array.isArray(item)
    )
    .map((item) => {
      const text =
        typeof item.text === 'string'
          ? item.text.trim().slice(0, 500)
          : '';

      if (!text) return null;

      let assigneeName = null;

      if (
        typeof item.assigneeName === 'string' &&
        item.assigneeName.trim()
      ) {
        const cleaned = item.assigneeName.trim().slice(0, 100);

        if (
          !['null', 'unknown', 'unassigned', 'none'].includes(
            cleaned.toLowerCase()
          )
        ) {
          assigneeName = cleaned;
        }
      }

      const priority = ['low', 'medium', 'high'].includes(item.priority)
        ? item.priority
        : 'medium';

      // Accept only real YYYY-MM-DD dates
      let dueDate = null;

      if (
        typeof item.dueDate === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(item.dueDate)
      ) {
        const parsedDate = new Date(`${item.dueDate}T00:00:00.000Z`);

        if (
          !Number.isNaN(parsedDate.getTime()) &&
          parsedDate.toISOString().slice(0, 10) === item.dueDate
        ) {
          dueDate = item.dueDate;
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
