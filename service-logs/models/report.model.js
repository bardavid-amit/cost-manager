/*
 * Mongoose schema and model definition for the reports collection.
 * Supports the Computed Design Pattern by caching immutable past monthly reports.
 */
const mongoose = require('mongoose');

// Define the schema for pre-computed monthly cost reports
const reportSchema = new mongoose.Schema({
    // Numeric ID of the user the report belongs to
    userid: {
        type: Number,
        required: true
    },
    // Four-digit year of the report
    year: {
        type: Number,
        required: true
    },
    // Month number (1-12) of the report
    month: {
        type: Number,
        required: true
    },
    // Array of category objects containing cost item summaries
    costs: {
        type: Array,
        required: true
    }
});

// Create a compound unique index for fast lookup by user, year, and month
reportSchema.index({ userid: 1, year: 1, month: 1 }, { unique: true });

// Create and export the Report model mapped to the reports collection
const Report = mongoose.model('Report', reportSchema);
module.exports = Report;
