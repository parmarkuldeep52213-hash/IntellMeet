import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import asyncHandler from '../utils/asyncHandler.js';
import HttpError from '../utils/httpError.js';

/**
 * Middleware to authenticate requests using a Bearer Access Token.
 * Verifies JWT integrity and attaches the authenticated user document to req.user.
 */
export const protect = asyncHandler(async (req, res, next) => {
  let token;

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.split(' ')[1];
  }

  if (!token) {
    throw new HttpError('Not authorized, access token missing', 401);
  }

  let decoded;
  try {
    const accessSecret =
      process.env.JWT_ACCESS_SECRET ||
      'intellmeet_jwt_access_secret_super_secure_key_2026';
    decoded = jwt.verify(token, accessSecret);
  } catch (_err) {
    throw new HttpError('Not authorized, token invalid or expired', 401);
  }

  const user = await User.findById(decoded.id).select('-password');
  if (!user) {
    throw new HttpError('User belonging to this token no longer exists', 401);
  }

  // Attach loaded user to request object for downstream controllers
  req.user = user;
  next();
});
