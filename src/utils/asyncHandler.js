/**
 * Wraps asynchronous route handlers to eliminate repetitive try-catch boilerplate
 * and forwards uncaught rejections to the central error middleware.
 */
const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

export default asyncHandler;
