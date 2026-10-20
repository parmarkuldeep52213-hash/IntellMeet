import mongoose from 'mongoose';
import Meeting from '../models/Meeting.js';
import HttpError from './httpError.js';

/**
 * Checks if a given user is the host of the meeting.
 * Safely handles both populated objects and raw ObjectId instances.
 */
export const isHost = (meeting, userId) => {
  if (!meeting || !userId) return false;
  const hostId = meeting.host?._id
    ? meeting.host._id.toString()
    : meeting.host?.toString();
  return hostId === userId.toString();
};

/**
 * Checks if a given user is a participant or host of the meeting.
 */
export const isMember = (meeting, userId) => {
  if (!meeting || !userId) return false;
  if (isHost(meeting, userId)) return true;

  const stringUserId = userId.toString();
  return meeting.participants?.some((participant) => {
    const participantId = participant?._id
      ? participant._id.toString()
      : participant?.toString();
    return participantId === stringUserId;
  });
};

/**
 * Retrieves a meeting by ID or throws an operational 404/400 HttpError.
 * Throws 400 if the ID is not a valid MongoDB ObjectId.
 * Throws 404 if the meeting does not exist.
 * Optionally populates host and participants relations.
 */
export const findMeetingOr404 = async (meetingId, populate = false) => {
  if (!meetingId || !mongoose.isValidObjectId(meetingId)) {
    throw new HttpError('Invalid meeting id', 400);
  }

  let query = Meeting.findById(meetingId);

  if (populate) {
    query = query
      .populate('host', 'name email avatar')
      .populate('participants', 'name email avatar');
  }

  const meeting = await query;
  if (!meeting) {
    throw new HttpError('Meeting not found', 404);
  }

  return meeting;
};
