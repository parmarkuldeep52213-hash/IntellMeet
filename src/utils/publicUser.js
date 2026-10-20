/**
 * Formats a Mongoose user document or object into a sanitized, safe public response.
 * Strips password hashes, internal timestamps, and private properties.
 */
export const formatPublicUser = (user) => {
  if (!user) return null;

  return {
    id: user._id || user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    avatar: user.avatar || '',
  };
};
