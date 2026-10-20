import crypto from 'crypto';

// Custom base32-style alphabet excluding confusing glyphs (0, o, 1, l, i)
const ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';

/**
 * Generates a random character sequence of specified length from the safe alphabet.
 */
const getRandomChars = (length) => {
  let result = '';
  const alphabetLength = ALPHABET.length;

  for (let i = 0; i < length; i++) {
    const randomIndex = crypto.randomInt(0, alphabetLength);
    result += ALPHABET[randomIndex];
  }

  return result;
};

/**
 * Generates a formatted meeting code pattern (e.g. "k7m-x2pq-9wd").
 */
export const generateMeetingCode = () => {
  const part1 = getRandomChars(3);
  const part2 = getRandomChars(4);
  const part3 = getRandomChars(3);
  return `${part1}-${part2}-${part3}`;
};

/**
 * Generates a collision-free meeting code by querying the database.
 * Retries up to maxRetries before throwing an error.
 */
export const generateUniqueMeetingCode = async (
  MeetingModel,
  maxRetries = 10
) => {
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const code = generateMeetingCode();
    const existing = await MeetingModel.findOne({ meetingCode: code }).select(
      '_id'
    );
    if (!existing) {
      return code;
    }
  }

  throw new Error(
    'Failed to generate a unique meeting code. Please try again.'
  );
};
