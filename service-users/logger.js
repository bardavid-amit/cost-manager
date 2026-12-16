/*
 * Logger configuration using Pino.
 * Outputs structured logs to console and persists every log entry into MongoDB.
 */
const pino = require('pino');
const Log = require('./models/log.model');

// Initialize the Pino logger instance
const logger = pino({
    level: 'info'
});

// Helper function to log via Pino and save the log entry to MongoDB
async function logEvent(serviceName, req, message, level = 30) {
    // Prepare structured metadata for the log record
    const logData = {
        level: level,
        time: Date.now(),
        msg: message,
        method: req ? req.method : 'SYSTEM',
        url: req ? req.originalUrl : '',
        service: serviceName
    };

    // Write the log output using Pino
    if (level >= 50) {
        logger.error(logData);
    } else {
        logger.info(logData);
    }

    // Persist the log entry into the MongoDB logs collection
    try {
        await Log.create(logData);
    } catch (err) {
        logger.error({ err: err.message }, 'Failed to save log to MongoDB');
    }
}

module.exports = { logger, logEvent };
