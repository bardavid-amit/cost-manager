/*
 * Users Microservice (Process 2).
 * Handles user creation, listing all users, and fetching single user details with total costs.
 */
require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const User = require('./models/user.model');
const Cost = require('./models/cost.model');
// Shared logging, error-response and validation helpers
const { logger, logEvent } = require('./logger');
const { sendError } = require('./errors');
const { parseId, parseIsoDate } = require('./validators');

// Initialize Express application and set service constants
const app = express();
const PORT = process.env.PORT || 3002;
const SERVICE_NAME = 'service-users';

// Middleware to log every incoming HTTP request to MongoDB via Pino
app.use(async (req, res, next) => {
    await logEvent(SERVICE_NAME, req, `Incoming HTTP ${req.method} request to ${req.originalUrl}`);
    next();
});

// Middleware to parse incoming JSON payloads
app.use(express.json());

// Endpoint: POST /api/add - Add a new user to the users collection
app.post('/api/add', async (req, res) => {
    try {
        // Log specific endpoint access
        await logEvent(SERVICE_NAME, req, 'Accessed endpoint POST /api/add (user)');

        // express.json() leaves req.body undefined when the Content-Type is not JSON
        if (!req.body) {
            return sendError(res, 400, 'INVALID_CONTENT_TYPE',
                'Request body must be sent as application/json');
        }

        const { id, first_name, last_name, birthday } = req.body;

        // Validate that all required properties are provided
        if (id === undefined || !first_name || !last_name || !birthday) {
            return sendError(res, 400, 'MISSING_PARAMETERS',
                'All fields (id, first_name, last_name, birthday) are required');
        }

        // Validate that id is a non-negative integer
        const numericId = parseId(id);
        if (numericId === null) {
            return sendError(res, 400, 'INVALID_USER_ID', 'User id must be a non-negative integer');
        }

        // Validate non-empty strings for first_name and last_name
        if (typeof first_name !== 'string' || !first_name.trim() ||
            typeof last_name !== 'string' || !last_name.trim()) {
            return sendError(res, 400, 'INVALID_NAME',
                'first_name and last_name must be non-empty strings');
        }

        // Validate that birthday is a real calendar date and is not in the future
        const parsedBirthday = parseIsoDate(birthday);
        if (parsedBirthday === null || parsedBirthday.getTime() > Date.now()) {
            return sendError(res, 400, 'INVALID_BIRTHDAY',
                'birthday must be a valid date that is not in the future');
        }

        // Check if a user with the same id already exists
        const existingUser = await User.findOne({ id: numericId });
        if (existingUser) {
            return sendError(res, 409, 'USER_EXISTS', `User with id ${numericId} already exists`);
        }

        // Create and save the new user document
        const newUser = await User.create({
            id: numericId,
            first_name: first_name.trim(),
            last_name: last_name.trim(),
            birthday: parsedBirthday
        });

        // Return the created user properties as JSON
        return res.status(201).json({
            id: newUser.id,
            first_name: newUser.first_name,
            last_name: newUser.last_name,
            birthday: newUser.birthday
        });
    } catch (error) {
        // Log the real error and return a generic message to the client
        await logEvent(SERVICE_NAME, req, `Error adding user: ${error.message}`, 50);
        return sendError(res, 500, 'USER_ADD_ERROR', 'Failed to add user');
    }
});

// Endpoint: GET /api/users - Retrieve all users from the database
app.get('/api/users', async (req, res) => {
    try {
        // Log specific endpoint access
        await logEvent(SERVICE_NAME, req, 'Accessed endpoint GET /api/users');

        // Fetch all users excluding MongoDB internal fields
        const users = await User.find({}, { _id: 0, __v: 0 });
        return res.status(200).json(users);
    } catch (error) {
        await logEvent(SERVICE_NAME, req, `Error fetching users: ${error.message}`, 50);
        return sendError(res, 500, 'USERS_FETCH_ERROR', 'Failed to fetch users');
    }
});

// Endpoint: GET /api/users/:id - Retrieve details of a specific user including total costs
app.get('/api/users/:id', async (req, res) => {
    try {
        // Log specific endpoint access
        await logEvent(SERVICE_NAME, req, `Accessed endpoint GET /api/users/${req.params.id}`);

        // Validate that the id parameter is a valid number
        const numericId = parseId(req.params.id);
        if (numericId === null) {
            return sendError(res, 400, 'INVALID_USER_ID',
                'User id parameter must be a non-negative integer');
        }

        // Find the user by numeric id
        const user = await User.findOne({ id: numericId });
        if (!user) {
            return sendError(res, 404, 'USER_NOT_FOUND', `User with id ${numericId} not found`);
        }

        // Calculate the total sum of all costs belonging to this user
        const userCosts = await Cost.find({ userid: numericId });
        const total = userCosts.reduce((acc, item) => acc + Number(item.sum), 0);

        // Return the required properties: id, first_name, last_name, and total
        return res.status(200).json({
            id: user.id,
            first_name: user.first_name,
            last_name: user.last_name,
            total: total
        });
    } catch (error) {
        // Log the real error and return a generic message to the client
        await logEvent(SERVICE_NAME, req, `Error fetching user details: ${error.message}`, 50);
        return sendError(res, 500, 'USER_DETAILS_ERROR', 'Failed to fetch user details');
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
