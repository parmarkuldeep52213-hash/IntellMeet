import Meeting from '../models/Meeting.js';

export const MAX_RTC_PEERS = 4;

/**
 * Safe callback invocation helper verifying callback parameter is a function.
 */
const reply = (callback, payload) => {
  if (typeof callback === 'function') {
    callback(payload);
  }
};

/**
 * Formats a sanitized public user object from socket.data.user.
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
 * Normalizes and validates incoming media state booleans.
 */
const normalizeMediaState = (media) => ({
  micOn: typeof media?.micOn === 'boolean' ? media.micOn : true,
  camOn: typeof media?.camOn === 'boolean' ? media.camOn : true,
  screenSharing: typeof media?.screenSharing === 'boolean' ? media.screenSharing : false,
});

/**
 * Registers WebRTC mesh signaling and media state synchronization handlers.
 */
export const registerRtcHandlers = (io, socket) => {
  /**
   * Event: Join WebRTC mesh call inside an existing meeting room
   */
  socket.on('rtc:join', async ({ meetingId, media }, callback) => {
    try {
      if (!meetingId || typeof meetingId !== 'string') {
        return reply(callback, { ok: false, error: 'Meeting ID is required' });
      }

      const roomName = `meeting:${meetingId}`;

      // 1. Guard: Socket must already have performed meeting:join
      if (!socket.rooms.has(roomName)) {
        return reply(callback, {
          ok: false,
          error: 'Socket must join the meeting room prior to joining the RTC call',
        });
      }

      // 2. Guard: Meeting must exist and not be in ended status
      const meeting = await Meeting.findById(meetingId);
      if (!meeting) {
        return reply(callback, { ok: false, error: 'Meeting not found' });
      }
      if (meeting.status === 'ended') {
        return reply(callback, {
          ok: false,
          error: 'Cannot join an ended meeting call',
        });
      }

      // 3. Guard: Mesh call participant capacity limit
      const socketsInRoom = await io.in(roomName).fetchSockets();
      const existingPeers = socketsInRoom.filter(
        (s) => s.data?.rtcMeetingId === meetingId && s.id !== socket.id
      );

      if (existingPeers.length >= MAX_RTC_PEERS) {
        return reply(callback, {
          ok: false,
          error: `Meeting call is full (maximum ${MAX_RTC_PEERS} participants)`,
        });
      }

      // 4. Store active meeting and validated initial media state
      socket.data.rtcMeetingId = meetingId;
      socket.data.rtcMedia = normalizeMediaState(media);

      const peerList = existingPeers.map((peerSocket) => ({
        socketId: peerSocket.id,
        user: formatUser(peerSocket.data?.user || peerSocket.user),
        media: peerSocket.data?.rtcMedia || { micOn: true, camOn: true, screenSharing: false },
      }));

      // 5. Notify existing peers in the room that a newcomer has joined with initial media state
      socket.to(roomName).emit('rtc:peer-joined', {
        socketId: socket.id,
        user: formatUser(socket.data?.user || socket.user),
        media: socket.data.rtcMedia,
      });

      // 6. Return existing peers with their live media states to newcomer
      reply(callback, {
        ok: true,
        peers: peerList,
      });
    } catch (error) {
      reply(callback, {
        ok: false,
        error: error.message || 'Failed to join RTC call',
      });
    }
  });

  /**
   * Event: Synchronize media hardware state (micOn, camOn, screenSharing)
   */
  socket.on(
    'rtc:media-state',
    async ({ meetingId, micOn, camOn, screenSharing }, callback) => {
      try {
        if (!meetingId || typeof meetingId !== 'string') {
          return reply(callback, { ok: false, error: 'Valid meetingId is required' });
        }

        // 1. Guard: Sender must be an active RTC peer in this meeting
        if (socket.data?.rtcMeetingId !== meetingId) {
          return reply(callback, {
            ok: false,
            error: 'Sender is not an active participant in this RTC call',
          });
        }

        // 2. Strict type validation: all three attributes must be booleans
        if (
          typeof micOn !== 'boolean' ||
          typeof camOn !== 'boolean' ||
          typeof screenSharing !== 'boolean'
        ) {
          return reply(callback, {
            ok: false,
            error: 'Invalid media state: micOn, camOn, and screenSharing must be strict booleans',
          });
        }

        const roomName = `meeting:${meetingId}`;

        // 3. Single presenter rule: only one participant can share screen at a time
        if (screenSharing === true) {
          const socketsInRoom = await io.in(roomName).fetchSockets();
          const activePresenter = socketsInRoom.find(
            (s) =>
              s.id !== socket.id &&
              s.data?.rtcMeetingId === meetingId &&
              s.data?.rtcMedia?.screenSharing === true
          );

          if (activePresenter) {
            const presenterName =
              activePresenter.data?.user?.name || 'Another participant';
            return reply(callback, {
              ok: false,
              error: `${presenterName} is already sharing their screen`,
            });
          }
        }

        // 4. Update socket state
        socket.data.rtcMedia = { micOn, camOn, screenSharing };

        // 5. Broadcast media state update to all other room members
        socket.to(roomName).emit('rtc:media-state', {
          socketId: socket.id,
          media: socket.data.rtcMedia,
        });

        reply(callback, { ok: true });
      } catch (error) {
        reply(callback, {
          ok: false,
          error: error.message || 'Failed to update media state',
        });
      }
    }
  );

  /**
   * Event: Relay point-to-point WebRTC signaling (offer, answer, candidate)
   */
  socket.on('rtc:signal', ({ meetingId, to, type, data }, callback) => {
    try {
      // 1. Validate payload types and enumerations
      if (!meetingId || typeof meetingId !== 'string') {
        return reply(callback, { ok: false, error: 'Valid meetingId is required' });
      }

      if (!to || typeof to !== 'string') {
        return reply(callback, { ok: false, error: 'Target socket ID (to) is required' });
      }

      if (!['offer', 'answer', 'candidate'].includes(type)) {
        return reply(callback, {
          ok: false,
          error: 'Invalid signal type: must be "offer", "answer", or "candidate"',
        });
      }

      if (!data || typeof data !== 'object') {
        return reply(callback, { ok: false, error: 'Signal data must be a valid object' });
      }

      // 2. Validate maximum JSON size (under 50 KB prevents memory exhaustion DoS)
      const serialized = JSON.stringify(data);
      if (Buffer.byteLength(serialized, 'utf8') > 50 * 1024) {
        return reply(callback, {
          ok: false,
          error: 'Signal payload exceeds maximum allowed size (50 KB)',
        });
      }

      // 3. Sender authorization check
      if (socket.data?.rtcMeetingId !== meetingId) {
        return reply(callback, {
          ok: false,
          error: 'Sender is not an active participant in this RTC call',
        });
      }

      // 4. Target socket presence and room alignment check
      const targetSocket = io.sockets.sockets.get(to);
      const roomName = `meeting:${meetingId}`;

      if (
        !targetSocket ||
        !targetSocket.rooms.has(roomName) ||
        targetSocket.data?.rtcMeetingId !== meetingId
      ) {
        return reply(callback, {
          ok: false,
          error: 'Target peer is unavailable or not in this meeting call',
        });
      }

      // 5. Unicast relay strictly to target socket (never broadcast)
      targetSocket.emit('rtc:signal', {
        from: socket.id,
        user: formatUser(socket.data?.user || socket.user),
        type,
        data,
      });

      reply(callback, { ok: true });
    } catch (error) {
      reply(callback, {
        ok: false,
        error: error.message || 'Failed to relay RTC signal',
      });
    }
  });

  /**
   * Event: Gracefully leave the WebRTC mesh call
   */
  socket.on('rtc:leave', ({ meetingId }, callback) => {
    try {
      if (socket.data?.rtcMeetingId === meetingId) {
        socket.data.rtcMeetingId = null;
        socket.data.rtcMedia = null;
        socket.to(`meeting:${meetingId}`).emit('rtc:peer-left', {
          socketId: socket.id,
        });
      }
      reply(callback, { ok: true });
    } catch (error) {
      reply(callback, {
        ok: false,
        error: error.message || 'Failed to leave RTC call',
      });
    }
  });

  /**
   * Event: Socket disconnect cleanup
   */
  socket.on('disconnecting', () => {
    if (socket.data?.rtcMeetingId) {
      const activeMeetingId = socket.data.rtcMeetingId;
      socket.to(`meeting:${activeMeetingId}`).emit('rtc:peer-left', {
        socketId: socket.id,
      });
      socket.data.rtcMeetingId = null;
      socket.data.rtcMedia = null;
    }
  });
};
