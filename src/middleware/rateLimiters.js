import rateLimit from 'express-rate-limit';

/**
 * General API rate limiter to protect against scraping, flooding, and DoS.
 * 300 requests per 15 minutes per IP.
 */
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 300,
  standardHeaders: true, // Return standard RateLimit-* headers
  legacyHeaders: false, // Disable X-RateLimit-* headers
  message: {
    message:
      'Too many requests from this IP, please try again after 15 minutes',
  },
});

/**
 * Strict rate limiter for sensitive authentication endpoints (signup & login).
 * 20 attempts per 15 minutes per IP with skipSuccessfulRequests enabled.
 */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20,
  skipSuccessfulRequests: true, // Only failed attempts consume quota
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message:
      'Too many failed authentication attempts. Please try again after 15 minutes.',
  },
});

/**
 * Strict per-user rate limiter for expensive AI summarization jobs.
 * 5 generations per hour per authenticated user.
 */
export const aiSummaryLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    return req.user?._id?.toString() || req.ip;
  },
  validate: { keyGeneratorIpFallback: false },
  message: {
    message: 'Too many summary requests. Limit is 5 per hour. Please try again later.',
  },
});
