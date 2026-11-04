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
 * Creates a normalized CORS allow-list using CLIENT_URL
 * and CLIENT_URL_EXTRA environment variables.
 */
export const getAllowedOrigins = () => {
  const origins = [];

  if (process.env.CLIENT_URL) {
    origins.push(process.env.CLIENT_URL.trim().replace(/\/+$/, ''));
  } else {
    // Local development origins
    origins.push(
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      'http://localhost:3000'
    );
  }

  if (process.env.CLIENT_URL_EXTRA) {
    const extraOrigins = process.env.CLIENT_URL_EXTRA
      .split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean);

    origins.push(...extraOrigins);
  }

  return [...new Set(origins)];
};

// Trust the first proxy hop (Render / Cloudflare)
app.set('trust proxy', 1);

// Security headers
app.use(helmet());

// CORS configuration
const allowedOrigins = getAllowedOrigins();

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests without an Origin header (Postman, curl, etc.)
      if (!origin) {
        return callback(null, true);
      }

      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      return callback(
        new Error(`CORS blocked: Origin "${origin}" is not authorized.`)
      );
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Cookie'],
  })
);

// HTTP request logging
if (process.env.NODE_ENV !== 'test') {
  app.use(
    morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev')
  );
}

// Cookie parser
app.use(cookieParser());

// Allow larger JSON payloads for transcript endpoints
app.use('/api/meetings/:id/transcript', express.json({ limit: '200kb' }));

// Global body parsers
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true, limit: '10kb' }));

// Health check
app.use('/api/health', healthRoutes);

// General API rate limiter
app.use('/api', apiLimiter);

// Application routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/meetings', meetingRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/rtc', rtcRoutes);

// Error handling
app.use(notFound);
app.use(errorHandler);

export default app;