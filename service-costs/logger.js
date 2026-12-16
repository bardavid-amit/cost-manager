/*
 * Logger configuration using Pino.
 * Pino writes every log line both to the console and, through a custom stream,
 * directly into the MongoDB logs collection.
 */
const pino = require('pino');
const Log = require('./models/log.model');

// Custom Pino destination stream that saves each log line as a MongoDB document
const mongoStream = {
    // Promise of the most recent database write, so callers can wait for it
    pending: Promise.resolve(),
    write(line) {
        // A failed save is reported on stderr, because logging it via Pino would loop
        mongoStream.pending = Log.create(JSON.parse(line)).catch((err) => {
            process.stderr.write(`Failed to save log to MongoDB: ${err.message}\n`);
        });
    }
};

// Pino adds level and time by itself; base: null leaves out pid and hostname
const logger = pino(
    { level: 'info', base: null },
    pino.multistream([{ stream: process.stdout }, { stream: mongoStream }])
);

// Helper function to log a request-related message through Pino
async function logEvent(serviceName, req, message, level = 30) {
    // Request metadata stored alongside the message
    const logData = {
        method: req ? req.method : 'SYSTEM',
        url: req ? req.originalUrl : '',
        service: serviceName
    };

    // Pick the Pino method that matches the numeric level
    const method = level >= 50 ? 'error' : 'info';
    logger[method](logData, message);

    // Wait until the custom stream has finished saving this entry
    await mongoStream.pending;
}

module.exports = { logger, logEvent };
