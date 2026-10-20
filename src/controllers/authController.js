import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import asyncHandler from '../utils/asyncHandler.js';
import HttpError from '../utils/httpError.js';
import { formatPublicUser } from '../utils/publicUser.js';
import {
  generateAccessToken,
  generateRefreshToken,
  setRefreshTokenCookie,
  clearRefreshTokenCookie,
} from '../utils/tokenUtils.js';

/**
 * @route   POST /api/auth/signup
 * @desc    Register a new user account
 * @access  Public
 */
export const signup = asyncHandler(async (req, res) => {
  // Explicitly extract allowed fields to prevent privilege escalation via body "role"
  const { name, email, password, avatar } = req.body;

  if (!name || !email || !password) {
    throw new HttpError('Name, email, and password are required', 400);
  }

  const existingUser = await User.findOne({ email });
  if (existingUser) {
    throw new HttpError('An account with this email already exists', 409);
  }

  const user = await User.create({
    name,
    email,
    password,
    avatar,
  });

  const tokenPayload = { id: user._id, role: user.role };
  const accessToken = generateAccessToken(tokenPayload);
  const refreshToken = generateRefreshToken(tokenPayload);

  setRefreshTokenCookie(res, refreshToken);

  res.status(201).json({
    user: formatPublicUser(user),
    accessToken,
  });
});

/**
 * @route   POST /api/auth/login
 * @desc    Authenticate user and issue tokens
 * @access  Public
 */
export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    throw new HttpError('Please provide email and password', 400);
  }

  // Explicitly select password field since it has select: false in schema
  const user = await User.findOne({ email }).select('+password');

  // Use uniform generic error message to prevent user enumeration
  if (!user || !(await user.comparePassword(password))) {
    throw new HttpError('Invalid email or password', 401);
  }

  const tokenPayload = { id: user._id, role: user.role };
  const accessToken = generateAccessToken(tokenPayload);
  const refreshToken = generateRefreshToken(tokenPayload);

  setRefreshTokenCookie(res, refreshToken);

  res.status(200).json({
    user: formatPublicUser(user),
    accessToken,
  });
});

/**
 * @route   POST /api/auth/refresh
 * @desc    Renew access token using valid httpOnly refresh token cookie
 * @access  Public (via cookie)
 */
export const refresh = asyncHandler(async (req, res) => {
  const refreshToken = req.cookies?.refreshToken;

  if (!refreshToken) {
    throw new HttpError('Refresh token missing or expired', 401);
  }

  let decoded;
  try {
    decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
  } catch (_err) {
    throw new HttpError('Invalid or expired refresh token', 401);
  }

  const user = await User.findById(decoded.id);
  if (!user) {
    throw new HttpError(
      'User associated with this token no longer exists',
      401
    );
  }

  const newAccessToken = generateAccessToken({ id: user._id, role: user.role });

  res.status(200).json({
    accessToken: newAccessToken,
  });
});

/**
 * @route   POST /api/auth/logout
 * @desc    Clear refresh token cookie and invalidate session
 * @access  Public
 */
export const logout = asyncHandler(async (req, res) => {
  clearRefreshTokenCookie(res);
  res.status(200).json({ message: 'Logged out successfully' });
});
