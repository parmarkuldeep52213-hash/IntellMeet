import Meeting from '../models/Meeting.js';
import Message from '../models/Message.js';
import { isMember } from '../utils/meetingAccess.js';

/**
 * Safe callback invocation helper.
 */
const reply = (callback, payload) => {
  if (typeof callback === 'function') {
    callback(payload);
  }
};

/**
 * Formats user for public presence updates.
 */
const formatUser = (user) => {
  if (!user) return { id: '', name: 'Anonymous', avatar: '' };
  return {
    id: (user.id || user._id || '').toString(),
    name: user.name || 'Anonymous',
    avatar: user.avatar || '',
  };
};

/**
 * Registers meeting room presence and chat handlers for a connected socket.
 */
export const registerMeetingHandlers = (io, socket) => {
  // Sliding-window rate limit: at most 10 messages per 10 seconds per socket
  const messageTimestamps = [];

  /**
   * Event: Join a specific meeting room
   */
  socket.on('meeting:join', async ({ meetingId }, callback) => {
    try {
      if (!meetingId || typeof meetingId !== 'string') {
        return reply(callback, { ok: false, error: 'Meeting ID is required' });
      }

      const meeting = await Meeting.findById(meetingId);
      if (!meeting) {
        return reply(callback, { ok: false, error: 'Meeting not found' });
      }

      if (meeting.status === 'ended') {
        return reply(callback, { ok: false, error: 'Cannot join an ended meeting' });
      }

      const userId = socket.data?.user?.id || socket.data?.user?._id || socket.user?._id;
      if (!isMember(meeting, userId)) {
        return reply(callback, {
          ok: false,
          error: 'Not authorized to join this meeting room',
        });
      }

      const roomName = `meeting:${meetingId}`;
      socket.join(roomName);

      const userInfo = formatUser(socket.data?.user || socket.user);

      // Fetch all unique online users currently connected to this meeting room
      const socketsInRoom = await io.in(roomName).fetchSockets();
      const onlineUsersMap = new Map();
      for (const s of socketsInRoom) {
        const u = formatUser(s.data?.user || s.user);
        if (u.id) {
          onlineUsersMap.set(u.id, u);
        }
      }
      const users = Array.from(onlineUsersMap.values());

      // Broadcast presence update to current room members
      socket.to(roomName).emit('presence:update', {
        meetingId,
        users,
        type: 'join',
        user: userInfo,
        joinedAt: new Date(),
      });

      // Maintain legacy event compatibility
      socket.to(roomName).emit('user:joined', {
        user: userInfo,
        joinedAt: new Date(),
      });

      reply(callback, { ok: true, room: roomName, users });
    } catch (error) {
      reply(callback, { ok: false, error: error.message || 'Failed to join meeting room' });
    }
  });

  /**
   * Event: Leave a meeting room
   */
  socket.on('meeting:leave', async ({ meetingId }, callback) => {
    try {
      if (!meetingId) return reply(callback, { ok: false, error: 'Meeting ID required' });

      const roomName = `meeting:${meetingId}`;
      socket.leave(roomName);

      const userInfo = formatUser(socket.data?.user || socket.user);

      // Compute remaining room users
      const socketsInRoom = await io.in(roomName).fetchSockets();
      const remainingUsersMap = new Map();
      for (const s of socketsInRoom) {
        const u = formatUser(s.data?.user || s.user);
        if (u.id) remainingUsersMap.set(u.id, u);
      }
      const users = Array.from(remainingUsersMap.values());

      socket.to(roomName).emit('presence:update', {
        meetingId,
        users,
        type: 'leave',
        user: userInfo,
        leftAt: new Date(),
      });

      socket.to(roomName).emit('user:left', {
        user: userInfo,
        leftAt: new Date(),
      });

      reply(callback, { ok: true });
    } catch (error) {
      reply(callback, { ok: false, error: error.message });
    }
  });

  /**
   * Event: Send a real-time message inside a meeting room
   */
  socket.on('chat:send', async ({ meetingId, text }, callback) => {
    try {
      // 1. Sliding window rate limit check (checked BEFORE database query)
      const now = Date.now();
      while (messageTimestamps.length > 0 && messageTimestamps[0] <= now - 10000) {
        messageTimestamps.shift();
      }

      if (messageTimestamps.length >= 10) {
        return reply(callback, {
          ok: false,
          error: 'You are sending messages too fast',
        });
      }

      messageTimestamps.push(now);

      // 2. Validate input
      if (!meetingId || !text || !text.trim()) {
        return reply(callback, { ok: false, error: 'Meeting ID and text are required' });
      }

      if (text.trim().length > 2000) {
        return reply(callback, {
          ok: false,
          error: 'Message text cannot exceed 2000 characters',
        });
      }

      const meeting = await Meeting.findById(meetingId);
      if (!meeting) {
        return reply(callback, { ok: false, error: 'Meeting not found' });
      }

      const userId = socket.data?.user?.id || socket.data?.user?._id || socket.user?._id;
      if (!isMember(meeting, userId)) {
        return reply(callback, {
          ok: false,
          error: 'Not authorized to send messages in this meeting',
        });
      }

      // 3. Persist message in MongoDB
      const message = await Message.create({
        meeting: meetingId,
        sender: userId,
        text: text.trim(),
      });

      await message.populate('sender', 'name email avatar');

      const roomName = `meeting:${meetingId}`;

      // Standard Day 13 chat payload with populated sender
      const chatPayload = {
        id: message._id.toString(),
        meetingId,
        text: message.text,
        createdAt: message.createdAt,
        sender: message.sender
          ? {
              id: (message.sender._id || message.sender.id).toString(),
              name: message.sender.name || 'Anonymous',
              avatar: message.sender.avatar || '',
            }
          : null,
      };

      // Broadcast to room members including sender (sender reconciles via chat:new)
      io.to(roomName).emit('chat:new', chatPayload);

      // Backward compatibility event
      io.to(roomName).emit('chat:message', {
        _id: message._id,
        meeting: message.meeting,
        sender: message.sender,
        text: message.text,
        createdAt: message.createdAt,
      });

      reply(callback, { ok: true, messageId: message._id });
    } catch (error) {
      reply(callback, { ok: false, error: error.message || 'Failed to send message' });
    }
  });

  /**
   * Event: Typing indicator broadcast (relayed to others only)
   */
  socket.on('chat:typing', ({ meetingId, isTyping }) => {
    try {
      if (!meetingId) return;
      const roomName = `meeting:${meetingId}`;
      const userInfo = formatUser(socket.data?.user || socket.user);

      // Relay to room peers except sender
      socket.to(roomName).emit('chat:typing', {
        meetingId,
        user: userInfo,
        isTyping: Boolean(isTyping),
      });
    } catch (error) {
      console.error('[Socket] chat:typing error:', error);
    }
  });

  /**
   * Event: Socket disconnecting presence update
   */
  socket.on('disconnecting', async () => {
    const userInfo = formatUser(socket.data?.user || socket.user);
    for (const room of socket.rooms) {
      if (room.startsWith('meeting:')) {
        const meetingId = room.replace('meeting:', '');
        const socketsInRoom = await io.in(room).fetchSockets();
        const remainingUsersMap = new Map();
        for (const s of socketsInRoom) {
          if (s.id !== socket.id) {
            const u = formatUser(s.data?.user || s.user);
            if (u.id) remainingUsersMap.set(u.id, u);
          }
        }
        const users = Array.from(remainingUsersMap.values());

        socket.to(room).emit('presence:update', {
          meetingId,
          users,
          type: 'leave',
          user: userInfo,
          leftAt: new Date(),
        });

        socket.to(room).emit('user:left', {
          user: userInfo,
          leftAt: new Date(),
        });
      }
    }
  });
};
