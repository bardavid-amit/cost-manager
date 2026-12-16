/*
 * Input validation helpers shared by the endpoints of this service.
 * They check the raw value, because Number() and Date() silently convert bad input
 * (for example Number(true) is 1, and new Date('2023-02-31') is March 3rd).
 */

// Returns the value as a non-negative integer, or null if it is not one
function parseId(value) {
    const isDigits = typeof value === 'string' && /^\d+$/.test(value);
    if (typeof value !== 'number' && !isDigits) {
        return null;
    }
    // Reject fractions, negative numbers and values too large to be exact
    const number = Number(value);
    return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

// Returns the value as a positive finite number, or null if it is not one
function parsePositiveNumber(value) {
    const isDecimal = typeof value === 'string' && /^\d+(\.\d+)?$/.test(value);
    if (typeof value !== 'number' && !isDecimal) {
        return null;
    }
    // Zero, negative numbers, NaN and Infinity are all rejected
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : null;
}

// Returns a Date for an ISO 8601 string that names a real calendar day, or null
function parseIsoDate(value) {
    const pattern = /^(\d{4})-(\d{2})-(\d{2})([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
    const match = typeof value === 'string' ? value.match(pattern) : null;
    if (!match) {
        return null;
    }
    // An impossible day such as February 31st rolls over and no longer matches
    const [year, month, day] = match.slice(1, 4).map(Number);
    const calendarDay = new Date(Date.UTC(year, month - 1, day));
    if (calendarDay.getUTCMonth() !== month - 1 || calendarDay.getUTCDate() !== day) {
        return null;
    }
    // The time part, if present, must also be valid
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

module.exports = { parseId, parsePositiveNumber, parseIsoDate };
