/*
 * Standardized error response utility.
 * Ensures every error returned from the server includes id and message properties.
 */

// Send a formatted JSON error response with HTTP status code, error id, and message
function sendError(res, statusCode, errorId, message) {
    return res.status(statusCode).json({
        id: errorId,
        message: message
    });
}

module.exports = { sendError };
