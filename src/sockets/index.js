import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { registerMeetingHandlers } from './meetingHandlers.js';
import { registerRtcHandlers } from './rtcHandlers.js';

import { getAllowedOrigins } from '../app.js';

/**
 * Initializes and configures Socket.io on top of the HTTP server.
 * Handles JWT handshake authentication and registers domain handlers.
 */
export const initSocket = (httpServer, app = null) => {
  const allowedOrigins = getAllowedOrigins();

  const io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`Socket CORS blocked for origin: ${origin}`));
      },
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
      credentials: true,
    },
  });

  // Expose io instance to Express app for REST route access (e.g. PATCH /api/meetings/:id)
  if (app && typeof app.set === 'function') {
    app.set('io', io);
  }

  // Socket authentication middleware: verifies Bearer JWT on handshake
  io.use(async (socket, next) => {
    try {
      let token =
        socket.handshake.auth?.token || socket.handshake.headers?.authorization;

      if (token && token.startsWith('Bearer ')) {
        token = token.slice(7).trim();
      }

      if (!token) {
        return next(new Error('Authentication error: Access token missing'));
      }

      const accessSecret =
        process.env.JWT_ACCESS_SECRET ||
        'intellmeet_jwt_access_secret_super_secure_key_2026';
      const decoded = jwt.verify(token, accessSecret);
      const user = await User.findById(decoded.id).select('-password');

      if (!user) {
        return next(new Error('Authentication error: User not found'));
      }

      // Attach verified user to standard socket.data and legacy socket.user
      socket.data.user = {
        id: user._id.toString(),
        _id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        avatar: user.avatar || '',
      };
      socket.user = user;

      next();
    } catch (_err) {
      next(new Error('Authentication error: Invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    // Register meeting room presence and chat handlers
    registerMeetingHandlers(io, socket);

    // Register WebRTC mesh signaling handlers
    registerRtcHandlers(io, socket);

    socket.on('disconnect', () => {
      // Disconnect logging
    });
  });

  return io;
};

export default initSocket;
