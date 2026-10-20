/**
 * Utility to match AI-extracted assignee names against registered meeting members.
 *
 * Matching Strategy:
 * 1. Normalize and clean incoming assignee string (trim, case-insensitive).
 * 2. Attempt exact full-name match against host and participants.
 * 3. Attempt unique first-name match. If multiple members share the same first name (ambiguous),
 *    do not guess; preserve the assigneeName and leave the assignee ObjectId null.
 * 4. Never trust or consume user IDs emitted by an external LLM.
 */

/**
 * Normalizes a name string for reliable comparison.
 */
export const normalizeName = (name) => {
  if (typeof name !== 'string') return '';
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
};

/**
 * Extracts first name from a full name string.
 */
export const getFirstName = (name) => {
  const normalized = normalizeName(name);
  return normalized.split(' ')[0] || '';
};

/**
 * Consolidates host and participants into a flat array of members.
 */
export const getMeetingMembersList = (meeting) => {
  const members = [];
  if (meeting.host) {
    members.push(meeting.host);
  }
  if (Array.isArray(meeting.participants)) {
    members.push(...meeting.participants);
  }
  return members;
};

/**
 * Resolves an assigneeName against meeting member documents.
 *
 * @param {string|null} assigneeName - The name extracted by the AI model.
 * @param {Array<Object>} members - Populated member documents ({ _id, name, email }).
 * @returns {{ assigneeId: import('mongoose').Types.ObjectId | null, matchedName: string | null }}
 */
export const resolveAssignee = (assigneeName, members) => {
  if (!assigneeName || typeof assigneeName !== 'string') {
    return { assigneeId: null, matchedName: null };
  }

  const cleanTarget = normalizeName(assigneeName);
  if (!cleanTarget || cleanTarget === 'null' || cleanTarget === 'unknown' || cleanTarget === 'unassigned') {
    return { assigneeId: null, matchedName: null };
  }

  // 1. Exact full-name match
  const exactMatches = members.filter((m) => normalizeName(m.name) === cleanTarget);
  if (exactMatches.length === 1) {
    return {
      assigneeId: exactMatches[0]._id,
      matchedName: exactMatches[0].name,
    };
  }

  // 2. Unique first-name match
  const targetFirstName = getFirstName(cleanTarget);
  if (targetFirstName) {
    const firstNameMatches = members.filter(
      (m) => getFirstName(m.name) === targetFirstName
    );

    // Only assign if uniquely unambiguous
    if (firstNameMatches.length === 1) {
      return {
        assigneeId: firstNameMatches[0]._id,
        matchedName: firstNameMatches[0].name,
      };
    }
  }

  // 3. Ambiguous or unknown match: preserve name, leave assignee reference null
  return {
    assigneeId: null,
    matchedName: assigneeName.trim(),
  };
};

/**
 * Enriches AI-generated action items with validated user references.
 *
 * @param {Array<Object>} actionItems - Raw action items from AI.
 * @param {Object} meeting - Meeting document with populated host and participants.
 * @returns {Array<Object>} Cleaned action items with validated assignee ObjectIds.
 */
export const matchActionItemAssignees = (actionItems, meeting) => {
  if (!Array.isArray(actionItems) || actionItems.length === 0) {
    return [];
  }

  const members = getMeetingMembersList(meeting);

  return actionItems.map((item) => {
    const { assigneeId, matchedName } = resolveAssignee(item.assigneeName, members);

    return {
      text: item.text,
      assigneeName: matchedName || item.assigneeName || null,
      assignee: assigneeId,
      priority: ['low', 'medium', 'high'].includes(item.priority) ? item.priority : 'medium',
      dueDate: item.dueDate ? new Date(item.dueDate) : null,
      taskId: null,
    };
  });
};
