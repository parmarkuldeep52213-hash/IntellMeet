import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';

import healthRoutes from './routes/healthRoutes.js';
import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';
import meetingRoutes from './routes/meetingRoutes.js';
import taskRoutes from './routes/taskRoutes.js';
import rtcRoutes from './routes/rtcRoutes.js';

import { apiLimiter } from './middleware/rateLimiters.js';
import { notFound, errorHandler } from './middleware/errorMiddleware.js';

const app = express();

/**
 * Derives normalized allow-list for CORS from CLIENT_URL and CLIENT_URL_EXTRA.
 * Strips trailing slashes to ensure strict, exact origin matching.
 */
export const getAllowedOrigins = () => {
  const origins = [];
  if (process.env.CLIENT_URL) {
    origins.push(process.env.CLIENT_URL.trim().replace(/\/+$/, ''));
  } else {
    origins.push('http://localhost:5173');
    origins.push('http://127.0.0.1:5173');
    origins.push('http://localhost:3000');
  }
  if (process.env.CLIENT_URL_EXTRA) {
    const extras = process.env.CLIENT_URL_EXTRA.split(',')
      .map((o) => o.trim().replace(/\/+$/, ''))
      .filter(Boolean);
    origins.push(...extras);
  }
  return Array.from(new Set(origins));
};

// Trust first proxy hop (Render / Cloudflare load balancer) so req.ip resolves to the client's public IP
app.set('trust proxy', 1);

// Security HTTP headers
app.use(helmet());

// Cross-Origin Resource Sharing with exact-origin matching
const allowedOrigins = getAllowedOrigins();
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow non-browser requests with no origin (e.g. server-to-server, curl, Postman)
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`CORS blocked: Origin "${origin}" is not authorized.`));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Cookie'],
  })
);

// HTTP request logging
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
}

// Cookie parser
app.use(cookieParser());

// Route-level JSON parser: transcripts can be up to 100,000 characters (~100 KB), so allow 200 KB
app.use('/api/meetings/:id/transcript', express.json({ limit: '200kb' }));

// Global body parsers with strict 10kb maximum size to prevent denial-of-service payload attacks
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true, limit: '10kb' }));

// 1. Health check route (MUST remain unrestricted outside rate limiters for load balancers)
app.use('/api/health', healthRoutes);

// 2. Apply general rate limiter to all subsequent /api routes (300 req / 15 min)
app.use('/api', apiLimiter);

// 3. Application API Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/meetings', meetingRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/rtc', rtcRoutes);

// 4. Centralized Error Handling Pipeline (Must be registered after all routes)
app.use(notFound);
app.use(errorHandler);

export default app;
