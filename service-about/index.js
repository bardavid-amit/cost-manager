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

// Middleware to parse incoming JSON payloads
app.use(express.json());

// Middleware to log every incoming HTTP request to MongoDB via Pino
app.use(async (req, res, next) => {
    await logEvent(SERVICE_NAME, req, `Incoming HTTP ${req.method} request to ${req.originalUrl}`);
    next();
});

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
            }
        ];

        return res.status(200).json(teamMembers);
    } catch (error) {
        await logEvent(SERVICE_NAME, req, `Error fetching about info: ${error.message}`, 50);
        return sendError(res, 500, 'ABOUT_ERROR', error.message);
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
