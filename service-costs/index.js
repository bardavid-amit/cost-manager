/*
 * Costs Microservice (Process 3).
 * Handles adding new cost items and generating monthly cost reports using the Computed Design Pattern.
 */
// Load environment variables, libraries, models and shared helpers
require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const Cost = require('./models/cost.model');
const User = require('./models/user.model');
const Report = require('./models/report.model');
// Shared logging and error-response helpers
const { logger, logEvent } = require('./logger');
const { sendError } = require('./errors');
const { parseId, parsePositiveNumber, parseIsoDate } = require('./validators');

// Initialize Express application and set service constants
const app = express();
const PORT = process.env.PORT || 3003;
const SERVICE_NAME = 'service-costs';
const ALLOWED_CATEGORIES = ['food', 'health', 'housing', 'sport', 'education'];

// Middleware to log every incoming HTTP request to MongoDB via Pino
app.use(async (req, res, next) => {
    // Record the arrival time first, because saving the log entry takes time
    req.receivedAt = new Date();
    await logEvent(SERVICE_NAME, req, `Incoming HTTP ${req.method} request to ${req.originalUrl}`);
    next();
});

// Middleware to parse incoming JSON payloads
app.use(express.json());

// Helper function to group cost documents into the required 5-category array format
function formatCostsByCategory(costDocs) {
    // Initialize map for all 5 required categories
    const grouped = {
        food: [],
        health: [],
        housing: [],
        sport: [],
        education: []
    };

    // Populate each category array with sum, description, and day of month
    for (const item of costDocs) {
        // The day of month is taken from the creation date in UTC
        const itemDate = new Date(item.created_at);
        const day = itemDate.getUTCDate();
        // Items with an unknown category are skipped
        if (grouped[item.category]) {
            grouped[item.category].push({
                sum: Number(item.sum),
                description: item.description,
                // Day of the month on which the cost was created
                day: day
            });
        }
    }

    // Return the exact array structure expected by the specification
    return [
        // One object per category, in a fixed order, even when its array is empty
        { food: grouped.food },
        { education: grouped.education },
        { health: grouped.health },
        { housing: grouped.housing },
        { sport: grouped.sport }
    ];
}

// Endpoint: POST /api/add - Add a new cost item to the costs collection
app.post('/api/add', async (req, res) => {
    // The moment the request was received, used as the default creation date
    const receivedAt = req.receivedAt;
    try {
        // Log specific endpoint access
        await logEvent(SERVICE_NAME, req, 'Accessed endpoint POST /api/add (cost)');

        // express.json() leaves req.body undefined when the Content-Type is not JSON
        if (!req.body) {
            return sendError(res, 400, 'INVALID_CONTENT_TYPE',
                'Request body must be sent as application/json');
        }

        const { description, category, userid, sum, created_at } = req.body;

        // Validate that required parameters exist
        if (!description || !category || userid === undefined || sum === undefined) {
            return sendError(res, 400, 'MISSING_PARAMETERS',
                'description, category, userid, and sum are required');
        }

        // Validate description is a non-empty string
        if (typeof description !== 'string' || !description.trim()) {
            return sendError(res, 400, 'INVALID_DESCRIPTION',
                'description must be a non-empty string');
        }

        // Validate category against the 5 allowed categories
        if (!ALLOWED_CATEGORIES.includes(category)) {
            return sendError(res, 400, 'INVALID_CATEGORY',
                `category must be one of: ${ALLOWED_CATEGORIES.join(', ')}`);
        }

        // Validate numeric userid
        const numericUserId = parseId(userid);
        if (numericUserId === null) {
            return sendError(res, 400, 'INVALID_USER_ID', 'userid must be a non-negative integer');
        }

        // Validate positive numeric sum
        const numericSum = parsePositiveNumber(sum);
        if (numericSum === null) {
            return sendError(res, 400, 'INVALID_SUM', 'sum must be a positive number');
        }

        // Verify that the user exists in the users collection
        const userExists = await User.findOne({ id: numericUserId });
        if (!userExists) {
            return sendError(res, 404, 'USER_NOT_FOUND',
                `User with id ${numericUserId} does not exist`);
        }

        // Handle optional created_at date and prevent adding costs to past dates
        let costDate = receivedAt;
        if (created_at !== undefined) {
            costDate = parseIsoDate(created_at);
            if (costDate === null) {
                return sendError(res, 400, 'INVALID_DATE',
                    'created_at must be a valid ISO 8601 date');
            }
            // Reject dates before now, allowing 60 seconds for clock and network delay
            const now = new Date();
            const earliestAllowed = now.getTime() - 60 * 1000;
            // The grace period must not reach into a previous (cacheable) UTC month
            const startOfMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
            if (costDate.getTime() < Math.max(earliestAllowed, startOfMonth)) {
                return sendError(res, 400, 'PAST_DATE_NOT_ALLOWED',
                    'Adding cost items with past dates is not allowed');
            }
        }

        // Create and save the new cost item document
        const newCost = await Cost.create({
            description: description.trim(),
            category: category,
            userid: numericUserId,
            sum: numericSum,
            created_at: costDate
        });

        // Return the created cost item as JSON
        // Only the public properties are exposed, without _id or __v
        return res.status(201).json({
            description: newCost.description,
            category: newCost.category,
            userid: newCost.userid,
            // Convert the BSON Double back to a plain number
            sum: Number(newCost.sum),
            created_at: newCost.created_at
        });
    } catch (error) {
        // Log the real error and return a generic message to the client
        await logEvent(SERVICE_NAME, req, `Error adding cost item: ${error.message}`, 50);
        return sendError(res, 500, 'COST_ADD_ERROR', 'Failed to add cost item');
    }
});

// Endpoint: GET /api/report - Retrieve monthly cost report using the Computed Design Pattern
app.get('/api/report', async (req, res) => {
    try {
        // Log specific endpoint access
        await logEvent(SERVICE_NAME, req, 'Accessed endpoint GET /api/report');

        const { id, year, month } = req.query;

        // Validate query parameters presence
        if (id === undefined || year === undefined || month === undefined) {
            return sendError(res, 400, 'MISSING_PARAMETERS',
                'Query parameters id, year, and month are required');
        }

        // Parse the values; parseId returns null for anything that is not a plain integer
        const numericId = parseId(id);
        const numericYear = parseId(year);
        const numericMonth = parseId(month);

        // The year must have four digits and the month must be a real month
        const isValidYear = numericYear !== null && numericYear >= 1000 && numericYear <= 9999;
        const isValidMonth = numericMonth !== null && numericMonth >= 1 && numericMonth <= 12;
        if (numericId === null || !isValidYear || !isValidMonth) {
            return sendError(res, 400, 'INVALID_PARAMETERS',
                'id must be an integer, year a four-digit integer, ' +
                'and month an integer between 1 and 12');
        }

        // Verify that the user exists
        const userExists = await User.findOne({ id: numericId });
        if (!userExists) {
            return sendError(res, 404, 'USER_NOT_FOUND',
                `User with id ${numericId} does not exist`);
        }

        // Determine whether the requested month/year is strictly in the past
        const now = new Date();
        const currentYear = now.getUTCFullYear();
        const currentMonth = now.getUTCMonth() + 1;
        const isPastMonth = (numericYear < currentYear) ||
            (numericYear === currentYear && numericMonth < currentMonth);

        /*
         * Computed Design Pattern Implementation:
         * For any requested report belonging to a month and year that have already passed,
         * the service first checks the pre-computed "reports" collection in MongoDB.
         * If a cached report exists, it is returned immediately without re-aggregating individual cost items.
         * If no cached report exists yet, the service aggregates the costs, saves the resulting report
         * into the "reports" collection for all future requests, and returns it to the client.
         * Because the server rejects adding new costs with past dates, cached past reports remain immutable.
         */
        // Computed Design Pattern: check cached report in reports collection for past months
        if (isPastMonth) {
            const cachedReport = await Report.findOne({
                userid: numericId,
                year: numericYear,
                month: numericMonth
            });

            // Cache hit: return the stored report as is
            if (cachedReport) {
                // Return the same four properties as a freshly computed report
                return res.status(200).json({
                    userid: cachedReport.userid,
                    year: cachedReport.year,
                    // Period and grouped costs as they were computed
                    month: cachedReport.month,
                    costs: cachedReport.costs
                });
            }
        }

        // Define UTC date range for the requested month
        const startDate = new Date(Date.UTC(numericYear, numericMonth - 1, 1, 0, 0, 0));
        const endDate = new Date(Date.UTC(numericYear, numericMonth, 1, 0, 0, 0));

        // Fetch matching cost items for the user within the requested month
        const matchingCosts = await Cost.find({
            userid: numericId,
            created_at: {
                $gte: startDate,
                $lt: endDate
            }
        });

        // Format costs into the required 5-category array
        const formattedCosts = formatCostsByCategory(matchingCosts);

        // Cache the computed report if the month has already passed
        if (isPastMonth) {
            // Cache miss: persist the computed report for future requests
            await Report.create({
                userid: numericId,
                year: numericYear,
                month: numericMonth,
                costs: formattedCosts
            });
        }

        // Return the formatted monthly report
        return res.status(200).json({
            userid: numericId,
            year: numericYear,
            month: numericMonth,
            costs: formattedCosts
        });
    } catch (error) {
        // Log the real error and return a generic message to the client
        await logEvent(SERVICE_NAME, req, `Error generating report: ${error.message}`, 50);
        return sendError(res, 500, 'REPORT_ERROR', 'Failed to generate report');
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
