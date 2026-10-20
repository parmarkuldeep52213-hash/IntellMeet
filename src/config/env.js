import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

/**
 * Validates critical environment variables at startup and halts execution
 * with clear diagnostic messages if required parameters are missing or invalid.
 * NEVER prints secret values into console outputs.
 */
export const validateEnv = () => {
  const missing = [];
  const errors = [];
  const isProduction = process.env.NODE_ENV === 'production';

  // 1. Database Connection
  if (!process.env.MONGO_URI || !process.env.MONGO_URI.trim()) {
    missing.push('MONGO_URI');
  }

  // 2. JWT Access Secret
  const accessSecret = process.env.JWT_ACCESS_SECRET;
  if (!accessSecret || !accessSecret.trim()) {
    missing.push('JWT_ACCESS_SECRET');
  } else if (accessSecret.length < 16) {
    errors.push('JWT_ACCESS_SECRET must be at least 16 characters long for cryptographic security.');
  }

  // 3. JWT Refresh Secret
  const refreshSecret = process.env.JWT_REFRESH_SECRET;
  if (!refreshSecret || !refreshSecret.trim()) {
    missing.push('JWT_REFRESH_SECRET');
  } else if (refreshSecret.length < 16) {
    errors.push('JWT_REFRESH_SECRET must be at least 16 characters long for cryptographic security.');
  }

  // 4. Production Specific Strict Requirements
  if (isProduction) {
    if (accessSecret && refreshSecret && accessSecret === refreshSecret) {
      errors.push('In production, JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct, separate secrets.');
    }

    if (!process.env.CLIENT_URL || !process.env.CLIENT_URL.trim()) {
      missing.push('CLIENT_URL');
    } else {
      try {
        const parsedUrl = new URL(process.env.CLIENT_URL);
        if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
          errors.push('CLIENT_URL must begin with http:// or https://');
        }
        if (process.env.CLIENT_URL.endsWith('/')) {
          errors.push('CLIENT_URL must not contain a trailing slash (e.g. use "https://myapp.vercel.app", not "https://myapp.vercel.app/").');
        }
      } catch {
        errors.push(`CLIENT_URL "${process.env.CLIENT_URL}" is not a valid URL.`);
      }
    }
  }

  // 5. Cloudinary Storage (if partially provided)
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const cloudKey = process.env.CLOUDINARY_API_KEY;
  const cloudSecret = process.env.CLOUDINARY_API_SECRET;
  if (cloudName || cloudKey || cloudSecret) {
    if (!cloudName) missing.push('CLOUDINARY_CLOUD_NAME');
    if (!cloudKey) missing.push('CLOUDINARY_API_KEY');
    if (!cloudSecret) missing.push('CLOUDINARY_API_SECRET');
  }

  // 6. Report failures and halt if invalid
  if (missing.length > 0 || errors.length > 0) {
    console.error('\n============================================================');
    console.error(' [CRITICAL] Environment Configuration Validation Failed');
    console.error('============================================================');

    if (missing.length > 0) {
      console.error('\nMissing Required Environment Variables:');
      missing.forEach((v) => console.error(`  - ${v}`));
    }

    if (errors.length > 0) {
      console.error('\nEnvironment Validation Errors:');
      errors.forEach((e) => console.error(`  - ${e}`));
    }

    console.error('\nPlease verify your .env file or deployment platform dashboard settings.');
    console.error('Server execution aborted for system security.\n');

    process.exit(1);
  }

  return {
    PORT: process.env.PORT || 5000,
    NODE_ENV: process.env.NODE_ENV || 'development',
    MONGO_URI: process.env.MONGO_URI,
    CLIENT_URL: process.env.CLIENT_URL || '',
    CLIENT_URL_EXTRA: process.env.CLIENT_URL_EXTRA || '',
    JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET,
    JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
    JWT_ACCESS_EXPIRES_IN: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    JWT_REFRESH_EXPIRES_IN: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
    CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME || '',
    CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY || '',
    CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET || '',
    AI_PROVIDER: process.env.AI_PROVIDER || 'mock',
    GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
    AI_MODEL: process.env.AI_MODEL || 'gemini-2.5-flash',
    AI_TIMEOUT_MS: parseInt(process.env.AI_TIMEOUT_MS || '45000', 10),
  };
};

export default validateEnv;
