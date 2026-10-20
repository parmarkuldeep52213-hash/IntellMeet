/**
 * Offline Heuristic Mock AI Provider
 *
 * Provides instant, zero-cost, fully offline meeting summarization and action item
 * extraction for local development, automated test suites, and academic evaluation
 * without requiring third-party API keys or internet access.
 */

/**
 * Splits text into clean sentences.
 */
function splitIntoSentences(text) {
  return text
    .split(/(?<=[.?!])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 15);
}

/**
 * Extracts action items using regex heuristics.
 */
function extractActionItems(lines, participantNames = []) {
  const actionItems = [];
  const actionTriggers = /(?:action item|todo|will|need to|should|task|assign|follow up)/i;
  const speakerPattern = /^([A-Z][a-zA-Z\s]{1,30}):\s*(.*)$/;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || !actionTriggers.test(line)) continue;

    let assigneeName = null;
    let taskText = line;

    // Check for "Speaker: I will do X" pattern
    const speakerMatch = line.match(speakerPattern);
    if (speakerMatch) {
      const speaker = speakerMatch[1].trim();
      const statement = speakerMatch[2].trim();

      if (/(?:i will|i'll|i can|i shall|i need to|let me)/i.test(statement)) {
        assigneeName = speaker;
        taskText = statement;
      } else {
        taskText = statement;
      }
    }

    // Check if any participant name is mentioned in the line
    if (!assigneeName && participantNames.length > 0) {
      for (const name of participantNames) {
        const nameRegex = new RegExp(`\\b${name}\\b`, 'i');
        if (nameRegex.test(line)) {
          assigneeName = name;
          break;
        }
      }
    }

    // Determine priority heuristic
    let priority = 'medium';
    if (/urgent|asap|critical|highest|immediately|blocker/i.test(line)) {
      priority = 'high';
    } else if (/low priority|whenever|backlog|nice to have/i.test(line)) {
      priority = 'low';
    }

    actionItems.push({
      text: taskText.slice(0, 300),
      assigneeName,
      priority,
      dueDate: null,
    });

    if (actionItems.length >= 10) break;
  }

  // Fallback if no specific action items were found
  if (actionItems.length === 0 && lines.length > 0) {
    actionItems.push({
      text: 'Review meeting notes and follow up on discussed objectives.',
      assigneeName: participantNames[0] || null,
      priority: 'medium',
      dueDate: null,
    });
  }

  return actionItems;
}

/**
 * Summarizes meeting using heuristic NLP parsing.
 */
export async function summarizeWithMock({ transcript, participantNames = [], meetingTitle = '' }) {
  const lines = transcript
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const sentences = splitIntoSentences(transcript);

  // 1. Generate overview text
  const titlePrefix = meetingTitle ? `The team convened for "${meetingTitle}". ` : '';
  const firstFew = sentences.slice(0, 3).join(' ');
  const overview = `${titlePrefix}${firstFew || 'Discussion covered key project updates and operational milestones.'}`;

  // 2. Extract key points: top longest informative sentences
  const sortedByLength = [...sentences]
    .filter((s) => !/^(ok|yes|no|hi|hello|thanks|bye)\b/i.test(s))
    .sort((a, b) => b.length - a.length);

  const keyPoints = sortedByLength.slice(0, 5).map((s) => s.slice(0, 250));

  // 3. Extract decisions: sentences with decision keywords
  const decisionTriggers = /agree|agreed|decide|decided|approved|confirmed|concluded|settled|finalize|finalized/i;
  const decisionSentences = sentences.filter((s) => decisionTriggers.test(s));

  const decisions =
    decisionSentences.length > 0
      ? decisionSentences.slice(0, 4).map((d) => d.slice(0, 250))
      : ['Consensus reached on current execution trajectory and next phase deliverables.'];

  // 4. Extract action items
  const actionItems = extractActionItems(lines, participantNames);

  return {
    summary: {
      text: overview,
      keyPoints: keyPoints.length > 0 ? keyPoints : ['General discussion held regarding progress and roadblocks.'],
      decisions,
      generatedAt: new Date(),
      provider: 'mock',
      model: 'heuristic',
    },
    actionItems,
  };
}
