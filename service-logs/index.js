/*
 * Admin / Logs Microservice (Process 1).
 * Handles retrieving all system logs from the MongoDB logs collection.
 */
require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const Log = require('./models/log.model');
const { logger, logEvent } = require('./logger');
const { sendError } = require('./errors');

// Initialize Express application and set service constants
const app = express();
const PORT = process.env.PORT || 3001;
const SERVICE_NAME = 'service-logs';

// Middleware to parse incoming JSON payloads
app.use(express.json());

// Middleware to log every incoming HTTP request to MongoDB via Pino
app.use(async (req, res, next) => {
    await logEvent(SERVICE_NAME, req, `Incoming HTTP ${req.method} request to ${req.originalUrl}`);
    next();
});

// Endpoint: GET /api/logs - Retrieve all log documents from the database
app.get('/api/logs', async (req, res) => {
    try {
        // Log specific endpoint access as required by the project specification
        await logEvent(SERVICE_NAME, req, 'Accessed endpoint GET /api/logs');

        // Fetch all logs sorted by timestamp descending
        const logs = await Log.find({}, { _id: 0, __v: 0 }).sort({ time: -1 });
        return res.status(200).json(logs);
    } catch (error) {
        // Log the error and return a standardized JSON error document
        await logEvent(SERVICE_NAME, req, `Error fetching logs: ${error.message}`, 50);
        return sendError(res, 500, 'LOGS_FETCH_ERROR', error.message);
    }
});

// Handle undefined routes with a standardized 404 JSON error
app.use((req, res) => {
    return sendError(res, 404, 'NOT_FOUND', `Endpoint ${req.originalUrl} not found`);
});

// Connect to MongoDB Atlas and start listening for requests
mongoose.connect(process.env.MONGO_URI)
    .then(() => {
        logger.info(`${SERVICE_NAME} connected to MongoDB Atlas successfully`);
        app.listen(PORT, () => {
            logger.info(`${SERVICE_NAME} is running on port ${PORT}`);
        });
    })
    .catch((err) => {
        logger.error({ err: err.message }, 'Failed to connect to MongoDB Atlas');
        process.exit(1);
    });
