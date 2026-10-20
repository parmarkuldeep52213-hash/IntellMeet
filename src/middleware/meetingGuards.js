import asyncHandler from '../utils/asyncHandler.js';
import HttpError from '../utils/httpError.js';
import { findMeetingOr404, isHost, isMember } from '../utils/meetingAccess.js';

/**
 * Middleware: Verifies the requester is a member (host or participant) of the meeting.
 * - Throws 400 if meeting ID is invalid
 * - Throws 404 if meeting does not exist
 * - Throws 403 if authenticated user is neither host nor participant
 * - Sets req.meeting on success
 */
export const requireMember = asyncHandler(async (req, res, next) => {
  const meeting = await findMeetingOr404(req.params.id);

  if (!isMember(meeting, req.user._id)) {
    throw new HttpError('Not authorized to access this meeting', 403);
  }

  req.meeting = meeting;
  next();
});

/**
 * Middleware: Verifies the requester is the host of the meeting.
 * - Throws 400 if meeting ID is invalid
 * - Throws 404 if meeting does not exist
 * - Throws 403 if authenticated user is not the host
 * - Sets req.meeting on success
 */
export const requireHost = asyncHandler(async (req, res, next) => {
  const meeting = await findMeetingOr404(req.params.id);

  if (!isHost(meeting, req.user._id)) {
    throw new HttpError('Forbidden: Only the host can perform this action', 403);
  }

  req.meeting = meeting;
  next();
});
