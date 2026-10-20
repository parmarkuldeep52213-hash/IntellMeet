import mongoose from 'mongoose';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config();

// Safety Guard: Refuse to execute unless explicitly commanded
const isForced = process.argv.includes('--force') || process.env.ALLOW_DEMO_SEED === 'true';
const isReset = process.argv.includes('--reset');

if (!isForced) {
  console.error('\n============================================================');
  console.error(' [GUARD] Refusing to seed demo data without explicit authorization.');
  console.error('============================================================');
  console.error('To run this script, set ALLOW_DEMO_SEED=true or pass --force:');
  console.error('  ALLOW_DEMO_SEED=true node backend/scripts/seed-demo.js');
  console.error('To wipe previous demo data and re-seed, add --reset:');
  console.error('  ALLOW_DEMO_SEED=true node backend/scripts/seed-demo.js --reset\n');
  process.exit(1);
}

const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) {
  console.error('\n[ERROR] MONGO_URI is not set. Please supply the database connection string.');
  process.exit(1);
}

// Schemas
import User from '../src/models/User.js';
import Meeting from '../src/models/Meeting.js';
import Message from '../src/models/Message.js';
import Task from '../src/models/Task.js';

async function seed() {
  console.log('\n[Seed Demo] Connecting to MongoDB...');
  await mongoose.connect(MONGO_URI);
  console.log('[Seed Demo] Connected successfully.');

  const DEMO_HOST_EMAIL = 'demo.host@intellmeet.dev';
  const DEMO_MEMBER_EMAIL = 'demo.member@intellmeet.dev';
  const DEMO_PASSWORD = 'DemoPassword123!';

  if (isReset) {
    console.log('[Seed Demo] Reset mode enabled. Cleaning up existing demo data...');
    const existingUsers = await User.find({
      email: { $in: [DEMO_HOST_EMAIL, DEMO_MEMBER_EMAIL] },
    });
    const userIds = existingUsers.map((u) => u._id);

    const demoMeetings = await Meeting.find({
      $or: [{ meetingCode: 'prd-plan-demo' }, { host: { $in: userIds } }],
    });
    const meetingIds = demoMeetings.map((m) => m._id);

    await Promise.all([
      Task.deleteMany({ meeting: { $in: meetingIds } }),
      Message.deleteMany({ meeting: { $in: meetingIds } }),
      Meeting.deleteMany({ _id: { $in: meetingIds } }),
      User.deleteMany({ _id: { $in: userIds } }),
    ]);
    console.log('[Seed Demo] Previous demo records deleted cleanly.');
  }

  // 1. Create or Find Host User
  let host = await User.findOne({ email: DEMO_HOST_EMAIL });
  if (!host) {
    const hashedPassword = await bcrypt.hash(DEMO_PASSWORD, 10);
    host = await User.create({
      name: 'Alex Demo (Host)',
      email: DEMO_HOST_EMAIL,
      password: hashedPassword,
      role: 'member',
    });
    console.log(`[Seed Demo] Created Demo Host: ${DEMO_HOST_EMAIL}`);
  } else {
    console.log(`[Seed Demo] Demo Host already exists: ${DEMO_HOST_EMAIL}`);
  }

  // 2. Create or Find Member User
  let member = await User.findOne({ email: DEMO_MEMBER_EMAIL });
  if (!member) {
    const hashedPassword = await bcrypt.hash(DEMO_PASSWORD, 10);
    member = await User.create({
      name: 'Taylor Demo (Member)',
      email: DEMO_MEMBER_EMAIL,
      password: hashedPassword,
      role: 'member',
    });
    console.log(`[Seed Demo] Created Demo Member: ${DEMO_MEMBER_EMAIL}`);
  } else {
    console.log(`[Seed Demo] Demo Member already exists: ${DEMO_MEMBER_EMAIL}`);
  }

  // 3. Create or Update Ended Sample Meeting
  let meeting = await Meeting.findOne({ meetingCode: 'prd-plan-demo' });
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
  const threeHoursAgo = new Date(Date.now() - 3 * 60 * 60 * 1000);

  const sampleTranscript = `Alex Demo: Welcome everyone to our Q3 AI Roadmap Planning meeting. Today we want to review our real-time video architecture and prioritize our Kanban sprint backlog.
Taylor Demo: Thanks Alex. I reviewed the WebRTC telemetry. On mobile data networks and strict enterprise Wi-Fi, peer-to-peer connections occasionally stall without a TURN relay server. We must ensure our fallback ICE servers are production ready.
Alex Demo: Agreed. I will configure the TURN relay fallback on Render before our public release.
Taylor Demo: What about the Gemini token latency on meeting summaries?
Alex Demo: Gemini 2.5 Flash responds in about 12-15 seconds for structured JSON, which is well within our 45-second timeout window. Let's benchmark it in staging.
Taylor Demo: Great. I'll also finish the TanStack Query cursor pagination refactor for the chat transcript tab so older messages load without scroll jumps.
Alex Demo: Perfect. Let's make sure our production deployment to Vercel and Render is deployed and verified with least-privilege security settings. Thanks everyone!`;

  const sampleActionItems = [
    {
      text: 'Configure WebRTC TURN relay server fallback for symmetric NAT networks',
      assigneeName: 'Alex Demo (Host)',
      assignee: host._id,
      priority: 'high',
    },
    {
      text: 'Benchmark Gemini 2.5 Flash token latency and cost under staging traffic',
      assigneeName: 'Alex Demo (Host)',
      assignee: host._id,
      priority: 'medium',
    },
    {
      text: 'Finalize TanStack Query v5 cursor pagination and stable scroll restoration',
      assigneeName: 'Taylor Demo (Member)',
      assignee: member._id,
      priority: 'high',
    },
    {
      text: 'Deploy IntellMeet backend to Render and frontend to Vercel with HTTPS',
      assigneeName: 'Taylor Demo (Member)',
      assignee: member._id,
      priority: 'medium',
    },
  ];

  if (!meeting) {
    meeting = await Meeting.create({
      title: 'Q3 AI Product Roadmap & Architecture Review',
      description: 'Retrospective on WebRTC mesh signaling, Gemini 2.5 Flash summarization, and Kanban task management.',
      meetingCode: 'prd-plan-demo',
      host: host._id,
      participants: [member._id],
      status: 'ended',
      startedAt: threeHoursAgo,
      endedAt: twoHoursAgo,
      transcript: sampleTranscript,
      transcriptUpdatedAt: twoHoursAgo,
      transcriptSource: 'paste',
      aiStatus: 'done',
      summary: {
        text: 'The team conducted a comprehensive architecture review covering WebRTC mesh connection reliability across mobile networks, Gemini 2.5 Flash latency benchmarks, and production deployment across Render and Vercel.',
        keyPoints: [
          'WebRTC connections require TURN relay fallbacks for symmetric NAT and cellular networks.',
          'Gemini 2.5 Flash delivers structured takeaways within a 15-second latency window.',
          'TanStack Query v5 infinite cursor pagination eliminates UI scroll jumping.',
          'Render Web Service and Vercel deployments require exact CORS origin matching.',
        ],
        decisions: [
          'Approved Metered.ca as the ephemeral TURN provider for production WebRTC relays.',
          'Standardized all API client timeouts to 20 seconds while extending summary generation to 75 seconds.',
          'Enforced least-privilege database user role and IP access controls on MongoDB Atlas.',
        ],
        generatedAt: twoHoursAgo,
        provider: 'mock',
        model: 'intellmeet-demo-v1',
      },
      actionItems: sampleActionItems,
    });
    console.log(`[Seed Demo] Created sample ended meeting: "${meeting.title}" (Code: prd-plan-demo)`);
  } else {
    console.log(`[Seed Demo] Meeting prd-plan-demo already exists.`);
  }

  // 4. Seed Chat Messages
  const existingMsgCount = await Message.countDocuments({ meeting: meeting._id });
  if (existingMsgCount === 0) {
    const messages = [
      { meeting: meeting._id, sender: host._id, text: 'Hello everyone! Let us review the Q3 deliverables.', createdAt: new Date(threeHoursAgo.getTime() + 2 * 60000) },
      { meeting: meeting._id, sender: member._id, text: 'Glad to be here. Audio and video quality look great.', createdAt: new Date(threeHoursAgo.getTime() + 4 * 60000) },
      { meeting: meeting._id, sender: host._id, text: 'I shared the architecture diagram in the meeting details tab.', createdAt: new Date(threeHoursAgo.getTime() + 10 * 60000) },
      { meeting: meeting._id, sender: member._id, text: 'Confirmed! The Kanban tasks are also updated for this sprint.', createdAt: new Date(threeHoursAgo.getTime() + 15 * 60000) },
      { meeting: meeting._id, sender: host._id, text: 'All action items have been captured and saved. Great session!', createdAt: new Date(threeHoursAgo.getTime() + 55 * 60000) },
    ];
    await Message.insertMany(messages);
    console.log(`[Seed Demo] Seeded 5 chat messages.`);
  }

  // 5. Seed Kanban Tasks
  const existingTaskCount = await Task.countDocuments({ meeting: meeting._id });
  if (existingTaskCount === 0) {
    const tasks = [
      {
        meeting: meeting._id,
        title: 'Configure WebRTC TURN relay server fallback',
        description: 'Provide fallback relay capabilities for restrictive mobile data networks and campus firewalls.',
        status: 'todo',
        priority: 'high',
        assignee: host._id,
        createdBy: host._id,
        source: 'ai',
        order: 0,
      },
      {
        meeting: meeting._id,
        title: 'Benchmark Gemini 2.5 Flash token latency',
        description: 'Test structured JSON output generation across 50 simulated transcripts.',
        status: 'todo',
        priority: 'medium',
        assignee: host._id,
        createdBy: host._id,
        source: 'manual',
        order: 1,
      },
      {
        meeting: meeting._id,
        title: 'Refactor cursor chat pagination with TanStack Query v5',
        description: 'Ensure stable scroll position when older messages are prepended to the chat container.',
        status: 'doing',
        priority: 'high',
        assignee: member._id,
        createdBy: host._id,
        source: 'ai',
        order: 0,
      },
      {
        meeting: meeting._id,
        title: 'Deploy IntellMeet backend to Render and frontend to Vercel',
        description: 'Configure environment variables, CORS exact-matching, and SPA rewrites for production.',
        status: 'done',
        priority: 'medium',
        assignee: member._id,
        createdBy: host._id,
        source: 'ai',
        order: 0,
      },
    ];
    await Task.insertMany(tasks);
    console.log(`[Seed Demo] Seeded 4 Kanban tasks across todo, doing, and done columns.`);
  }

  console.log('\n============================================================');
  console.log(' [SUCCESS] Demo Data Setup Complete!');
  console.log('============================================================');
  console.log('Host Account:    ', DEMO_HOST_EMAIL);
  console.log('Member Account:  ', DEMO_MEMBER_EMAIL);
  console.log('Password:        ', DEMO_PASSWORD);
  console.log('Sample Meeting:  ', 'prd-plan-demo');
  console.log('Meeting URL:     ', `/meetings/${meeting._id}/details`);
  console.log('============================================================\n');

  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error('\n[Seed Demo Fatal Error]:', err);
  process.exit(1);
});
