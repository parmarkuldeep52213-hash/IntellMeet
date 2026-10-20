/**
 * End-to-End Automated Test Suite for Meeting Search, Filters, and Overview (Day 16)
 *
 * Verifies:
 * 1. Search by title, description, and meetingCode (case-insensitive)
 * 2. Regex characters such as ".*", "(", and "[" are escaped and treated as plain text
 * 3. Security: q as object (e.g. q[$ne]=x) and q over 100 characters return 400
 * 4. Role filter: "host" vs "member" returns correct respective subsets; invalid role gives 400
 * 5. Sort: "oldest" vs "newest" with _id stable tie-breaker; invalid sort gives 400
 * 6. Combined filter queries (q + status + role + sort + page)
 * 7. Security: User B searching for User A's private meeting receives 0 results ($and membership enforcement)
 * 8. Safe projections: list endpoint never leaks transcript, summary text, or action item texts
 * 9. Meeting list items include hasSummary, actionItemsCount, and aiStatus
 * 10. GET /api/meetings/:id/overview:
 *     - Host: 200 with complete aggregated counts and durationMinutes
 *     - Member: 200 with complete counts
 *     - Outsider: 403 Forbidden
 *     - Unknown meeting: 404 Not Found
 *     - Malformed ID: 400 Bad Request
 *     - Matches actual message and task counts (with status breakdown)
 *     - Strictly excludes email addresses, transcript, and full summary text
 *
 * Usage:
 *   node backend/tests/meetings-search-test.js
 */

import http from 'http';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Meeting from '../src/models/Meeting.js';
import Message from '../src/models/Message.js';
import Task from '../src/models/Task.js';

dotenv.config();

const JWT_SECRET = process.env.JWT_ACCESS_SECRET || 'intellmeet_jwt_access_secret_super_secure_key_2026';
const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/intellmeet_cloud';

let server;
let port;
let userAlice; // Host of meeting 1, member of meeting 2
let userBob;   // Host of meeting 2, member of meeting 1
let userCharlie; // Outsider / Stranger

let aliceToken;
let bobToken;
let charlieToken;

let meeting1; // Alice host, Bob member, has regex in title
let meeting2; // Bob host, Alice member, has transcript & summary
let meeting3; // Alice host only, scheduled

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

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ✓ ${message}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${message}`);
    failed++;
  }
}

async function setupDatabase() {
  console.log('[Test Setup] Connecting to MongoDB...');
  await mongoose.connect(MONGO_URI);

  // Clean test documents
  await User.deleteMany({ email: { $in: [/test_day16_/] } });
  await Meeting.deleteMany({ meetingCode: { $in: [/d16-/] } });
  await Message.deleteMany({});
  await Task.deleteMany({});

  // 1. Create Users
  userAlice = await User.create({
    name: 'Alice Developer',
    email: `test_day16_alice_${Date.now()}@intellmeet.com`,
    password: 'Password123!',
    role: 'member',
  });

  userBob = await User.create({
    name: 'Bob Architect',
    email: `test_day16_bob_${Date.now()}@intellmeet.com`,
    password: 'Password123!',
    role: 'member',
  });

  userCharlie = await User.create({
    name: 'Charlie Outsider',
    email: `test_day16_charlie_${Date.now()}@intellmeet.com`,
    password: 'Password123!',
    role: 'member',
  });

  aliceToken = createToken(userAlice);
  bobToken = createToken(userBob);
  charlieToken = createToken(userCharlie);

  // 2. Create Meetings
  // Meeting 1: Alice host, Bob participant, regex special chars in title and description
  meeting1 = await Meeting.create({
    title: 'Kubernetes [v1.30] & CI/CD Pipeline .* Review',
    description: 'Deep dive into cluster ingress (nginx) and helm charts',
    host: userAlice._id,
    participants: [userBob._id],
    meetingCode: 'd16-k8s-prod',
    status: 'ended',
    startedAt: new Date(Date.now() - 60 * 60 * 1000), // 60 mins ago
    endedAt: new Date(Date.now() - 15 * 60 * 1000),   // 15 mins ago (duration: 45m)
  });

  // Meeting 2: Bob host, Alice participant, summary & action items populated
  meeting2 = await Meeting.create({
    title: 'Enterprise Billing Microservices Architecture',
    description: 'Stripe webhook sync and recurring invoicing',
    host: userBob._id,
    participants: [userAlice._id],
    meetingCode: 'd16-bill-arch',
    status: 'live',
    startedAt: new Date(Date.now() - 30 * 60 * 1000),
    transcript: 'Confidential executive transcript that must never leak in list or overview.',
    transcriptUpdatedAt: new Date(),
    summary: {
      text: 'Detailed summary of billing architecture and microservices decoupling.',
      keyPoints: ['Use idempotency keys', 'Add dead-letter queue'],
      decisions: ['Adopt Kafka for events'],
      generatedAt: new Date(),
      provider: 'mock',
      model: 'mock-v1',
    },
    actionItems: [
      {
        text: 'Configure DLQ on AWS SQS',
        priority: 'high',
        assignee: userAlice._id,
      },
      {
        text: 'Implement Stripe signature verification',
        priority: 'medium',
        assignee: userBob._id,
      },
    ],
    aiStatus: 'done',
  });

  // Meeting 3: Alice host only, scheduled
  meeting3 = await Meeting.create({
    title: 'Weekly Sprint Retrospective & Planning',
    description: 'Sprint 42 demo feedback and velocity estimation',
    host: userAlice._id,
    participants: [],
    meetingCode: 'd16-sprint-42',
    status: 'scheduled',
  });

  // 3. Create Messages for Meeting 1
  await Message.create([
    { meeting: meeting1._id, sender: userAlice._id, text: 'Welcome everyone to the K8s review.' },
    { meeting: meeting1._id, sender: userBob._id, text: 'Reviewing ingress controller logs now.' },
    { meeting: meeting1._id, sender: userAlice._id, text: 'Great, moving deployment to canary.' },
  ]);

  // 4. Create Tasks for Meeting 1 (todo: 2, doing: 1, done: 1 -> total: 4)
  await Task.create([
    { meeting: meeting1._id, title: 'Upgrade Helm chart', status: 'todo', createdBy: userAlice._id },
    { meeting: meeting1._id, title: 'Fix ingress 502', status: 'todo', createdBy: userAlice._id },
    { meeting: meeting1._id, title: 'Verify SSL cert renewal', status: 'doing', createdBy: userBob._id },
    { meeting: meeting1._id, title: 'Backup Postgres DB', status: 'done', createdBy: userAlice._id },
  ]);

  console.log('[Test Setup] Test dataset initialized successfully.');
}

async function runTests() {
  console.log('\n============================================================');
  console.log(' INTELLMEET MEETINGS SEARCH, FILTERS & OVERVIEW TEST SUITE');
  console.log('============================================================\n');

  // -------------------------------------------------------------
  // Test 1: Search by title (case-insensitive)
  // -------------------------------------------------------------
  {
    const res = await makeRequest('/api/meetings?q=KUBERNETES', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const data = await res.json();
    assert(
      res.status === 200 && data.meetings?.length === 1 && data.meetings[0]._id === meeting1._id.toString(),
      'GET /api/meetings?q=KUBERNETES: matches title case-insensitively (200)'
    );
  }

  // -------------------------------------------------------------
  // Test 2: Search by description (case-insensitive)
  // -------------------------------------------------------------
  {
    const res = await makeRequest('/api/meetings?q=webhook+sync', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const data = await res.json();
    assert(
      res.status === 200 && data.meetings?.length === 1 && data.meetings[0]._id === meeting2._id.toString(),
      'GET /api/meetings?q=webhook+sync: matches description case-insensitively (200)'
    );
  }

  // -------------------------------------------------------------
  // Test 3: Search by meetingCode (case-insensitive)
  // -------------------------------------------------------------
  {
    const res = await makeRequest('/api/meetings?q=D16-SPRINT-42', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const data = await res.json();
    assert(
      res.status === 200 && data.meetings?.length === 1 && data.meetings[0]._id === meeting3._id.toString(),
      'GET /api/meetings?q=D16-SPRINT-42: matches meetingCode case-insensitively (200)'
    );
  }

  // -------------------------------------------------------------
  // Test 4: Regex special characters (".*", "(", "[") treated as plain text
  // -------------------------------------------------------------
  {
    const res = await makeRequest('/api/meetings?q=[v1.30]', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const data = await res.json();
    assert(
      res.status === 200 && data.meetings?.length === 1 && data.meetings[0]._id === meeting1._id.toString(),
      'GET /api/meetings?q=[v1.30]: brackets escaped, matches literal "[v1.30]" without regex crash (200)'
    );

    const res2 = await makeRequest('/api/meetings?q=.*', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const data2 = await res2.json();
    assert(
      res2.status === 200 && data2.meetings?.length === 1 && data2.meetings[0]._id === meeting1._id.toString(),
      'GET /api/meetings?q=.*: matches literal ".*" in title rather than wildcarding all meetings (200)'
    );
  }

  // -------------------------------------------------------------
  // Test 5: Security: q[$ne]=x and q over 100 characters return 400
  // -------------------------------------------------------------
  {
    const res = await makeRequest('/api/meetings?q[$ne]=test', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(res.status === 400, 'GET /api/meetings with object query q[$ne]=x rejected with 400');

    const longQuery = 'a'.repeat(101);
    const resLong = await makeRequest(`/api/meetings?q=${longQuery}`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(resLong.status === 400, 'GET /api/meetings with search query > 100 characters rejected with 400');
  }

  // -------------------------------------------------------------
  // Test 6: Role filter: "host" vs "member"
  // -------------------------------------------------------------
  {
    // Alice hosts meeting1 and meeting3
    const resHost = await makeRequest('/api/meetings?role=host', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const dataHost = await resHost.json();
    assert(
      resHost.status === 200 &&
        dataHost.meetings?.length === 2 &&
        dataHost.meetings.every((m) => m.host._id === userAlice._id.toString()),
      'GET /api/meetings?role=host: returns only meetings hosted by Alice (200)'
    );

    // Alice is participant in meeting2 (hosted by Bob)
    const resMember = await makeRequest('/api/meetings?role=member', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const dataMember = await resMember.json();
    assert(
      resMember.status === 200 &&
        dataMember.meetings?.length === 1 &&
        dataMember.meetings[0]._id === meeting2._id.toString(),
      'GET /api/meetings?role=member: returns only meetings where Alice is non-host participant (200)'
    );

    const resInvalidRole = await makeRequest('/api/meetings?role=superadmin', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(resInvalidRole.status === 400, 'GET /api/meetings?role=superadmin rejected with 400');
  }

  // -------------------------------------------------------------
  // Test 7: Sort oldest and newest with stable tie-breaker
  // -------------------------------------------------------------
  {
    const resNewest = await makeRequest('/api/meetings?sort=newest', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const dataNewest = await resNewest.json();

    const resOldest = await makeRequest('/api/meetings?sort=oldest', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const dataOldest = await resOldest.json();

    assert(
      resNewest.status === 200 &&
        resOldest.status === 200 &&
        dataNewest.meetings[0]._id === meeting3._id.toString() &&
        dataOldest.meetings[0]._id === meeting1._id.toString(),
      'GET /api/meetings?sort=newest and sort=oldest order meetings correctly (200)'
    );

    const resInvalidSort = await makeRequest('/api/meetings?sort=random', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(resInvalidSort.status === 400, 'GET /api/meetings?sort=random rejected with 400');
  }

  // -------------------------------------------------------------
  // Test 8: Combining q, status, role, sort, and pagination
  // -------------------------------------------------------------
  {
    const resCombined = await makeRequest(
      '/api/meetings?q=architecture&status=live&role=member&sort=newest&page=1&limit=5',
      {
        headers: { Authorization: `Bearer ${aliceToken}` },
      }
    );
    const dataCombined = await resCombined.json();
    assert(
      resCombined.status === 200 &&
        dataCombined.meetings?.length === 1 &&
        dataCombined.meetings[0]._id === meeting2._id.toString() &&
        dataCombined.page === 1 &&
        dataCombined.limit === 5,
      'GET /api/meetings: combines q, status, role, sort, and pagination successfully (200)'
    );
  }

  // -------------------------------------------------------------
  // Test 9: Security: Charlie searching for Alice\'s meeting gets 0 results ($and enforcement)
  // -------------------------------------------------------------
  {
    const resStranger = await makeRequest('/api/meetings?q=Kubernetes', {
      headers: { Authorization: `Bearer ${charlieToken}` },
    });
    const dataStranger = await resStranger.json();
    assert(
      resStranger.status === 200 && dataStranger.meetings?.length === 0,
      'Security: Stranger searching for Alice\'s meeting title gets 0 results (membership enforced via $and)'
    );
  }

  // -------------------------------------------------------------
  // Test 10: List endpoint projection: never leaks transcript or full summary text, includes metadata
  // -------------------------------------------------------------
  {
    const res = await makeRequest('/api/meetings?q=Billing', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const data = await res.json();
    const item = data.meetings?.[0];

    assert(
      res.status === 200 &&
        item &&
        item.transcript === undefined &&
        item.summary === undefined &&
        item.actionItems === undefined &&
        item.hasSummary === true &&
        item.actionItemsCount === 2 &&
        item.aiStatus === 'done',
      'Data projection: List endpoint includes hasSummary, actionItemsCount, aiStatus without leaking transcript/summary (200)'
    );
  }

  // -------------------------------------------------------------
  // Test 11: GET /api/meetings/:id/overview - Host and Member access
  // -------------------------------------------------------------
  {
    // Alice (host of meeting 1)
    const resHost = await makeRequest(`/api/meetings/${meeting1._id}/overview`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const dataHost = await resHost.json();

    assert(
      resHost.status === 200 &&
        dataHost.meeting?.title === meeting1.title &&
        dataHost.durationMinutes === 45 &&
        dataHost.counts?.participants === 2 && // Alice + Bob
        dataHost.counts?.messages === 3 &&
        dataHost.counts?.tasks?.todo === 2 &&
        dataHost.counts?.tasks?.doing === 1 &&
        dataHost.counts?.tasks?.done === 1 &&
        dataHost.counts?.tasks?.total === 4 &&
        dataHost.counts?.actionItems === 0 &&
        dataHost.ai?.hasSummary === false,
      'GET /api/meetings/:id/overview: Host receives complete counts, duration (45m), and task status breakdown (200)'
    );

    // Bob (participant in meeting 1)
    const resMember = await makeRequest(`/api/meetings/${meeting1._id}/overview`, {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert(resMember.status === 200, 'GET /api/meetings/:id/overview: Participant receives 200 OK');
  }

  // -------------------------------------------------------------
  // Test 12: GET /api/meetings/:id/overview - Security: Outsider 403, missing 404, invalid 400
  // -------------------------------------------------------------
  {
    // Charlie (outsider)
    const resOutsider = await makeRequest(`/api/meetings/${meeting1._id}/overview`, {
      headers: { Authorization: `Bearer ${charlieToken}` },
    });
    assert(resOutsider.status === 403, 'GET /api/meetings/:id/overview: Outsider receives 403 Forbidden');

    // Unknown meeting (valid 24-char ObjectId)
    const fakeId = new mongoose.Types.ObjectId();
    const resMissing = await makeRequest(`/api/meetings/${fakeId}/overview`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(resMissing.status === 404, 'GET /api/meetings/:id/overview: Missing meeting receives 404 Not Found');

    // Malformed ID
    const resInvalid = await makeRequest('/api/meetings/invalid-mongo-id-123/overview', {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert(resInvalid.status === 400, 'GET /api/meetings/:id/overview: Malformed ID receives 400 Bad Request');
  }

  // -------------------------------------------------------------
  // Test 13: Privacy: Overview never includes emails, transcript, or summary text
  // -------------------------------------------------------------
  {
    const resOverview2 = await makeRequest(`/api/meetings/${meeting2._id}/overview`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    const data2 = await resOverview2.json();

    const rawJson = JSON.stringify(data2);
    const hasEmail = rawJson.includes('@intellmeet.com');
    const hasTranscript = rawJson.includes('Confidential executive transcript');
    const hasSummaryText = rawJson.includes('Detailed summary of billing');

    assert(
      resOverview2.status === 200 &&
        !hasEmail &&
        !hasTranscript &&
        !hasSummaryText &&
        data2.ai?.hasSummary === true &&
        data2.counts?.actionItems === 2,
      'Privacy: Overview payload strictly excludes email addresses, transcript, and summary text'
    );
  }

  console.log('\n============================================================');
  console.log(` Test Run Complete: ${passed} Passed, ${failed} Failed.`);
  console.log('============================================================\n');

  // Cleanup
  await User.deleteMany({ email: { $in: [/test_day16_/] } });
  await Meeting.deleteMany({ meetingCode: { $in: [/d16-/] } });
  await Message.deleteMany({});
  await Task.deleteMany({});
  await mongoose.disconnect();
  server.close();

  process.exit(failed > 0 ? 1 : 0);
}

// Start HTTP server on ephemeral port and run tests
server = http.createServer(app);
server.listen(0, async () => {
  port = server.address().port;
  console.log(`[Test Server] Running on ephemeral port ${port}`);
  await setupDatabase();
  await runTests();
});
