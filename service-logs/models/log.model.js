/*
 * Mongoose schema and model definition for the logs collection.
 * Stores HTTP request logs and endpoint access records generated via Pino.
 */
const mongoose = require('mongoose');

// Define a flexible schema to store Pino log entries in MongoDB
const logSchema = new mongoose.Schema({
    // Log severity level (e.g., 30 for info, 50 for error)
    level: {
        type: Number,
        default: 30
    },
    // Unix timestamp when the log entry was created
    time: {
        type: Number,
        default: Date.now
    },
    // Descriptive log message detailing the request or endpoint accessed
    msg: {
        type: String,
        required: true
    },
    // HTTP method (GET, POST, etc.)
    method: {
        type: String
    },
    // Requested URL path
    url: {
        type: String
    },
    // Name of the microservice that generated the log
    service: {
        type: String
    }
}, { strict: false });

// Create and export the Log model mapped to the logs collection
const Log = mongoose.model('Log', logSchema);
module.exports = Log;
