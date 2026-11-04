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
        if (!origin) {
          return callback(null, true);
        }

        if (allowedOrigins.includes(origin)) {
          return callback(null, true);
        }

        return callback(
          new Error(`Socket CORS blocked for origin: ${origin}`)
        );
      },
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
      credentials: true,
    },
  });

  // Expose Socket.IO instance to Express
  if (app && typeof app.set === 'function') {
    app.set('io', io);
  }

  // Authenticate socket connections using JWT
  io.use(async (socket, next) => {
    try {
      let token =
        socket.handshake.auth?.token ||
        socket.handshake.headers?.authorization;

      if (token && token.startsWith('Bearer ')) {
        token = token.slice(7).trim();
      }

      if (!token) {
        return next(
          new Error('Authentication error: Access token missing')
        );
      }

      const accessSecret = process.env.JWT_ACCESS_SECRET;

      if (!accessSecret) {
        return next(
          new Error('Authentication error: Server configuration error')
        );
      }

      const decoded = jwt.verify(token, accessSecret);

      const user = await User.findById(decoded.id).select('-password');

      if (!user) {
        return next(
          new Error('Authentication error: User not found')
        );
      }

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
    } catch (error) {
      next(
        new Error('Authentication error: Invalid or expired token')
      );
    }
  });

  io.on('connection', (socket) => {
    registerMeetingHandlers(io, socket);
    registerRtcHandlers(io, socket);

    socket.on('disconnect', () => {
      // Disconnect logging can be added here.
    });
  });

  return io;
};

export default initSocket;