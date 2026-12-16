/*
 * Costs Microservice (Process 3).
 * Handles adding new cost items and generating monthly cost reports using the Computed Design Pattern.
 */
require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const Cost = require('./models/cost.model');
const User = require('./models/user.model');
const Report = require('./models/report.model');
const { logger, logEvent } = require('./logger');
const { sendError } = require('./errors');

// Initialize Express application and set service constants
const app = express();
const PORT = process.env.PORT || 3003;
const SERVICE_NAME = 'service-costs';
const ALLOWED_CATEGORIES = ['food', 'health', 'housing', 'sport', 'education'];

// Middleware to parse incoming JSON payloads
app.use(express.json());

// Middleware to log every incoming HTTP request to MongoDB via Pino
app.use(async (req, res, next) => {
    await logEvent(SERVICE_NAME, req, `Incoming HTTP ${req.method} request to ${req.originalUrl}`);
    next();
});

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
        const itemDate = new Date(item.created_at);
        const day = itemDate.getUTCDate();
        if (grouped[item.category]) {
            grouped[item.category].push({
                sum: Number(item.sum),
                description: item.description,
                day: day
            });
        }
    }

    // Return the exact array structure expected by the specification
    return [
        { food: grouped.food },
        { health: grouped.health },
        { housing: grouped.housing },
        { sport: grouped.sport },
        { education: grouped.education }
    ];
}

// Endpoint: POST /api/add - Add a new cost item to the costs collection
app.post('/api/add', async (req, res) => {
    try {
        // Log specific endpoint access
        await logEvent(SERVICE_NAME, req, 'Accessed endpoint POST /api/add (cost)');

        const { description, category, userid, sum, created_at } = req.body;

        // Validate that required parameters exist
        if (!description || !category || userid === undefined || sum === undefined) {
            return sendError(res, 400, 'MISSING_PARAMETERS', 'description, category, userid, and sum are required');
        }

        // Validate description is a non-empty string
        if (typeof description !== 'string' || !description.trim()) {
            return sendError(res, 400, 'INVALID_DESCRIPTION', 'description must be a non-empty string');
        }

        // Validate category against the 5 allowed categories
        if (!ALLOWED_CATEGORIES.includes(category)) {
            return sendError(res, 400, 'INVALID_CATEGORY', `category must be one of: ${ALLOWED_CATEGORIES.join(', ')}`);
        }

        // Validate numeric userid
        const numericUserId = Number(userid);
        if (!Number.isFinite(numericUserId)) {
            return sendError(res, 400, 'INVALID_USER_ID', 'userid must be a valid number');
        }

        // Validate positive numeric sum
        const numericSum = Number(sum);
        if (!Number.isFinite(numericSum) || numericSum <= 0) {
            return sendError(res, 400, 'INVALID_SUM', 'sum must be a positive number');
        }

        // Verify that the user exists in the users collection
        const userExists = await User.findOne({ id: numericUserId });
        if (!userExists) {
            return sendError(res, 404, 'USER_NOT_FOUND', `User with id ${numericUserId} does not exist`);
        }

        // Handle optional created_at date and prevent adding costs to past dates
        let costDate = new Date();
        if (created_at !== undefined) {
            costDate = new Date(created_at);
            if (isNaN(costDate.getTime())) {
                return sendError(res, 400, 'INVALID_DATE', 'created_at must be a valid date');
            }
            // Reject dates strictly in the past (before start of current UTC day)
            const now = new Date();
            const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
            if (costDate < startOfToday) {
                return sendError(res, 400, 'PAST_DATE_NOT_ALLOWED', 'Adding cost items with past dates is not allowed');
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
        return res.status(201).json({
            description: newCost.description,
            category: newCost.category,
            userid: newCost.userid,
            sum: Number(newCost.sum),
            created_at: newCost.created_at
        });
    } catch (error) {
        await logEvent(SERVICE_NAME, req, `Error adding cost item: ${error.message}`, 50);
        return sendError(res, 500, 'COST_ADD_ERROR', error.message);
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
            return sendError(res, 400, 'MISSING_PARAMETERS', 'Query parameters id, year, and month are required');
        }

        // Parse and validate numeric values
        const numericId = Number(id);
        const numericYear = Number(year);
        const numericMonth = Number(month);

        if (!Number.isFinite(numericId) || !Number.isInteger(numericYear) || !Number.isInteger(numericMonth) || numericMonth < 1 || numericMonth > 12) {
            return sendError(res, 400, 'INVALID_PARAMETERS', 'id must be a number, year an integer, and month an integer between 1 and 12');
        }

        // Verify that the user exists
        const userExists = await User.findOne({ id: numericId });
        if (!userExists) {
            return sendError(res, 404, 'USER_NOT_FOUND', `User with id ${numericId} does not exist`);
        }

        // Determine whether the requested month/year is strictly in the past
        const now = new Date();
        const currentYear = now.getUTCFullYear();
        const currentMonth = now.getUTCMonth() + 1;
        const isPastMonth = (numericYear < currentYear) || (numericYear === currentYear && numericMonth < currentMonth);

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

            if (cachedReport) {
                return res.status(200).json({
                    userid: cachedReport.userid,
                    year: cachedReport.year,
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
        await logEvent(SERVICE_NAME, req, `Error generating report: ${error.message}`, 50);
        return sendError(res, 500, 'REPORT_ERROR', error.message);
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
