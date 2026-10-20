import asyncHandler from '../utils/asyncHandler.js';
import HttpError from '../utils/httpError.js';
import User from '../models/User.js';
import cloudinary from '../config/cloudinary.js';
import { formatPublicUser } from '../utils/publicUser.js';

/**
 * @route   GET /api/users/me
 * @desc    Get currently authenticated user's profile
 * @access  Private
 */
export const getMe = asyncHandler(async (req, res) => {
  res.status(200).json({
    user: formatPublicUser(req.user),
  });
});

/**
 * @route   PATCH /api/users/me
 * @desc    Update authenticated user's profile name (ignores email, role, avatar)
 * @access  Private
 */
export const updateMe = asyncHandler(async (req, res) => {
  const { name } = req.body;

  if (name === undefined || typeof name !== 'string' || !name.trim()) {
    throw new HttpError('Name is required and must be a non-empty string', 400);
  }

  if (name.trim().length > 50) {
    throw new HttpError('Name cannot exceed 50 characters', 400);
  }

  // Strictly update only name, ignoring email, role, and avatar from request body
  const user = await User.findById(req.user._id);
  user.name = name.trim();
  await user.save();

  res.status(200).json({
    user: formatPublicUser(user),
  });
});

/**
 * @route   PATCH /api/users/me/avatar
 * @desc    Upload avatar to Cloudinary and update user profile
 * @access  Private (multipart/form-data)
 */
export const updateAvatar = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new HttpError(
      'Please provide an avatar image file in field "avatar"',
      400
    );
  }

  // Stream in-memory buffer directly to Cloudinary with face-crop transformation
  const uploadResult = await new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: 'intellmeet/avatars',
        transformation: [
          {
            width: 256,
            height: 256,
            crop: 'fill',
            gravity: 'face',
            quality: 'auto',
          },
        ],
      },
      (error, result) => {
        if (error) {
          return reject(
            new HttpError(`Cloudinary upload failed: ${error.message}`, 502)
          );
        }
        resolve(result);
      }
    );

    uploadStream.end(req.file.buffer);
  });

  const user = await User.findById(req.user._id);
  user.avatar = uploadResult.secure_url;
  await user.save();

  res.status(200).json({
    message: 'Avatar uploaded successfully',
    user: formatPublicUser(user),
  });
});
