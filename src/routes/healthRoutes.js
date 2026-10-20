import { Router } from 'express';
import mongoose from 'mongoose';

const router = Router();

/**
 * @route   GET /api/health
 * @desc    Health check endpoint to verify server process and database status.
 *          ALWAYS returns HTTP 200 so transient database reconnects do not trigger
 *          destructive restart loops by cloud load balancers or orchestrators.
 * @access  Public (Unthrottled, outside general rate limiters)
 */
router.get('/', (req, res) => {
  const isDbConnected = mongoose.connection.readyState === 1;

  res.status(200).json({
    status: 'ok',
    uptime: Math.floor(process.uptime()),
    db: isDbConnected ? 'up' : 'down',
    timestamp: new Date().toISOString(),
  });
});

export default router;
