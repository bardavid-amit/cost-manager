/*
 * Mongoose schema and model definition for the users collection.
 * Defines the required user properties and their exact data types.
 */
const mongoose = require('mongoose');

// Define the schema for user documents
const userSchema = new mongoose.Schema({
    // Unique numeric identifier for the user (distinct from MongoDB _id)
    id: {
        type: Number,
        required: true,
        unique: true
    },
    // User's first name
    first_name: {
        type: String,
        required: true,
        trim: true
    },
    // User's last name
    last_name: {
        type: String,
        required: true,
        trim: true
    },
    // User's date of birth
    birthday: {
        type: Date,
        required: true
    }
});

// Create and export the User model mapped to the users collection
const User = mongoose.model('User', userSchema);
module.exports = User;
