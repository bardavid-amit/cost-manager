/*
 * Users Microservice (Process 2).
 * Handles user creation, listing all users, and fetching single user details with total costs.
 */
require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const User = require('./models/user.model');
const Cost = require('./models/cost.model');
const { logger, logEvent } = require('./logger');
const { sendError } = require('./errors');

// Initialize Express application and set service constants
const app = express();
const PORT = process.env.PORT || 3002;
const SERVICE_NAME = 'service-users';

// Middleware to parse incoming JSON payloads
app.use(express.json());

// Middleware to log every incoming HTTP request to MongoDB via Pino
app.use(async (req, res, next) => {
    await logEvent(SERVICE_NAME, req, `Incoming HTTP ${req.method} request to ${req.originalUrl}`);
    next();
});

// Endpoint: POST /api/add - Add a new user to the users collection
app.post('/api/add', async (req, res) => {
    try {
        // Log specific endpoint access
        await logEvent(SERVICE_NAME, req, 'Accessed endpoint POST /api/add (user)');

        const { id, first_name, last_name, birthday } = req.body;

        // Validate that all required properties are provided
        if (id === undefined || !first_name || !last_name || !birthday) {
            return sendError(res, 400, 'MISSING_PARAMETERS', 'All fields (id, first_name, last_name, birthday) are required');
        }

        // Validate that id is a valid finite number
        const numericId = Number(id);
        if (!Number.isFinite(numericId)) {
            return sendError(res, 400, 'INVALID_USER_ID', 'User id must be a valid number');
        }

        // Validate non-empty strings for first_name and last_name
        if (typeof first_name !== 'string' || !first_name.trim() || typeof last_name !== 'string' || !last_name.trim()) {
            return sendError(res, 400, 'INVALID_NAME', 'first_name and last_name must be non-empty strings');
        }

        // Validate birthday date format
        const parsedBirthday = new Date(birthday);
        if (isNaN(parsedBirthday.getTime())) {
            return sendError(res, 400, 'INVALID_BIRTHDAY', 'birthday must be a valid date');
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
        await logEvent(SERVICE_NAME, req, `Error adding user: ${error.message}`, 50);
        return sendError(res, 500, 'USER_ADD_ERROR', error.message);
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
        return sendError(res, 500, 'USERS_FETCH_ERROR', error.message);
    }
});

// Endpoint: GET /api/users/:id - Retrieve details of a specific user including total costs
app.get('/api/users/:id', async (req, res) => {
    try {
        // Log specific endpoint access
        await logEvent(SERVICE_NAME, req, `Accessed endpoint GET /api/users/${req.params.id}`);

        // Validate that the id parameter is a valid number
        const numericId = Number(req.params.id);
        if (!Number.isFinite(numericId)) {
            return sendError(res, 400, 'INVALID_USER_ID', 'User id parameter must be a valid number');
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
        await logEvent(SERVICE_NAME, req, `Error fetching user details: ${error.message}`, 50);
        return sendError(res, 500, 'USER_DETAILS_ERROR', error.message);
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
