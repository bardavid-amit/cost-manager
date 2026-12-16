/*
 * About / Developers Team Microservice (Process 4).
 * Returns the static list of developers who built this project.
 */
require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const { logger, logEvent } = require('./logger');
const { sendError } = require('./errors');

// Initialize Express application and set service constants
const app = express();
const PORT = process.env.PORT || 3004;
const SERVICE_NAME = 'service-about';

// Middleware to log every incoming HTTP request to MongoDB via Pino
app.use(async (req, res, next) => {
    await logEvent(SERVICE_NAME, req, `Incoming HTTP ${req.method} request to ${req.originalUrl}`);
    next();
});

// Middleware to parse incoming JSON payloads
app.use(express.json());

// Endpoint: GET /api/about - Return JSON array of developer team members
app.get('/api/about', async (req, res) => {
    try {
        // Log specific endpoint access
        await logEvent(SERVICE_NAME, req, 'Accessed endpoint GET /api/about');

        // Define developers list with first_name and last_name only
        const teamMembers = [
            {
                first_name: 'Amit',
                last_name: 'Bar David'
            },
            // Second team member
            {
                first_name: 'Ben',
                last_name: 'Kahlon'
            }
        ];

        // Send the static list; no database query is involved
        return res.status(200).json(teamMembers);
    } catch (error) {
        await logEvent(SERVICE_NAME, req, `Error fetching about info: ${error.message}`, 50);
        return sendError(res, 500, 'ABOUT_ERROR', 'Failed to fetch about info');
    }
});

// Handle undefined routes with a standardized 404 JSON error
app.use((req, res) => {
    return sendError(res, 404, 'NOT_FOUND', `Endpoint ${req.originalUrl} not found`);
});

// Error middleware: malformed JSON and other request errors are returned as { id, message }
app.use(async (err, req, res, next) => {
    // Keep the real reason in the logs only
    await logEvent(SERVICE_NAME, req, `Request error: ${err.message}`, 50);
    if (err.type === 'entity.parse.failed') {
        return sendError(res, 400, 'INVALID_JSON', 'Request body is not valid JSON');
    }
    // Other client errors keep their 4xx status, anything else becomes a 500
    if (err.status >= 400 && err.status < 500) {
        return sendError(res, err.status, 'BAD_REQUEST', 'Invalid request');
    }
    return sendError(res, 500, 'SERVER_ERROR', 'Internal server error');
});

// Connect to MongoDB Atlas and start listening for requests
function start() {
    // Open the database connection first, then accept HTTP traffic
    mongoose.connect(process.env.MONGO_URI)
        .then(() => {
            logger.info(`${SERVICE_NAME} connected to MongoDB Atlas successfully`);
            app.listen(PORT, () => {
                logger.info(`${SERVICE_NAME} is running on port ${PORT}`);
            });
        })
        // A service without a database cannot work, so exit on failure
        .catch((err) => {
            logger.error({ err: err.message }, 'Failed to connect to MongoDB Atlas');
            process.exit(1);
        });
}

// Start the service however it is loaded, except by the unit tests, which only need the app
const isTestRun = process.env.NODE_ENV === 'test' || Boolean(process.env.NODE_TEST_CONTEXT);
if (!isTestRun) {
    start();
}

module.exports = app;
