import mongoose from 'mongoose';
import Meeting from '../models/Meeting.js';
import Message from '../models/Message.js';
import Task from '../models/Task.js';
import asyncHandler from '../utils/asyncHandler.js';
import HttpError from '../utils/httpError.js';
import { generateUniqueMeetingCode } from '../utils/codeGenerator.js';
import { findMeetingOr404, isHost, isMember } from '../utils/meetingAccess.js';
import { summarizeMeeting } from '../services/ai/index.js';
import { matchActionItemAssignees, getMeetingMembersList } from '../utils/assigneeMatcher.js';

/**
 * @route   POST /api/meetings
 * @desc    Create a new meeting (authenticated user becomes host)
 * @access  Private
 */
export const createMeeting = asyncHandler(async (req, res) => {
  const { title, description, scheduledAt } = req.body;

  if (!title) {
    throw new HttpError('Meeting title is required', 400);
  }

  // Generate a random, human-readable, collision-free meeting code
  const meetingCode = await generateUniqueMeetingCode(Meeting);

  // Enforce host from authenticated token (prevents mass-assignment / spoofing)
  const meeting = await Meeting.create({
    title,
    description,
    scheduledAt: scheduledAt || Date.now(),
    host: req.user._id,
    meetingCode,
    participants: [],
  });

  await meeting.populate('host', 'name email avatar');

  res.status(201).json({ meeting });
});

/**
 * @route   GET /api/meetings
 * @desc    List all meetings where user is host or participant (with pagination & status filter)
 * @access  Private
 */
/**
 * Helper to escape regex special characters to prevent user-controlled ReDoS
 * or unexpected regex pattern interpretation.
 */
const escapeRegex = (str) => {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

/**
 * @route   GET /api/meetings
 * @desc    List all meetings with search, role filter, status filter, sort, and pagination
 * @access  Private
 */
export const getMyMeetings = asyncHandler(async (req, res) => {
  // 1. Pagination parameters validation
  let page = 1;
  if (typeof req.query.page !== 'undefined') {
    const parsedPage = Number(req.query.page);
    if (!Number.isInteger(parsedPage) || parsedPage < 1) {
      throw new HttpError('Invalid page parameter. Must be a positive integer', 400);
    }
    page = parsedPage;
  }

  let limit = 10;
  if (typeof req.query.limit !== 'undefined') {
    const parsedLimit = Number(req.query.limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 50) {
      throw new HttpError('Invalid limit parameter. Must be an integer between 1 and 50', 400);
    }
    limit = parsedLimit;
  }
  const skip = (page - 1) * limit;

  // 2. Role filter validation & base membership enforcement
  // SECURITY: By default or with role constraints, a user can only ever see
  // meetings they host or belong to as a participant.
  let membershipCondition;
  if (typeof req.query.role !== 'undefined') {
    if (typeof req.query.role !== 'string' || !['host', 'member'].includes(req.query.role)) {
      throw new HttpError('Invalid role filter. Allowed values: host, member', 400);
    }
    if (req.query.role === 'host') {
      membershipCondition = { host: req.user._id };
    } else {
      membershipCondition = {
        participants: req.user._id,
        host: { $ne: req.user._id },
      };
    }
  } else {
    membershipCondition = {
      $or: [{ host: req.user._id }, { participants: req.user._id }],
    };
  }

  // 3. Status filter validation
  let statusCondition = null;
  if (typeof req.query.status !== 'undefined') {
    if (
      typeof req.query.status !== 'string' ||
      !['scheduled', 'live', 'ended'].includes(req.query.status)
    ) {
      throw new HttpError(
        'Invalid status filter. Allowed values: scheduled, live, ended',
        400
      );
    }
    statusCondition = { status: req.query.status };
  }

  // 4. Search query (q) validation & regex escaping
  let searchCondition = null;
  if (typeof req.query.q !== 'undefined') {
    if (typeof req.query.q !== 'string') {
      throw new HttpError('Search query must be a string', 400);
    }
    const trimmedQ = req.query.q.trim();
    if (trimmedQ.length < 1 || trimmedQ.length > 100) {
      throw new HttpError('Search query must be between 1 and 100 characters', 400);
    }
    const escapedQ = escapeRegex(trimmedQ);
    searchCondition = {
      $or: [
        { title: { $regex: escapedQ, $options: 'i' } },
        { description: { $regex: escapedQ, $options: 'i' } },
        { meetingCode: { $regex: escapedQ, $options: 'i' } },
      ],
    };
  }

  // 5. Sort validation (default: newest, with _id as stable tie-breaker)
  let sortOrder = { createdAt: -1, _id: -1 };
  if (typeof req.query.sort !== 'undefined') {
    if (
      typeof req.query.sort !== 'string' ||
      !['newest', 'oldest'].includes(req.query.sort)
    ) {
      throw new HttpError('Invalid sort option. Allowed values: newest, oldest', 400);
    }
    sortOrder = req.query.sort === 'oldest' ? { createdAt: 1, _id: 1 } : { createdAt: -1, _id: -1 };
  }

  // CRITICAL SECURITY RULE:
  // Membership condition is ALWAYS combined via $and with search & status.
  // Search conditions must NEVER replace the user's membership condition,
  // preventing users from enumerating other users' meetings across the database.
  const andConditions = [membershipCondition];
  if (statusCondition) {
    andConditions.push(statusCondition);
  }
  if (searchCondition) {
    andConditions.push(searchCondition);
  }
  const filter = andConditions.length === 1 ? andConditions[0] : { $and: andConditions };

  // 6. Database query with safe field exclusion
  // Exclude raw transcript, full summary text, key points, decisions, and action item text.
  // Only retrieve summary.generatedAt and actionItems._id to calculate counts/flags.
  const [meetings, total] = await Promise.all([
    Meeting.find(filter)
      .sort(sortOrder)
      .skip(skip)
      .limit(limit)
      .select(
        '-transcript -summary.text -summary.keyPoints -summary.decisions -actionItems.text -actionItems.assigneeName'
      )
      .populate('host', 'name email avatar')
      .populate('participants', 'name email avatar'),
    Meeting.countDocuments(filter),
  ]);

  // Transform items to expose lightweight metadata: hasSummary, actionItemsCount, aiStatus
  const formattedMeetings = meetings.map((m) => {
    const obj = m.toObject();
    const hasSummary = Boolean(obj.summary?.generatedAt);
    const actionItemsCount = Array.isArray(obj.actionItems) ? obj.actionItems.length : 0;
    delete obj.summary;
    delete obj.actionItems;
    delete obj.transcript;

    return {
      ...obj,
      hasSummary,
      actionItemsCount,
      aiStatus: obj.aiStatus || 'idle',
    };
  });

  res.status(200).json({
    meetings: formattedMeetings,
    page,
    limit,
    total,
    pages: Math.ceil(total / limit),
    totalPages: Math.ceil(total / limit),
  });
});

/**
 * @route   GET /api/meetings/:id/overview
 * @desc    Get aggregated post-meeting overview (counts, status, AI metadata, duration)
 * @access  Private (Meeting members only)
 */
export const getMeetingOverview = asyncHandler(async (req, res) => {
  const meetingId = req.params.id;

  // Validate ObjectId syntax
  if (!meetingId || !mongoose.isValidObjectId(meetingId)) {
    throw new HttpError('Invalid meeting id', 400);
  }

  // Fetch meeting and populate host and participants (name and avatar only, NO emails)
  const meeting = await Meeting.findById(meetingId)
    .populate('host', 'name avatar')
    .populate('participants', 'name avatar');

  if (!meeting) {
    throw new HttpError('Meeting not found', 404);
  }

  // Enforce membership (403 for non-members)
  if (!isMember(meeting, req.user._id)) {
    throw new HttpError('Forbidden: You are not authorized to view this meeting overview', 403);
  }

  // Calculate duration in minutes if both startedAt and endedAt exist
  let durationMinutes = null;
  if (meeting.startedAt && meeting.endedAt) {
    const diffMs = new Date(meeting.endedAt).getTime() - new Date(meeting.startedAt).getTime();
    durationMinutes = Math.max(0, Math.round(diffMs / (1000 * 60)));
  }

  // Execute count queries in parallel via Promise.all
  const [messagesCount, taskStats] = await Promise.all([
    Message.countDocuments({ meeting: meeting._id }),
    Task.aggregate([
      { $match: { meeting: meeting._id } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
  ]);

  // Aggregate tasks breakdown
  const tasksBreakdown = { todo: 0, doing: 0, done: 0, total: 0 };
  taskStats.forEach((group) => {
    if (group._id in tasksBreakdown) {
      tasksBreakdown[group._id] = group.count;
    }
    tasksBreakdown.total += group.count;
  });

  // Calculate distinct participant count (host included)
  const hostIdStr = meeting.host?._id ? meeting.host._id.toString() : '';
  const participantIds = (meeting.participants || []).map((p) =>
    p?._id ? p._id.toString() : p.toString()
  );
  const distinctMemberIds = new Set([hostIdStr, ...participantIds].filter(Boolean));
  const participantsCount = distinctMemberIds.size || 1;

  res.status(200).json({
    meeting: {
      _id: meeting._id,
      title: meeting.title,
      description: meeting.description || '',
      status: meeting.status,
      host: {
        _id: meeting.host?._id,
        name: meeting.host?.name || 'Unknown',
        avatar: meeting.host?.avatar || null,
      },
      participants: (meeting.participants || []).map((p) => ({
        _id: p._id,
        name: p.name,
        avatar: p.avatar || null,
      })),
      createdAt: meeting.createdAt,
      startedAt: meeting.startedAt || null,
      endedAt: meeting.endedAt || null,
      meetingCode: meeting.meetingCode,
    },
    durationMinutes,
    counts: {
      participants: participantsCount,
      messages: messagesCount,
      tasks: tasksBreakdown,
      actionItems: Array.isArray(meeting.actionItems) ? meeting.actionItems.length : 0,
    },
    ai: {
      aiStatus: meeting.aiStatus || 'idle',
      hasSummary: Boolean(meeting.summary?.generatedAt),
      generatedAt: meeting.summary?.generatedAt || null,
    },
  });
});

/**
 * @route   GET /api/meetings/:id
 * @desc    Get details of a single meeting (host or participant only)
 * @access  Private
 */
export const getMeetingById = asyncHandler(async (req, res) => {
  const meeting = await findMeetingOr404(req.params.id, true);

  if (!isMember(meeting, req.user._id)) {
    throw new HttpError('Not authorized to access this meeting', 403);
  }

  res.status(200).json({ meeting });
});

/**
 * @route   POST /api/meetings/join
 * @desc    Join meeting by meeting code (uses $addToSet to avoid duplicates)
 * @access  Private
 */
export const joinMeeting = asyncHandler(async (req, res) => {
  const { meetingCode } = req.body;

  if (!meetingCode || typeof meetingCode !== 'string') {
    throw new HttpError('Valid meeting code is required', 400);
  }

  const normalizedCode = meetingCode.trim().toLowerCase();
  const meeting = await Meeting.findOne({ meetingCode: normalizedCode });

  if (!meeting) {
    throw new HttpError(`No meeting found with code: ${normalizedCode}`, 404);
  }

  if (meeting.status === 'ended') {
    throw new HttpError('Cannot join an ended meeting', 400);
  }

  const userIsHost = isHost(meeting, req.user._id);

  // If requester is not host, push to participants array atomically
  if (!userIsHost) {
    await Meeting.findByIdAndUpdate(meeting._id, {
      $addToSet: { participants: req.user._id },
    });
  }

  const updatedMeeting = await findMeetingOr404(meeting._id, true);

  res.status(200).json({
    message: userIsHost
      ? 'Host entered meeting room'
      : 'Joined meeting successfully',
    meeting: updatedMeeting,
  });
});

/**
 * @route   PATCH /api/meetings/:id
 * @desc    Update meeting details and lifecycle status (Host only)
 * @access  Private
 */
export const updateMeeting = asyncHandler(async (req, res) => {
  const meeting = await findMeetingOr404(req.params.id);

  // Ownership verification
  if (!isHost(meeting, req.user._id)) {
    throw new HttpError(
      'Forbidden: Only the host can update meeting settings',
      403
    );
  }

  // Whitelist allowable fields to prevent unwanted overwrites
  const allowedFields = ['title', 'description', 'scheduledAt', 'status'];
  const updates = {};

  for (const field of allowedFields) {
    if (req.body[field] !== undefined) {
      updates[field] = req.body[field];
    }
  }

  // Lifecycle transitions for meeting status
  if (updates.status) {
    if (!['scheduled', 'live', 'ended'].includes(updates.status)) {
      throw new HttpError(
        'Invalid status. Allowed values: scheduled, live, ended',
        400
      );
    }

    if (updates.status === 'live' && !meeting.startedAt) {
      updates.startedAt = new Date();
    } else if (updates.status === 'ended') {
      updates.endedAt = new Date();
    }
  }

  Object.assign(meeting, updates);
  await meeting.save();

  // Broadcast meeting:ended to active socket room so peers can disconnect gracefully
  if (updates.status === 'ended') {
    const io = req.app.get('io');
    if (io) {
      io.to(`meeting:${meeting._id}`).emit('meeting:ended', {
        meetingId: meeting._id.toString(),
      });
    }
  }

  await meeting.populate('host', 'name email avatar');
  await meeting.populate('participants', 'name email avatar');

  res.status(200).json({ meeting });
});

/**
 * @route   DELETE /api/meetings/:id
 * @desc    Delete meeting (Host only)
 * @access  Private
 */
export const deleteMeeting = asyncHandler(async (req, res) => {
  const meeting = await findMeetingOr404(req.params.id);

  if (!isHost(meeting, req.user._id)) {
    throw new HttpError(
      'Forbidden: Only the host can delete this meeting',
      403
    );
  }

  // Cascading deletion of meeting, its chat messages, and Kanban tasks
  await Promise.all([
    meeting.deleteOne(),
    Message.deleteMany({ meeting: meeting._id }),
    Task.deleteMany({ meeting: meeting._id }),
  ]);

  res.status(200).json({
    message: 'Meeting and associated chat/tasks deleted successfully',
  });
});

/**
 * @route   GET /api/meetings/:id/messages
 * @desc    Fetch chat history for a meeting (paginated, reverse chronological)
 * @access  Private
 */
export const getMeetingMessages = asyncHandler(async (req, res) => {
  const meeting = await findMeetingOr404(req.params.id);

  if (!isMember(meeting, req.user._id)) {
    throw new HttpError('Not authorized to view messages in this meeting', 403);
  }

  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
  const query = { meeting: meeting._id };

  // Cursor pagination using message ObjectId
  if (req.query.before) {
    query._id = { $lt: req.query.before };
  }

  // Leveraging compound index { meeting: 1, _id: -1 }
  const messages = await Message.find(query)
    .sort({ _id: -1 })
    .limit(limit)
    .populate('sender', 'name email avatar');

  res.status(200).json({
    messages: messages.reverse(), // Client receives in chronological order
    count: messages.length,
    hasMore: messages.length === limit,
  });
});

/**
 * Sanitizes and validates transcript string length and content.
 */
const sanitizeAndValidateTranscript = (rawText) => {
  if (typeof rawText !== 'string') {
    throw new HttpError('Transcript text is required', 400);
  }

  // Normalize Windows/Mac line endings and strip null bytes to prevent injection bugs
  const normalized = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\0/g, '')
    .trim();

  if (normalized.length < 200) {
    throw new HttpError(
      'Transcript is too short. Please provide at least 200 characters for a meaningful summary.',
      400
    );
  }

  if (normalized.length > 100000) {
    throw new HttpError(
      'Transcript exceeds maximum allowed length of 100,000 characters.',
      413
    );
  }

  return normalized;
};

/**
 * Validates MongoDB ObjectId string.
 */
const validateObjectId = (id) => {
  if (!id || !mongoose.isObjectIdOrHexString(id)) {
    throw new HttpError('Invalid meeting ID', 400);
  }
};

/**
 * @route   PUT /api/meetings/:id/transcript
 * @desc    Paste or update meeting transcript (Host only)
 * @access  Private
 */
export const updateTranscript = asyncHandler(async (req, res) => {
  validateObjectId(req.params.id);
  const meeting = await findMeetingOr404(req.params.id);

  if (!isHost(meeting, req.user._id)) {
    throw new HttpError('Forbidden: Only the host can update the meeting transcript', 403);
  }

  const cleanText = sanitizeAndValidateTranscript(req.body?.text);

  // Preserve existing summary when transcript is edited
  meeting.transcript = cleanText;
  meeting.transcriptUpdatedAt = new Date();
  meeting.transcriptSource = 'paste';
  await meeting.save();

  res.status(200).json({
    message: 'Transcript saved successfully',
    transcriptUpdatedAt: meeting.transcriptUpdatedAt,
    transcriptSource: 'paste',
    charCount: cleanText.length,
  });
});

/**
 * @route   POST /api/meetings/:id/transcript/upload
 * @desc    Upload transcript as .txt file up to 1 MB (Host only)
 * @access  Private
 */
export const uploadTranscriptFile = asyncHandler(async (req, res) => {
  validateObjectId(req.params.id);
  const meeting = await findMeetingOr404(req.params.id);

  if (!isHost(meeting, req.user._id)) {
    throw new HttpError('Forbidden: Only the host can upload a transcript file', 403);
  }

  if (!req.file || !req.file.buffer) {
    throw new HttpError('Please upload a plain text (.txt) file in the "file" field', 400);
  }

  const fileContent = req.file.buffer.toString('utf-8');
  const cleanText = sanitizeAndValidateTranscript(fileContent);

  meeting.transcript = cleanText;
  meeting.transcriptUpdatedAt = new Date();
  meeting.transcriptSource = 'upload';
  await meeting.save();

  res.status(200).json({
    message: 'Transcript uploaded successfully',
    transcriptUpdatedAt: meeting.transcriptUpdatedAt,
    transcriptSource: 'upload',
    charCount: cleanText.length,
  });
});

/**
 * @route   GET /api/meetings/:id/transcript
 * @desc    Fetch raw transcript content (Host only)
 * @access  Private
 */
export const getTranscript = asyncHandler(async (req, res) => {
  validateObjectId(req.params.id);

  // Explicitly include select: false transcript field
  const meeting = await Meeting.findById(req.params.id).select('+transcript');
  if (!meeting) {
    throw new HttpError('Meeting not found', 404);
  }

  if (!isHost(meeting, req.user._id)) {
    throw new HttpError('Forbidden: Only the host can view the raw transcript', 403);
  }

  res.status(200).json({
    text: meeting.transcript || '',
    updatedAt: meeting.transcriptUpdatedAt || null,
    source: meeting.transcriptSource || null,
  });
});

/**
 * @route   POST /api/meetings/:id/summary
 * @desc    Generate AI summary and action items from saved transcript (Host only)
 * @access  Private
 */
export const generateMeetingSummary = asyncHandler(async (req, res) => {
  validateObjectId(req.params.id);

  const meeting = await Meeting.findById(req.params.id)
    .select('+transcript')
    .populate('host', 'name email avatar')
    .populate('participants', 'name email avatar');

  if (!meeting) {
    throw new HttpError('Meeting not found', 404);
  }

  if (!isHost(meeting, req.user._id)) {
    throw new HttpError('Forbidden: Only the host can generate meeting summaries', 403);
  }

  if (meeting.status === 'scheduled') {
    throw new HttpError(
      'Cannot generate summary for a scheduled meeting that has not started yet',
      400
    );
  }

  if (!meeting.transcript || meeting.transcript.trim().length < 200) {
    throw new HttpError(
      'Add a transcript first before generating a summary (minimum 200 characters required)',
      400
    );
  }

  // Atomic lock: Move to "processing" only if not currently processing or if previous job is stale (>3 min)
  const threeMinutesAgo = new Date(Date.now() - 3 * 60 * 1000);

  const lockedMeeting = await Meeting.findOneAndUpdate(
    {
      _id: meeting._id,
      status: { $ne: 'scheduled' },
      $or: [
        { aiStatus: { $ne: 'processing' } },
        { aiStartedAt: { $lt: threeMinutesAgo } },
      ],
    },
    {
      $set: {
        aiStatus: 'processing',
        aiStartedAt: new Date(),
      },
    },
    { new: true }
  );

  if (!lockedMeeting) {
    throw new HttpError(
      'Summary generation is already in progress for this meeting. Please wait for the current run to complete.',
      409
    );
  }

  let generationError = null;
  let aiOutput = null;

  try {
    const participantNames = getMeetingMembersList(meeting)
      .map((m) => m.name)
      .filter(Boolean);

    aiOutput = await summarizeMeeting({
      transcript: meeting.transcript,
      participantNames,
      meetingTitle: meeting.title,
    });
  } catch (err) {
    generationError = err;
  }

  if (generationError) {
    // Keep previous summary on failure, record short error message, release lock
    const shortError = generationError.message
      ? generationError.message.slice(0, 300)
      : 'AI summarization failed';

    await Meeting.findByIdAndUpdate(meeting._id, {
      $set: {
        aiStatus: 'failed',
        aiError: shortError,
      },
    });

    throw generationError;
  }

  // Match AI action items against meeting host and participants
  const matchedActionItems = matchActionItemAssignees(aiOutput.actionItems, meeting);

  const updatedMeeting = await Meeting.findByIdAndUpdate(
    meeting._id,
    {
      $set: {
        summary: aiOutput.summary,
        actionItems: matchedActionItems,
        aiStatus: 'done',
        aiError: null,
      },
    },
    { new: true }
  );

  // Notify real-time meeting room participants that summary is ready (metadata only)
  const io = req.app.get('io');
  if (io) {
    io.to(`meeting:${meeting._id}`).emit('summary:ready', {
      meetingId: meeting._id.toString(),
    });
  }

  res.status(200).json({
    summary: updatedMeeting.summary,
    actionItems: updatedMeeting.actionItems,
    aiStatus: 'done',
  });
});

/**
 * @route   GET /api/meetings/:id/summary
 * @desc    Retrieve meeting summary and action items (Any meeting participant/host)
 * @access  Private
 */
export const getMeetingSummary = asyncHandler(async (req, res) => {
  validateObjectId(req.params.id);
  const meeting = await findMeetingOr404(req.params.id);

  if (!isMember(meeting, req.user._id)) {
    throw new HttpError('Forbidden: Only meeting participants can view the summary', 403);
  }

  // Populate assignee info on action items for display in client UI
  await meeting.populate('actionItems.assignee', 'name email avatar');

  res.status(200).json({
    summary: meeting.summary || null,
    actionItems: meeting.actionItems || [],
    aiStatus: meeting.aiStatus || 'idle',
    aiError: meeting.aiError || null,
    transcriptUpdatedAt: meeting.transcriptUpdatedAt || null,
  });
});
