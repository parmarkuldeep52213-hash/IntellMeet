import http from 'http';
import mongoose from 'mongoose';
import validateEnv from './config/env.js';
import app from './app.js';
import connectDB from './config/db.js';
import { initSocket } from './sockets/index.js';


// 1. Fail-fast validation of required environment variables before initializing dependencies
const env = validateEnv();

// 2. Connect to MongoDB Atlas
await connectDB();

// 3. Create HTTP server and bind Socket.io instance
const server = http.createServer(app);
export const io = initSocket(server, app);

const PORT = env.PORT;

server.listen(PORT, '0.0.0.0', () => {
  console.log(
    `[Server] IntellMeet backend & Socket.io running in ${env.NODE_ENV} mode on port ${PORT}`
  );
});

// 4. Graceful Shutdown Handler for Render deployments and process signals
const gracefulShutdown = (signal) => {
  console.log(`\n[Server] Received ${signal}. Initiating graceful shutdown...`);

  // Force exit safety timeout if cleanup hangs beyond 5 seconds
  const forceExitTimeout = setTimeout(() => {
    console.error('[Server] Graceful shutdown timed out after 5s. Forcing exit.');
    process.exit(1);
  }, 5000);
  forceExitTimeout.unref();

  // Stop accepting new HTTP connections
  server.close(async (err) => {
    if (err) {
      console.error('[Server] Error while closing HTTP server:', err.message);
    } else {
      console.log('[Server] HTTP listener closed.');
    }

    // Close Socket.io active sockets and server
    try {
      if (io) {
        io.close();
        console.log('[Server] Socket.io server closed.');
      }
    } catch (socketErr) {
      console.error('[Server] Error closing Socket.io:', socketErr.message);
    }

    // Disconnect Mongoose MongoDB connection cleanly
    try {
      await mongoose.connection.close(false);
      console.log('[Server] MongoDB connection closed.');
    } catch (mongoErr) {
      console.error('[Server] Error closing MongoDB connection:', mongoErr.message);
    }

    console.log('[Server] Graceful shutdown complete. Exiting cleanly.');
    process.exit(0);
  });
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

export default server;
