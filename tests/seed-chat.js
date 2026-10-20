/**
 * Seed Chat Script (Day 13 Testing Utility)
 *
 * Connects to Socket.io with the provided JWT bearer token, joins the specified
 * meeting room, and sends N messages spaced 1.2 seconds apart (under the 10 msg / 10s rate limit)
 * to populate chat history for testing cursor pagination and "Load older messages".
 *
 * Usage:
 *   node tests/seed-chat.js <token> <meetingId> [count]
 *
 * Example:
 *   node tests/seed-chat.js eyJhbGciOi... 6614a9c8e10b123456789abc 35
 */

import { io } from 'socket.io-client';

const token = process.argv[2];
const meetingId = process.argv[3];
const count = parseInt(process.argv[4] || '35', 10);

if (!token || !meetingId) {
  console.error('\n[Error] Missing required arguments.');
  console.error('Usage: node tests/seed-chat.js <token> <meetingId> [count=35]');
  console.error('Example: node tests/seed-chat.js eyJhbGciOi... 660c1... 35\n');
  process.exit(1);
}

const SOCKET_URL = process.env.SOCKET_URL || 'http://localhost:5000';
const DELAY_MS = 1200; // 1.2 seconds spacing adheres safely to the sliding rate limit

console.log('='.repeat(60));
console.log(' IntellMeet Chat Seeder');
console.log('='.repeat(60));
console.log(`Socket Server : ${SOCKET_URL}`);
console.log(`Meeting ID    : ${meetingId}`);
console.log(`Message Count : ${count}`);
console.log(`Delay/Message : ${DELAY_MS} ms`);
console.log('='.repeat(60));

const socket = io(SOCKET_URL, {
  auth: { token: `Bearer ${token}` },
  transports: ['websocket'],
  forceNew: true,
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

socket.on('connect_error', (err) => {
  console.error('\n[Socket Connection Error]:', err.message);
  process.exit(1);
});

socket.on('connect', async () => {
  console.log(`\n[Socket] Connected successfully (Socket ID: ${socket.id})`);

  // Step 1: Join meeting room
  console.log(`[Socket] Joining meeting room: meeting:${meetingId}...`);
  socket.emit('meeting:join', { meetingId }, async (res) => {
    if (!res?.ok) {
      console.error('[Error] Failed to join meeting room:', res?.error || 'Unknown error');
      socket.disconnect();
      process.exit(1);
    }

    console.log('[Socket] Joined meeting room successfully.');
    console.log(`[Seeder] Starting transmission of ${count} messages...\n`);

    let successful = 0;
    let failed = 0;

    for (let i = 1; i <= count; i++) {
      const text = `Seed message #${i} - Batch verification (${new Date().toLocaleTimeString()})`;

      const sendPromise = new Promise((resolve) => {
        socket.timeout(5000).emit('chat:send', { meetingId, text }, (err, ack) => {
          if (err) {
            resolve({ ok: false, error: err.message });
          } else {
            resolve(ack || { ok: false });
          }
        });
      });

      const result = await sendPromise;

      if (result.ok) {
        successful++;
        console.log(`  [${i.toString().padStart(2, '0')}/${count}] Sent: "${text}" (id: ${result.messageId})`);
      } else {
        failed++;
        console.error(`  [${i.toString().padStart(2, '0')}/${count}] Failed: ${result.error}`);
      }

      // 1.2s delay between messages
      if (i < count) {
        await sleep(DELAY_MS);
      }
    }

    console.log('\n' + '='.repeat(60));
    console.log(`Seeding Complete: ${successful} sent, ${failed} failed.`);
    console.log('='.repeat(60));

    socket.disconnect();
    process.exit(failed > 0 ? 1 : 0);
  });
});
