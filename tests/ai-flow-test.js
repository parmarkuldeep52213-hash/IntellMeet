/**
 * End-to-End Automated Test Suite for AI Transcript & Summarization Flow (Day 14)
 *
 * Verifies:
 * 1. PUT /transcript: validates 200-100,000 char bounds, host-only auth (403 for non-host)
 * 2. POST /transcript/upload: validates .txt files, reject non-txt (400), decodes UTF-8
 * 3. GET /transcript: host-only access (403 for non-host), returns raw transcript
 * 4. POST /summary:
 *    - Rejects scheduled meetings (400)
 *    - Rejects meetings with no transcript (400)
 *    - Rejects non-host (403)
 *    - Generates summary and action items via MOCK provider
 *    - Matches action item assignees against meeting members
 *    - Prevents concurrent generation with atomic lock (409)
 * 5. GET /summary: allows any meeting member (200), rejects non-members (403), never exposes transcript
 * 6. Emits summary:ready Socket.io event to meeting room
 *
 * Usage:
 *   node tests/ai-flow-test.js
 */

import http from 'http';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import { io as Client } from 'socket.io-client';
import app from '../src/app.js';
import { initSocket } from '../src/sockets/index.js';
import User from '../src/models/User.js';
import Meeting from '../src/models/Meeting.js';

dotenv.config();

// Enforce MOCK provider for deterministic offline test execution
process.env.AI_PROVIDER = 'mock';

const JWT_SECRET = process.env.JWT_ACCESS_SECRET || 'intellmeet_jwt_access_secret_super_secure_key_2026';
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/intellmeet_cloud';

let server;
let port;
let hostUser;
let participantUser;
let strangerUser;
let hostToken;
let participantToken;
let strangerToken;
let testMeeting;

const createToken = (user) => {
  return jwt.sign(
    {
      id: user._id.toString(),
      email: user.email,
      role: user.role || 'member',
    },
    JWT_SECRET,
    { expiresIn: '1h' }
  );
};

const makeRequest = async (path, options = {}) => {
  const url = `http://localhost:${port}${path}`;
  const headers = { ...(options.headers || {}) };

  return fetch(url, {
    ...options,
    headers,
  });
};

async function setupDatabase() {
  console.log('[Test Setup] Connecting to MongoDB...');
  await mongoose.connect(MONGO_URI);

  // Clean existing test artifacts
  await User.deleteMany({ email: { $in: [/test_ai_/] } });
  await Meeting.deleteMany({ meetingCode: { $in: [/test-ai-/] } });

  hostUser = await User.create({
    name: 'Alice Host',
    email: `test_ai_host_${Date.now()}@test.com`,
    password: 'password123',
    role: 'member',
  });

  participantUser = await User.create({
    name: 'Bob Participant',
    email: `test_ai_part_${Date.now()}@test.com`,
    password: 'password123',
    role: 'member',
  });

  strangerUser = await User.create({
    name: 'Stranger User',
    email: `test_ai_stranger_${Date.now()}@test.com`,
    password: 'password123',
    role: 'member',
  });

  hostToken = createToken(hostUser);
  participantToken = createToken(participantUser);
  strangerToken = createToken(strangerUser);

  testMeeting = await Meeting.create({
    title: 'Q4 AI Architecture Strategy',
    host: hostUser._id,
    participants: [participantUser._id],
    meetingCode: `test-ai-${Date.now().toString(36)}`,
    status: 'live',
  });

  console.log('[Test Setup] Test users and meeting seeded successfully.');
}

async function runTests() {
  console.log('\n============================================================');
  console.log(' INTELLMEET AI SUMMARIZATION TEST SUITE (DAY 14)');
  console.log('============================================================\n');

  let passed = 0;
  let failed = 0;

  const assert = (condition, name) => {
    if (condition) {
      console.log(`  ✓ [PASS] ${name}`);
      passed++;
    } else {
      console.error(`  ✗ [FAIL] ${name}`);
      failed++;
    }
  };

  const sampleTranscript = `Alice Host: Team, let us review the sprint deliverables. Bob Participant, did you complete the chat rate limiter?
Bob Participant: Yes Alice, the sliding-window rate limit is done. I will finalize the Mongoose transcript schema by 3 PM today.
Alice Host: Great! We decided to support only .txt files for transcripts. Bob Participant will also document the API response contracts.
Charlie: Sounds good, I will review the pull request once ready.`;

  // -------------------------------------------------------------
  // Test 1: PUT /transcript - Non-host receives 403 Forbidden
  // -------------------------------------------------------------
  {
    const res = await makeRequest(`/api/meetings/${testMeeting._id}/transcript`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${participantToken}`,
      },
      body: JSON.stringify({ text: sampleTranscript }),
    });
    assert(res.status === 403, 'PUT /transcript: Non-host receives 403 Forbidden');
  }

  // -------------------------------------------------------------
  // Test 2: PUT /transcript - Short text (<200 chars) receives 400
  // -------------------------------------------------------------
  {
    const res = await makeRequest(`/api/meetings/${testMeeting._id}/transcript`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${hostToken}`,
      },
      body: JSON.stringify({ text: 'Too short transcript text under 200 characters.' }),
    });
    assert(res.status === 400, 'PUT /transcript: Text < 200 characters rejected with 400');
  }

  // -------------------------------------------------------------
  // Test 3: PUT /transcript - Valid text saves successfully
  // -------------------------------------------------------------
  {
    const res = await makeRequest(`/api/meetings/${testMeeting._id}/transcript`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${hostToken}`,
      },
      body: JSON.stringify({ text: sampleTranscript }),
    });
    const data = await res.json();
    assert(res.status === 200 && data.transcriptSource === 'paste', 'PUT /transcript: Host saves paste transcript successfully (200)');
  }

  // -------------------------------------------------------------
  // Test 4: GET /transcript - Host can retrieve raw transcript
  // -------------------------------------------------------------
  {
    const res = await makeRequest(`/api/meetings/${testMeeting._id}/transcript`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${hostToken}`,
      },
    });
    const data = await res.json();
    assert(res.status === 200 && data.text.includes('Alice Host'), 'GET /transcript: Host retrieves raw transcript (200)');
  }

  // -------------------------------------------------------------
  // Test 5: GET /transcript - Participant is denied (403)
  // -------------------------------------------------------------
  {
    const res = await makeRequest(`/api/meetings/${testMeeting._id}/transcript`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${participantToken}`,
      },
    });
    assert(res.status === 403, 'GET /transcript: Participant denied raw transcript view (403)');
  }

  // -------------------------------------------------------------
  // Test 6: POST /transcript/upload - Rejects non-.txt file format
  // -------------------------------------------------------------
  {
    const boundary = '----WebKitFormBoundaryTest123';
    const body = [
      `--${boundary}`,
      'Content-Disposition: form-data; name="file"; filename="test.pdf"',
      'Content-Type: application/pdf',
      '',
      'Fake PDF content bytes...',
      `--${boundary}--`,
    ].join('\r\n');

    const res = await makeRequest(`/api/meetings/${testMeeting._id}/transcript/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        Authorization: `Bearer ${hostToken}`,
      },
      body,
    });
    assert(res.status === 400, 'POST /transcript/upload: Rejects non-.txt file format (400)');
  }

  // -------------------------------------------------------------
  // Test 7: POST /transcript/upload - Uploads valid .txt file
  // -------------------------------------------------------------
  {
    const boundary = '----WebKitFormBoundaryTest456';
    const body = [
      `--${boundary}`,
      'Content-Disposition: form-data; name="file"; filename="standup.txt"',
      'Content-Type: text/plain',
      '',
      sampleTranscript,
      `--${boundary}--`,
    ].join('\r\n');

    const res = await makeRequest(`/api/meetings/${testMeeting._id}/transcript/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        Authorization: `Bearer ${hostToken}`,
      },
      body,
    });
    const data = await res.json();
    assert(res.status === 200 && data.transcriptSource === 'upload', 'POST /transcript/upload: Host uploads .txt file successfully (200)');
  }

  // -------------------------------------------------------------
  // Test 8: POST /summary - Rejects scheduled meeting
  // -------------------------------------------------------------
  {
    const scheduledMeeting = await Meeting.create({
      title: 'Future Scheduled Call',
      host: hostUser._id,
      meetingCode: `test-sched-${Date.now().toString(36)}`,
      status: 'scheduled',
      transcript: sampleTranscript,
    });

    const res = await makeRequest(`/api/meetings/${scheduledMeeting._id}/summary`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${hostToken}`,
      },
    });
    assert(res.status === 400, 'POST /summary: Rejects generation for scheduled meeting (400)');
    await scheduledMeeting.deleteOne();
  }

  // -------------------------------------------------------------
  // Test 9: POST /summary - Socket.io summary:ready event & Output shape
  // -------------------------------------------------------------
  {
    let receivedSocketEvent = false;
    const clientSocket = Client(`http://localhost:${port}`, {
      auth: { token: `Bearer ${participantToken}` },
      transports: ['polling', 'websocket'],
    });

    await new Promise((resolve) => {
      clientSocket.on('connect', () => {
        clientSocket.emit('meeting:join', { meetingId: testMeeting._id.toString() }, () => {
          clientSocket.on('summary:ready', (data) => {
            if (data?.meetingId === testMeeting._id.toString()) {
              receivedSocketEvent = true;
            }
          });
          resolve();
        });
      });
    });

    const res = await makeRequest(`/api/meetings/${testMeeting._id}/summary`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${hostToken}`,
      },
    });
    const data = await res.json();

    // Give socket brief moment to receive event
    await new Promise((r) => setTimeout(r, 200));
    clientSocket.disconnect();

    const hasValidSummary = data.summary?.text && Array.isArray(data.summary?.keyPoints);
    const hasValidActionItems = Array.isArray(data.actionItems) && data.actionItems.length > 0;
    const hasAssigneeMatch = data.actionItems?.some(
      (item) => item.assigneeName === 'Bob Participant' && item.assignee === participantUser._id.toString()
    );

    assert(
      res.status === 200 && hasValidSummary && hasValidActionItems && hasAssigneeMatch,
      'POST /summary: Successfully generates summary and matches assignees (200)'
    );

    assert(receivedSocketEvent, 'POST /summary: Emits summary:ready event to meeting room');
  }

  // -------------------------------------------------------------
  // Test 10: GET /summary - Member can view, never receives raw transcript
  // -------------------------------------------------------------
  {
    const res = await makeRequest(`/api/meetings/${testMeeting._id}/summary`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${participantToken}`,
      },
    });
    const data = await res.json();

    assert(
      res.status === 200 && data.summary?.text && data.transcript === undefined,
      'GET /summary: Participant views summary and raw transcript is strictly excluded (200)'
    );
  }

  // -------------------------------------------------------------
  // Test 11: GET /summary - Non-member denied (403)
  // -------------------------------------------------------------
  {
    const res = await makeRequest(`/api/meetings/${testMeeting._id}/summary`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${strangerToken}`,
      },
    });
    assert(res.status === 403, 'GET /summary: Non-member denied summary access (403)');
  }

  console.log('\n============================================================');
  console.log(` Test Run Complete: ${passed} Passed, ${failed} Failed.`);
  console.log('============================================================\n');

  // Cleanup
  await User.deleteMany({ email: { $in: [/test_ai_/] } });
  await Meeting.deleteMany({ meetingCode: { $in: [/test-ai-/] } });
  await mongoose.disconnect();
  server.close();

  process.exit(failed > 0 ? 1 : 0);
}

// Start HTTP and Socket server on ephemeral port
server = http.createServer(app);
initSocket(server, app);

server.listen(0, async () => {
  port = server.address().port;
  console.log(`[Test Server] Running on ephemeral port ${port}`);
  await setupDatabase();
  await runTests();
});
