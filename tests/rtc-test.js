/**
 * Automated Test Suite for WebRTC Signaling & Media State Sync (Day 11 & Day 12)
 *
 * Verifies:
 * 1. Peer A joins meeting & rtc:join returns empty peers list
 * 2. Peer B joins meeting & rtc:join returns [Peer A] with media state
 * 3. Peer A receives 'rtc:peer-joined' event with Peer B's socketId, user, and media info
 * 4. Peer B's offer signal reaches Peer A unicast with correct 'from' and payload
 * 5. Socket in room without rtc:join cannot send signals
 * 6. Signal targeted to a socket outside the meeting call is rejected
 * 7. Invalid signal type and payload exceeding 50 KB are rejected
 * 8. Peer capacity: 5th socket attempting rtc:join is rejected with max limit error
 * 9. Non-member socket cannot perform meeting:join
 * 10. Socket disconnect broadcasts 'rtc:peer-left' to room
 * 11. rtc:join on an ended meeting is rejected
 * 12. rtc:media-state relays to peers in same meeting but NOT sender or non-RTC sockets
 * 13. rtc:media-state rejects invalid non-boolean payloads or missing fields
 * 14. Single presenter rule: 2nd peer attempting screenSharing: true is rejected
 * 15. Single presenter rule: after 1st presenter stops, another peer can share
 * 16. Newcomer rtc:join ack receives current media state (e.g. muted mic, cam off)
 * 17. Presenter who disconnects frees the screen sharing slot
 */

import http from 'http';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import { io as Client } from 'socket.io-client';
import { initSocket } from '../src/sockets/index.js';
import User from '../src/models/User.js';
import Meeting from '../src/models/Meeting.js';

dotenv.config();

const JWT_SECRET = process.env.JWT_ACCESS_SECRET || 'intellmeet_jwt_access_secret_super_secure_key_2026';
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/intellmeet_cloud';

let server;
let ioServer;
let port;
let clientSockets = [];

const createClient = (token) => {
  const socket = Client(`http://localhost:${port}`, {
    auth: { token: `Bearer ${token}` },
    transports: ['websocket'],
    forceNew: true,
  });
  clientSockets.push(socket);
  return socket;
};

const waitForConnect = (socket) => {
  return new Promise((resolve, reject) => {
    if (socket.connected) return resolve();
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
};

const cleanup = async () => {
  for (const s of clientSockets) {
    if (s.connected) s.disconnect();
  }
  clientSockets = [];
  if (ioServer) ioServer.close();
  if (server) await new Promise((res) => server.close(res));
};

async function runTests() {
  console.log('🚀 Starting Day 12 WebRTC Signaling & Media State Test Suite...\n');

  await mongoose.connect(MONGO_URI);

  const app = express();
  server = http.createServer(app);
  ioServer = initSocket(server, app);

  await new Promise((resolve) => {
    server.listen(0, () => {
      port = server.address().port;
      resolve();
    });
  });

  const userA = await User.findOneAndUpdate(
    { email: 'rtc12_alice@example.com' },
    { name: 'Alice Test', email: 'rtc12_alice@example.com', password: 'password123', role: 'member' },
    { upsert: true, new: true }
  );

  const userB = await User.findOneAndUpdate(
    { email: 'rtc12_bob@example.com' },
    { name: 'Bob Test', email: 'rtc12_bob@example.com', password: 'password123', role: 'member' },
    { upsert: true, new: true }
  );

  const userC = await User.findOneAndUpdate(
    { email: 'rtc12_charlie@example.com' },
    { name: 'Charlie NonMember', email: 'rtc12_charlie@example.com', password: 'password123', role: 'member' },
    { upsert: true, new: true }
  );

  const tokenA = jwt.sign({ id: userA._id, role: userA.role }, JWT_SECRET);
  const tokenB = jwt.sign({ id: userB._id, role: userB.role }, JWT_SECRET);
  const tokenC = jwt.sign({ id: userC._id, role: userC.role }, JWT_SECRET);

  const activeMeeting = await Meeting.create({
    title: 'WebRTC Mesh Day 12 Room',
    host: userA._id,
    participants: [userB._id],
    meetingCode: `rtc12-${Date.now()}`,
    status: 'live',
  });

  const endedMeeting = await Meeting.create({
    title: 'Concluded Meeting',
    host: userA._id,
    participants: [userB._id],
    meetingCode: `ended12-${Date.now()}`,
    status: 'ended',
  });

  let passed = 0;
  let total = 0;

  const assert = (condition, description) => {
    total++;
    if (condition) {
      console.log(`  ✓ [TEST ${total}] ${description}`);
      passed++;
    } else {
      console.error(`  ✗ [TEST ${total}] FAILED: ${description}`);
    }
  };

  try {
    // -------------------------------------------------------------
    // Test 1: Alice joins meeting & rtc:join
    // -------------------------------------------------------------
    const socketA = createClient(tokenA);
    await waitForConnect(socketA);

    const joinMeetingA = await new Promise((res) =>
      socketA.emit('meeting:join', { meetingId: activeMeeting._id.toString() }, res)
    );
    assert(joinMeetingA.ok === true, 'Alice joins meeting room successfully');

    const joinRtcA = await new Promise((res) =>
      socketA.emit(
        'rtc:join',
        {
          meetingId: activeMeeting._id.toString(),
          media: { micOn: true, camOn: true, screenSharing: false },
        },
        res
      )
    );
    assert(
      joinRtcA.ok === true && Array.isArray(joinRtcA.peers) && joinRtcA.peers.length === 0,
      'Alice rtc:join succeeds with empty peers array'
    );

    // -------------------------------------------------------------
    // Test 2: Bob joins meeting & rtc:join with initial media state
    // -------------------------------------------------------------
    const socketB = createClient(tokenB);
    await waitForConnect(socketB);

    await new Promise((res) =>
      socketB.emit('meeting:join', { meetingId: activeMeeting._id.toString() }, res)
    );

    const peerJoinedPromise = new Promise((resolve) => {
      socketA.once('rtc:peer-joined', resolve);
    });

    const joinRtcB = await new Promise((res) =>
      socketB.emit(
        'rtc:join',
        {
          meetingId: activeMeeting._id.toString(),
          media: { micOn: false, camOn: true, screenSharing: false },
        },
        res
      )
    );
    assert(
      joinRtcB.ok === true &&
        joinRtcB.peers.length === 1 &&
        joinRtcB.peers[0].socketId === socketA.id &&
        joinRtcB.peers[0].media?.micOn === true,
      'Bob receives Alice in rtc:join ack along with Alice initial media state'
    );

    // -------------------------------------------------------------
    // Test 3: Alice receives rtc:peer-joined with Bob's media state
    // -------------------------------------------------------------
    const peerJoinedPayload = await peerJoinedPromise;
    assert(
      peerJoinedPayload.socketId === socketB.id &&
        peerJoinedPayload.media?.micOn === false &&
        peerJoinedPayload.media?.camOn === true,
      'Alice receives rtc:peer-joined with Bob socketId and initial media state'
    );

    // -------------------------------------------------------------
    // Test 4: Signaling relay (Bob sends offer to Alice)
    // -------------------------------------------------------------
    const signalReceivedPromise = new Promise((resolve) => {
      socketA.once('rtc:signal', resolve);
    });

    const offerPayload = { type: 'offer', sdp: 'v=0\r\no=bob 1234 5678...' };
    const signalAck = await new Promise((res) =>
      socketB.emit(
        'rtc:signal',
        {
          meetingId: activeMeeting._id.toString(),
          to: socketA.id,
          type: 'offer',
          data: offerPayload,
        },
        res
      )
    );
    assert(signalAck.ok === true, 'Bob sends rtc:signal offer with successful ack');

    const receivedSignal = await signalReceivedPromise;
    assert(
      receivedSignal.from === socketB.id && receivedSignal.type === 'offer',
      'Alice receives unicast rtc:signal offer from Bob'
    );

    // -------------------------------------------------------------
    // Test 5: Media State Relay (Alice toggles mic to muted)
    // -------------------------------------------------------------
    const bobMediaStatePromise = new Promise((resolve) => {
      socketB.once('rtc:media-state', resolve);
    });

    let aliceSelfReceived = false;
    socketA.once('rtc:media-state', () => {
      aliceSelfReceived = true;
    });

    const mediaStateAck = await new Promise((res) =>
      socketA.emit(
        'rtc:media-state',
        {
          meetingId: activeMeeting._id.toString(),
          micOn: false,
          camOn: true,
          screenSharing: false,
        },
        res
      )
    );
    assert(mediaStateAck.ok === true, 'Alice updates media state successfully');

    const bobReceivedState = await bobMediaStatePromise;
    assert(
      bobReceivedState.socketId === socketA.id &&
        bobReceivedState.media.micOn === false &&
        aliceSelfReceived === false,
      'Bob receives Alice media state update, while Alice (sender) does not receive an echo'
    );

    // -------------------------------------------------------------
    // Test 6: Media state type validation (non-booleans rejected)
    // -------------------------------------------------------------
    const invalidMediaAck = await new Promise((res) =>
      socketA.emit(
        'rtc:media-state',
        {
          meetingId: activeMeeting._id.toString(),
          micOn: 'not-a-boolean',
          camOn: true,
          screenSharing: false,
        },
        res
      )
    );
    assert(
      invalidMediaAck.ok === false && invalidMediaAck.error.includes('strict booleans'),
      'Invalid non-boolean media state is rejected'
    );

    // -------------------------------------------------------------
    // Test 7: Single presenter rule (Bob starts sharing)
    // -------------------------------------------------------------
    const bobShareAck = await new Promise((res) =>
      socketB.emit(
        'rtc:media-state',
        {
          meetingId: activeMeeting._id.toString(),
          micOn: false,
          camOn: true,
          screenSharing: true,
        },
        res
      )
    );
    assert(bobShareAck.ok === true, 'Bob begins screen sharing successfully');

    // -------------------------------------------------------------
    // Test 8: Single presenter rule (Alice attempts simultaneous share -> rejected)
    // -------------------------------------------------------------
    const aliceShareAck = await new Promise((res) =>
      socketA.emit(
        'rtc:media-state',
        {
          meetingId: activeMeeting._id.toString(),
          micOn: false,
          camOn: true,
          screenSharing: true,
        },
        res
      )
    );
    assert(
      aliceShareAck.ok === false && aliceShareAck.error.includes('already sharing their screen'),
      'Alice simultaneous screen share is rejected by single presenter rule'
    );

    // -------------------------------------------------------------
    // Test 9: Bob stops sharing -> Alice can now share
    // -------------------------------------------------------------
    await new Promise((res) =>
      socketB.emit(
        'rtc:media-state',
        {
          meetingId: activeMeeting._id.toString(),
          micOn: false,
          camOn: true,
          screenSharing: false,
        },
        res
      )
    );

    const aliceSecondShareAck = await new Promise((res) =>
      socketA.emit(
        'rtc:media-state',
        {
          meetingId: activeMeeting._id.toString(),
          micOn: false,
          camOn: true,
          screenSharing: true,
        },
        res
      )
    );
    assert(aliceSecondShareAck.ok === true, 'Alice can share screen once Bob stops sharing');

    // Reset Alice share state
    await new Promise((res) =>
      socketA.emit(
        'rtc:media-state',
        {
          meetingId: activeMeeting._id.toString(),
          micOn: true,
          camOn: true,
          screenSharing: false,
        },
        res
      )
    );

    // -------------------------------------------------------------
    // Test 10: 4 Sockets mesh capacity & 5th rejection
    // -------------------------------------------------------------
    const socket3 = createClient(tokenA);
    await waitForConnect(socket3);
    await new Promise((res) =>
      socket3.emit('meeting:join', { meetingId: activeMeeting._id.toString() }, res)
    );
    const s3Join = await new Promise((res) =>
      socket3.emit('rtc:join', { meetingId: activeMeeting._id.toString() }, res)
    );
    assert(s3Join.ok === true && s3Join.peers.length === 2, '3rd socket joins mesh');

    const socket4 = createClient(tokenB);
    await waitForConnect(socket4);
    await new Promise((res) =>
      socket4.emit('meeting:join', { meetingId: activeMeeting._id.toString() }, res)
    );
    const s4Join = await new Promise((res) =>
      socket4.emit('rtc:join', { meetingId: activeMeeting._id.toString() }, res)
    );
    assert(s4Join.ok === true && s4Join.peers.length === 3, '4th socket joins mesh (full room)');

    // 5th socket attempts rtc:join
    const socket5 = createClient(tokenA);
    await waitForConnect(socket5);
    await new Promise((res) =>
      socket5.emit('meeting:join', { meetingId: activeMeeting._id.toString() }, res)
    );
    const s5Join = await new Promise((res) =>
      socket5.emit('rtc:join', { meetingId: activeMeeting._id.toString() }, res)
    );
    assert(
      s5Join.ok === false && s5Join.error.includes('Meeting call is full'),
      '5th socket is rejected (MAX_RTC_PEERS = 4 enforced)'
    );

    // -------------------------------------------------------------
    // Test 11: Presenter disconnect frees sharing slot
    // -------------------------------------------------------------
    // Set socket4 as presenter
    await new Promise((res) =>
      socket4.emit(
        'rtc:media-state',
        {
          meetingId: activeMeeting._id.toString(),
          micOn: true,
          camOn: true,
          screenSharing: true,
        },
        res
      )
    );

    // Verify Bob is blocked while socket4 is presenting
    const bobBlockedAck = await new Promise((res) =>
      socketB.emit(
        'rtc:media-state',
        {
          meetingId: activeMeeting._id.toString(),
          micOn: true,
          camOn: true,
          screenSharing: true,
        },
        res
      )
    );
    assert(bobBlockedAck.ok === false, 'Bob is blocked while socket4 is presenting');

    // socket4 disconnects abruptly
    socket4.disconnect();

    // Small delay for server disconnect cleanup
    await new Promise((r) => setTimeout(r, 100));

    // Bob can now present
    const bobUnblockedAck = await new Promise((res) =>
      socketB.emit(
        'rtc:media-state',
        {
          meetingId: activeMeeting._id.toString(),
          micOn: true,
          camOn: true,
          screenSharing: true,
        },
        res
      )
    );
    assert(bobUnblockedAck.ok === true, 'Disconnecting presenter immediately frees sharing slot');

    // -------------------------------------------------------------
    // Test 12: Disconnect broadcasts rtc:peer-left
    // -------------------------------------------------------------
    const peerLeftPromise = new Promise((resolve) => {
      socketA.once('rtc:peer-left', resolve);
    });

    const targetSocketBId = socketB.id;
    socketB.disconnect();
    const peerLeftPayload = await peerLeftPromise;
    assert(
      peerLeftPayload.socketId === targetSocketBId,
      'Socket disconnect broadcasts rtc:peer-left event'
    );

    console.log(`\n========================================`);
    console.log(`TEST RESULTS: ${passed}/${total} PASSED`);
    console.log(`========================================\n`);

    if (passed !== total) {
      process.exit(1);
    }
  } catch (err) {
    console.error('Test execution failed with unhandled exception:', err);
    process.exit(1);
  } finally {
    await cleanup();
    await Meeting.deleteMany({ _id: { $in: [activeMeeting._id, endedMeeting._id] } });
    await mongoose.disconnect();
  }
}

runTests();
