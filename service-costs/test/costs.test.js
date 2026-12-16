/*
 * Unit tests for service-costs. All database calls are mocked.
 */
// Mark this as a test run before the app is loaded, so it does not connect to MongoDB
process.env.NODE_ENV = 'test';
const { describe, it, before, after, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert');
// Models to mock, followed by the app under test
const Log = require('../models/log.model');
const User = require('../models/user.model');
const Cost = require('../models/cost.model');
const Report = require('../models/report.model');
const app = require('../index');

// node:test supplies the runner, mocking and fake timers
// Keep Pino's JSON lines out of the test report
const originalWrite = process.stdout.write.bind(process.stdout);
process.stdout.write = (chunk, ...rest) => (
    String(chunk).startsWith('{"level":') ? true : originalWrite(chunk, ...rest)
);

describe('service-costs', () => {
    // Shared fixtures: a frozen clock value, a valid cost and an empty report body
    let server, baseUrl;
    const NOW = Date.parse('2026-06-15T12:00:00Z');
    const valid = { description: 'milk', category: 'food', userid: 1, sum: 8.5 };
    const empty = [{ food: [] }, { education: [] }, { health: [] }, { housing: [] }, { sport: [] }];

    // Helper that posts a raw body to /api/add and parses the JSON reply
    // Non-string bodies are serialized to JSON before sending
    async function add(body, contentType = 'application/json') {
        // Send the request and return status plus parsed body
        const res = await fetch(`${baseUrl}/api/add`, {
            method: 'POST',
            headers: { 'Content-Type': contentType },
            body: typeof body === 'string' ? body : JSON.stringify(body)
        });
        return { status: res.status, data: await res.json() };
    }

    // Report helper
    // Helper that requests a report and parses the JSON reply
    async function report(query) {
        // Plain GET request with the given query string
        const res = await fetch(`${baseUrl}/api/report?${query}`);
        return { status: res.status, data: await res.json() };
    }

    // Start the app on a random free port
    // Server lifecycle
    before((t, done) => {
        server = app.listen(0, () => {
            // Remember the port that the OS assigned
            baseUrl = `http://127.0.0.1:${server.address().port}`;
            done();
        });
    });
    after(() => server.close());

    // Freeze the clock and set default mocks for every model
    beforeEach(() => {
        mock.timers.enable({ apis: ['Date'], now: NOW });
        mock.method(Log, 'create', async () => ({}));
        mock.method(User, 'findOne', async () => ({ id: 1 }));
        // Default behavior: saves succeed, no stored costs and no cached reports
        mock.method(Cost, 'create', async (doc) => doc);
        mock.method(Cost, 'find', async () => []);
        mock.method(Report, 'findOne', async () => null);
        mock.method(Report, 'create', async (doc) => doc);
    });
    // Restore the real clock and the real model methods after every test
    afterEach(() => {
        mock.timers.reset();
        mock.restoreAll();
    });

    // Verifies: POST /api/add creates a cost dated now by default
    it('POST /api/add creates a cost dated now by default', async () => {
        const { status, data } = await add(valid);
        assert.strictEqual(status, 201);
        assert.deepStrictEqual(data, { ...valid, created_at: new Date(NOW).toISOString() });
    });

    // One test per validation branch of the endpoint
    const invalidCases = [
        ['missing fields', { description: 'milk' }, 'MISSING_PARAMETERS'],
        ['a non-string description', { ...valid, description: 7 }, 'INVALID_DESCRIPTION'],
        ['an unknown category', { ...valid, category: 'cars' }, 'INVALID_CATEGORY'],
        ['a non-numeric userid', { ...valid, userid: 'abc' }, 'INVALID_USER_ID'],
        // Invalid amounts and dates
        ['a zero sum', { ...valid, sum: 0 }, 'INVALID_SUM'],
        ['a negative sum', { ...valid, sum: -5 }, 'INVALID_SUM'],
        ['an unparsable date', { ...valid, created_at: 'nope' }, 'INVALID_DATE'],
        // Values that Number() or Date() would otherwise convert silently
        ['a boolean sum', { ...valid, sum: true }, 'INVALID_SUM'],
        ['an array sum', { ...valid, sum: [8] }, 'INVALID_SUM'],
        ['an array userid', { ...valid, userid: [1] }, 'INVALID_USER_ID'],
        ['an empty userid', { ...valid, userid: '' }, 'INVALID_USER_ID'],
        ['a fractional userid', { ...valid, userid: 1.5 }, 'INVALID_USER_ID'],
        // Dates of the wrong type or that do not exist on the calendar
        ['an impossible calendar date', { ...valid, created_at: '2027-02-31' }, 'INVALID_DATE'],
        ['an impossible date with a time', { ...valid, created_at: '2027-02-31T10:00:00Z' }, 'INVALID_DATE'],
        ['a boolean date', { ...valid, created_at: true }, 'INVALID_DATE']
    ];
    for (const [name, body, errorId] of invalidCases) {
        // Verifies: the request is rejected with the expected error id
        it(`POST /api/add rejects ${name}`, async () => {
            const { status, data } = await add(body);
            assert.strictEqual(status, 400);
            assert.strictEqual(data.id, errorId);
            assert.strictEqual(Cost.create.mock.callCount(), 0);
        });
    }

    // Boundaries of the past-date rule, as offsets in seconds from now
    const dateCases = [[-86400, 400], [-3600, 400], [-61, 400], [-60, 201], [-5, 201], [3600, 201]];
    for (const [seconds, expected] of dateCases) {
        // Verifies: the status on each side of the 60-second boundary
        it(`POST /api/add with a date ${seconds}s from now returns ${expected}`, async () => {
            const created_at = new Date(NOW + seconds * 1000).toISOString();
            const { status } = await add({ ...valid, created_at });
            assert.strictEqual(status, expected);
        });
    }

    // Verifies: the grace period does not reach into the previous month
    it('the grace period does not reach into the previous month', async () => {
        mock.timers.setTime(Date.parse('2026-07-01T00:00:20Z'));
        const { status, data } = await add({ ...valid, created_at: '2026-06-30T23:59:50Z' });
        assert.strictEqual(status, 400);
        assert.strictEqual(data.id, 'PAST_DATE_NOT_ALLOWED');
    });

    // Verifies: POST /api/add returns 404 for an unknown user
    it('POST /api/add returns 404 for an unknown user', async () => {
        User.findOne.mock.mockImplementation(async () => null);
        const { status, data } = await add(valid);
        assert.strictEqual(status, 404);
        assert.strictEqual(data.id, 'USER_NOT_FOUND');
    });

    // Verifies: POST /api/add returns a clean 500 on a database failure
    it('POST /api/add returns a clean 500 on a database failure', async () => {
        Cost.create.mock.mockImplementation(async () => {
            throw new Error('secret internal detail');
        });
        // Only the generic message may be returned
        const { status, data } = await add(valid);
        assert.strictEqual(status, 500);
        assert.deepStrictEqual(data, { id: 'COST_ADD_ERROR', message: 'Failed to add cost item' });
    });

    // Verifies: POST /api/add rejects malformed JSON and logs the request
    it('POST /api/add rejects malformed JSON and logs the request', async () => {
        const { status, data } = await add('{bad');
        assert.strictEqual(status, 400);
        assert.strictEqual(data.id, 'INVALID_JSON');
        // One entry for the incoming request and one for the error
        assert.strictEqual(Log.create.mock.callCount(), 2);
    });

    // Verifies: POST /api/add rejects a non-JSON Content-Type
    it('POST /api/add rejects a non-JSON Content-Type', async () => {
        const { status, data } = await add('hello', 'text/plain');
        assert.strictEqual(status, 400);
        assert.strictEqual(data.id, 'INVALID_CONTENT_TYPE');
    });

    // Verifies: GET /api/report groups costs by category with the UTC day
    it('GET /api/report groups costs by category with the UTC day', async () => {
        Cost.find.mock.mockImplementation(async () => [
            { category: 'food', sum: 8.5, description: 'milk', created_at: new Date('2026-06-04T23:30:00Z') }
        ]);
        // 23:30 UTC on the 4th must be reported as day 4
        const { status, data } = await report('id=1&year=2026&month=6');
        assert.strictEqual(status, 200);
        const costs = [{ food: [{ sum: 8.5, description: 'milk', day: 4 }] }, ...empty.slice(1)];
        assert.deepStrictEqual(data, { userid: 1, year: 2026, month: 6, costs });
    });

    // Verifies: GET /api/report does not cache the current month
    it('GET /api/report does not cache the current month', async () => {
        await report('id=1&year=2026&month=6');
        assert.strictEqual(Report.findOne.mock.callCount(), 0);
        assert.strictEqual(Report.create.mock.callCount(), 0);
    });

    // Verifies: GET /api/report computes and saves a past month on a cache miss
    it('GET /api/report computes and saves a past month on a cache miss', async () => {
        const { status, data } = await report('id=1&year=2026&month=5');
        assert.strictEqual(status, 200);
        assert.strictEqual(Report.create.mock.callCount(), 1);
        assert.deepStrictEqual(Report.create.mock.calls[0].arguments[0], data);
    });

    // Verifies: GET /api/report serves a past month from the cache without recomputing
    it('GET /api/report serves a past month from the cache without recomputing', async () => {
        const cached = { userid: 1, year: 2026, month: 5, costs: empty };
        Report.findOne.mock.mockImplementation(async () => cached);
        // Neither the costs query nor a new save should happen
        const { status, data } = await report('id=1&year=2026&month=5');
        assert.strictEqual(status, 200);
        assert.deepStrictEqual(data, cached);
        assert.strictEqual(Cost.find.mock.callCount(), 0);
        assert.strictEqual(Report.create.mock.callCount(), 0);
    });

    // Verifies: GET /api/report rejects missing parameters
    it('GET /api/report rejects missing parameters', async () => {
        const { status, data } = await report('id=1');
        assert.strictEqual(status, 400);
        assert.strictEqual(data.id, 'MISSING_PARAMETERS');
    });

    // Verifies: GET /api/report rejects an invalid month
    it('GET /api/report rejects an invalid month', async () => {
        const { status, data } = await report('id=1&year=2026&month=13');
        assert.strictEqual(status, 400);
        assert.strictEqual(data.id, 'INVALID_PARAMETERS');
    });

    // Verifies: GET /api/report returns 404 for an unknown user
    // Query strings that must be rejected before any report is read or cached
    const invalidQueries = [
        'id=1&year=&month=1', 'id=1&year=-5&month=1', 'id=1&year=26&month=1', 'id=1&year=2026.5&month=1',
        'id=1&year=2026&month=', 'id=1&year=2026&month=0', 'id=&year=2026&month=1', 'id=1.5&year=2026&month=1'
    ];
    for (const query of invalidQueries) {
        // Verifies: a 400 response and no access to the reports collection
        it(`GET /api/report rejects ${query}`, async () => {
            const { status, data } = await report(query);
            assert.strictEqual(status, 400);
            assert.strictEqual(data.id, 'INVALID_PARAMETERS');
            assert.ok(data.message);
            // Nothing may be looked up or saved for an invalid request
            assert.strictEqual(Report.findOne.mock.callCount(), 0);
            assert.strictEqual(Report.create.mock.callCount(), 0);
        });
    }

    // Verifies: the default date is the arrival time, even if logging is slow
    it('POST /api/add uses the time the request was received as the default date', async () => {
        // Each log write moves the fake clock forward by five seconds
        Log.create.mock.mockImplementation(async () => mock.timers.setTime(Date.now() + 5000));
        const { status, data } = await add(valid);
        assert.strictEqual(status, 201);
        assert.strictEqual(data.created_at, new Date(NOW).toISOString());
    });

    // Verifies: categories appear in the same order as in the project document
    it('GET /api/report lists the categories in the order of the sample report', async () => {
        const { data } = await report('id=1&year=2026&month=6');
        const order = data.costs.map((entry) => Object.keys(entry)[0]);
        assert.deepStrictEqual(order, ['food', 'education', 'health', 'housing', 'sport']);
    });

    // Verifies: GET /api/report returns 404 for an unknown user
    it('GET /api/report returns 404 for an unknown user', async () => {
        User.findOne.mock.mockImplementation(async () => null);
        const { status, data } = await report('id=1&year=2026&month=5');
        assert.strictEqual(status, 404);
        assert.strictEqual(data.id, 'USER_NOT_FOUND');
    });

    // Verifies: GET /api/report returns a clean 500 on a database failure
    it('GET /api/report returns a clean 500 on a database failure', async () => {
        Cost.find.mock.mockImplementation(async () => {
            throw new Error('secret internal detail');
        });
        // Only the generic message may be returned
        const { status, data } = await report('id=1&year=2026&month=6');
        assert.strictEqual(status, 500);
        assert.deepStrictEqual(data, { id: 'REPORT_ERROR', message: 'Failed to generate report' });
    });
});
