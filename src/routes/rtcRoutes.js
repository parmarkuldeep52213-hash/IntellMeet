import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

// Ephemeral ICE cache to avoid hitting third-party TURN API on every connection
let cachedIceServers = null;
let lastFetchTime = 0;
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

/**
 * @route   GET /api/rtc/ice
 * @desc    Returns ephemeral WebRTC ICE configuration (STUN + TURN)
 * @access  Private (Authenticated users only)
 */
router.get('/ice', protect, async (req, res) => {
  const defaultStun = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];

  // 1. Check if cached TURN credentials are still valid
  const now = Date.now();
  if (cachedIceServers && now - lastFetchTime < CACHE_TTL_MS) {
    return res.status(200).json({ iceServers: cachedIceServers });
  }

  // 2. Provider Option A: Metered.ca Turn REST API (https://www.metered.ca)
  if (process.env.METERED_DOMAIN && process.env.METERED_API_KEY) {
    try {
      const response = await fetch(
        `https://${process.env.METERED_DOMAIN}/api/v1/turn/credentials?apiKey=${process.env.METERED_API_KEY}`
      );
      if (response.ok) {
        const iceServers = await response.json();
        if (Array.isArray(iceServers) && iceServers.length > 0) {
          cachedIceServers = [...defaultStun, ...iceServers];
          lastFetchTime = now;
          return res.status(200).json({ iceServers: cachedIceServers });
        }
      }
    } catch (err) {
      console.warn('[WebRTC ICE] Failed to fetch credentials from Metered.ca API:', err.message);
    }
  }

  // 3. Provider Option B: Standard static TURN server (Coturn / Twilio / Xirsys)
  if (process.env.TURN_URL) {
    const turnServers = [
      ...defaultStun,
      {
        urls: process.env.TURN_URL,
        username: process.env.TURN_USERNAME || '',
        credential: process.env.TURN_CREDENTIAL || '',
      },
    ];
    cachedIceServers = turnServers;
    lastFetchTime = now;
    return res.status(200).json({ iceServers: turnServers });
  }

  // 4. Fallback: Public STUN only (works on most Wi-Fi networks, fails on symmetric NAT/mobile data)
  console.warn('[WebRTC ICE] No TURN credentials configured in environment. Falling back to public STUN.');
  res.status(200).json({ iceServers: defaultStun });
});

export default router;
