import mongoose from 'mongoose';
import Task from '../models/Task.js';
import asyncHandler from '../utils/asyncHandler.js';
import HttpError from '../utils/httpError.js';
import { findMeetingOr404, isHost, isMember } from '../utils/meetingAccess.js';

/**
 * @route   POST /api/meetings/:id/tasks
 * @desc    Create a new Kanban task for a meeting (Meeting members only)
 * @access  Private
 */
export const createTask = asyncHandler(async (req, res) => {
  const meetingId = req.params.id;

  if (!mongoose.isObjectIdOrHexString(meetingId)) {
    throw new HttpError('Invalid meeting ID format', 400);
  }

  const meeting = await findMeetingOr404(meetingId, true);

  // Security check: Only meeting participants or host can create tasks
  if (!isMember(meeting, req.user._id)) {
    throw new HttpError(
      'Forbidden: You must be a member of this meeting to create tasks',
      403
    );
  }

  const { title, description, status, priority, assignee, dueDate } = req.body;

  if (!title || typeof title !== 'string' || !title.trim()) {
    throw new HttpError('Task title is required and must be a string', 400);
  }

  if (title.trim().length > 150) {
    throw new HttpError('Task title cannot exceed 150 characters', 400);
  }

  if (description !== undefined && typeof description !== 'string') {
    throw new HttpError('Task description must be a string', 400);
  }

  const taskStatus = status || 'todo';
  if (!['todo', 'doing', 'done'].includes(taskStatus)) {
    throw new HttpError('Invalid task status. Allowed: todo, doing, done', 400);
  }

  const taskPriority = priority || 'medium';
  if (!['low', 'medium', 'high'].includes(taskPriority)) {
    throw new HttpError(
      'Invalid task priority. Allowed: low, medium, high',
      400
    );
  }

  // Validate assignee is a member of the meeting if assigned
  let verifiedAssignee = null;
  if (assignee) {
    if (!mongoose.isObjectIdOrHexString(assignee)) {
      throw new HttpError('Invalid assignee user ID', 400);
    }
    if (!isMember(meeting, assignee)) {
      throw new HttpError(
        'Assignee must be a participating member or host of this meeting',
        400
      );
    }
    verifiedAssignee = assignee;
  }

  // Validate dueDate
  let parsedDueDate = null;
  if (dueDate) {
    parsedDueDate = new Date(dueDate);
    if (isNaN(parsedDueDate.getTime())) {
      throw new HttpError(
        'Invalid dueDate format. Please provide a valid ISO date',
        400
      );
    }
  }

  // Calculate order: position at the end of the specified column
  const lastTask = await Task.findOne({
    meeting: meeting._id,
    status: taskStatus,
  }).sort({
    order: -1,
  });
  const order = lastTask ? lastTask.order + 1 : 0;

  // Enforce createdBy and meeting from verified context (prevents spoofing)
  const task = await Task.create({
    meeting: meeting._id,
    title: title.trim(),
    description: description ? description.trim() : '',
    status: taskStatus,
    priority: taskPriority,
    assignee: verifiedAssignee,
    createdBy: req.user._id,
    dueDate: parsedDueDate,
    order,
    source: 'manual',
  });

  await task.populate('assignee', 'name email avatar');
  await task.populate('createdBy', 'name email avatar');

  res.status(201).json({ task });
});

/**
 * @route   GET /api/meetings/:id/tasks
 * @desc    Get Kanban board tasks for a meeting grouped by status column
 * @access  Private
 */
export const getMeetingTasks = asyncHandler(async (req, res) => {
  const meetingId = req.params.id;

  if (!mongoose.isObjectIdOrHexString(meetingId)) {
    throw new HttpError('Invalid meeting ID format', 400);
  }

  const meeting = await findMeetingOr404(meetingId, true);

  if (!isMember(meeting, req.user._id)) {
    throw new HttpError(
      'Forbidden: Not authorized to view tasks for this meeting',
      403
    );
  }

  const tasks = await Task.find({ meeting: meeting._id })
    .sort({ order: 1, createdAt: 1 })
    .populate('assignee', 'name email avatar')
    .populate('createdBy', 'name email avatar');

  // Group into Kanban columns
  const board = {
    todo: [],
    doing: [],
    done: [],
  };

  for (const task of tasks) {
    if (board[task.status]) {
      board[task.status].push(task);
    }
  }

  res.status(200).json({
    tasks: board,
    total: tasks.length,
  });
});

/**
 * @route   GET /api/tasks/mine
 * @desc    Get tasks assigned to the authenticated user across meetings
 * @access  Private
 */
export const getMyTasks = asyncHandler(async (req, res) => {
  const filter = { assignee: req.user._id };

  // Guard against NoSQL injection in query parameters
  if (req.query.status) {
    if (
      typeof req.query.status !== 'string' ||
      !['todo', 'doing', 'done'].includes(req.query.status)
    ) {
      throw new HttpError(
        'Invalid status filter. Allowed: todo, doing, done',
        400
      );
    }
    filter.status = req.query.status;
  }

  const tasks = await Task.find(filter)
    .sort({ dueDate: 1, createdAt: -1 })
    .populate('meeting', 'title meetingCode status')
    .populate('createdBy', 'name email avatar');

  res.status(200).json({
    tasks,
    count: tasks.length,
  });
});

/**
 * @route   PATCH /api/tasks/:id
 * @desc    Update task details, re-assign, or move between Kanban columns
 * @access  Private (Host, Creator, or Assignee only)
 */
export const updateTask = asyncHandler(async (req, res) => {
  const taskId = req.params.id;

  if (!mongoose.isObjectIdOrHexString(taskId)) {
    throw new HttpError('Invalid task ID format', 400);
  }

  const task = await Task.findById(taskId);
  if (!task) {
    throw new HttpError('Task not found', 404);
  }

  const meeting = await findMeetingOr404(task.meeting, true);

  // Authorization check: Only meeting host, creator, or assignee can update
  const isMeetingHost = isHost(meeting, req.user._id);
  const isCreator = task.createdBy.toString() === req.user._id.toString();
  const isAssignee = task.assignee?.toString() === req.user._id.toString();

  if (!isMeetingHost && !isCreator && !isAssignee) {
    throw new HttpError('Forbidden: Not authorized to update this task', 403);
  }

  if (req.body.title !== undefined) {
    if (typeof req.body.title !== 'string' || !req.body.title.trim()) {
      throw new HttpError('Title must be a non-empty string', 400);
    }
    if (req.body.title.trim().length > 150) {
      throw new HttpError('Title cannot exceed 150 characters', 400);
    }
    task.title = req.body.title.trim();
  }

  if (req.body.description !== undefined) {
    if (typeof req.body.description !== 'string') {
      throw new HttpError('Description must be a string', 400);
    }
    task.description = req.body.description.trim();
  }

  if (req.body.priority !== undefined) {
    if (!['low', 'medium', 'high'].includes(req.body.priority)) {
      throw new HttpError('Invalid priority. Allowed: low, medium, high', 400);
    }
    task.priority = req.body.priority;
  }

  // Handle assignee change or unassignment (null)
  if (req.body.assignee !== undefined) {
    if (req.body.assignee === null || req.body.assignee === '') {
      task.assignee = null;
    } else {
      if (!mongoose.isObjectIdOrHexString(req.body.assignee)) {
        throw new HttpError('Invalid assignee user ID', 400);
      }
      if (!isMember(meeting, req.body.assignee)) {
        throw new HttpError('Assignee must be a member of this meeting', 400);
      }
      task.assignee = req.body.assignee;
    }
  }

  // Handle dueDate
  if (req.body.dueDate !== undefined) {
    if (req.body.dueDate === null || req.body.dueDate === '') {
      task.dueDate = null;
    } else {
      const parsedDate = new Date(req.body.dueDate);
      if (isNaN(parsedDate.getTime())) {
        throw new HttpError(
          'Invalid dueDate format. Please provide a valid ISO date',
          400
        );
      }
      task.dueDate = parsedDate;
    }
  }

  // Handle status & order changes
  if (req.body.status !== undefined) {
    if (!['todo', 'doing', 'done'].includes(req.body.status)) {
      throw new HttpError('Invalid status. Allowed: todo, doing, done', 400);
    }

    const oldStatus = task.status;
    const newStatus = req.body.status;
    task.status = newStatus;

    // If status changed and no explicit order provided, move to end of new column
    if (oldStatus !== newStatus && req.body.order === undefined) {
      const lastInCol = await Task.findOne({
        meeting: meeting._id,
        status: newStatus,
        _id: { $ne: task._id },
      }).sort({ order: -1 });

      task.order = lastInCol ? lastInCol.order + 1 : 0;
    }
  }

  if (req.body.order !== undefined) {
    if (typeof req.body.order !== 'number' || req.body.order < 0) {
      throw new HttpError('Order must be a non-negative number', 400);
    }
    task.order = req.body.order;
  }

  await task.save();
  await task.populate('assignee', 'name email avatar');
  await task.populate('createdBy', 'name email avatar');

  res.status(200).json({ task });
});

/**
 * @route   DELETE /api/tasks/:id
 * @desc    Delete a task (Meeting Host or Task Creator only)
 * @access  Private
 */
export const deleteTask = asyncHandler(async (req, res) => {
  const taskId = req.params.id;

  if (!mongoose.isObjectIdOrHexString(taskId)) {
    throw new HttpError('Invalid task ID format', 400);
  }

  const task = await Task.findById(taskId);
  if (!task) {
    throw new HttpError('Task not found', 404);
  }

  const meeting = await findMeetingOr404(task.meeting);

  const isMeetingHost = isHost(meeting, req.user._id);
  const isCreator = task.createdBy.toString() === req.user._id.toString();

  if (!isMeetingHost && !isCreator) {
    throw new HttpError(
      'Forbidden: Only the meeting host or task creator can delete this task',
      403
    );
  }

  await task.deleteOne();

  res.status(200).json({ message: 'Task deleted successfully' });
});
