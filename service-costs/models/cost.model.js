/*
 * Mongoose schema and model definition for the costs collection.
 * Enforces allowed categories, positive Double sums, and timestamps.
 */
const mongoose = require('mongoose');

// Define the schema for cost item documents
const costSchema = new mongoose.Schema({
    // Short description of the expense
    description: {
        type: String,
        required: true,
        trim: true
    },
    // Expense category restricted to the five supported categories
    category: {
        type: String,
        required: true,
        enum: ['food', 'health', 'housing', 'sport', 'education']
    },
    // Numeric ID of the user who owns this cost item
    userid: {
        type: Number,
        required: true
    },
    // Cost amount stored as Double as required by the specification
    sum: {
        type: mongoose.Schema.Types.Double,
        required: true,
        // Double has no built-in min option, so a custom validator is used
        validate: [(value) => Number(value) > 0, 'Sum must be a positive number']
    },
    // Creation date of the cost item (defaults to current server timestamp)
    created_at: {
        type: Date,
        default: Date.now
    }
});

// Create and export the Cost model mapped to the costs collection
const Cost = mongoose.model('Cost', costSchema);
module.exports = Cost;
