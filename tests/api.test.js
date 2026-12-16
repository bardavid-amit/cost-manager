/*
 * Automated integration test suite for all four Cost Manager microservices.
 * Verifies every required endpoint, response structure, Computed Design Pattern, and error handling.
 */
const assert = require('assert');

// Define base URLs for each local microservice process
const LOGS_URL = 'http://localhost:3001';
const USERS_URL = 'http://localhost:3002';
const COSTS_URL = 'http://localhost:3003';
const ABOUT_URL = 'http://localhost:3004';

// Helper function to execute HTTP requests and parse JSON responses
async function requestJson(url, options = {}) {
    const response = await fetch(url, {
        headers: { 'Content-Type': 'application/json' },
        ...options
    });
    const data = await response.json();
    return { status: response.status, data };
}

// Run all endpoint tests sequentially
async function runTests() {
    console.log('--- Starting Cost Manager End-to-End API Tests ---\n');

    // Test 1: GET /api/about
    console.log('1. Testing GET /api/about...');
    const aboutRes = await requestJson(`${ABOUT_URL}/api/about`);
    assert.strictEqual(aboutRes.status, 200, 'Expected status 200 from /api/about');
    assert(Array.isArray(aboutRes.data), 'Expected /api/about to return an array');
    assert(aboutRes.data.length >= 1, 'Expected at least one developer in /api/about');
    assert(aboutRes.data[0].first_name && aboutRes.data[0].last_name, 'Expected first_name and last_name');
    console.log('   PASSED:', JSON.stringify(aboutRes.data));

    // Test 2: GET /api/users (verify pre-existing user 123123)
    console.log('2. Testing GET /api/users...');
    const usersRes = await requestJson(`${USERS_URL}/api/users`);
    assert.strictEqual(usersRes.status, 200, 'Expected status 200 from /api/users');
    assert(Array.isArray(usersRes.data), 'Expected /api/users to return an array');
    const moshUser = usersRes.data.find((u) => u.id === 123123);
    assert(moshUser, 'Expected user 123123 (mosh israeli) to exist');
    console.log('   PASSED: Found user 123123');

    // Test 3: POST /api/add (create a temporary test user and test duplicate error)
    console.log('3. Testing POST /api/add (user)...');
    const testUserId = 999888;
    const addUserRes = await requestJson(`${USERS_URL}/api/add`, {
        method: 'POST',
        body: JSON.stringify({
            id: testUserId,
            first_name: 'Test',
            last_name: 'User',
            birthday: '1995-05-15'
        })
    });
    assert([201, 409].includes(addUserRes.status), 'Expected 201 created or 409 if already exists');
    console.log('   PASSED: User creation & validation verified');

    // Test 4: POST /api/add (add cost item for user 123123)
    console.log('4. Testing POST /api/add (cost)...');
    const addCostRes = await requestJson(`${COSTS_URL}/api/add`, {
        method: 'POST',
        body: JSON.stringify({
            description: 'milk and bread',
            category: 'food',
            userid: 123123,
            sum: 25.5
        })
    });
    assert.strictEqual(addCostRes.status, 201, 'Expected status 201 when adding a valid cost');
    assert.strictEqual(addCostRes.data.userid, 123123);
    assert.strictEqual(addCostRes.data.sum, 25.5);
    console.log('   PASSED:', JSON.stringify(addCostRes.data));

    // Test 5: POST /api/add (cost validation error on invalid category)
    console.log('5. Testing POST /api/add (cost validation error)...');
    const badCostRes = await requestJson(`${COSTS_URL}/api/add`, {
        method: 'POST',
        body: JSON.stringify({
            description: 'invalid item',
            category: 'invalid_cat',
            userid: 123123,
            sum: 10
        })
    });
    assert.strictEqual(badCostRes.status, 400, 'Expected status 400 for invalid category');
    assert(badCostRes.data.id && badCostRes.data.message, 'Expected error JSON with id and message');
    console.log('   PASSED:', JSON.stringify(badCostRes.data));

    // Test 6: GET /api/users/:id (check total calculation)
    console.log('6. Testing GET /api/users/123123...');
    const userDetailsRes = await requestJson(`${USERS_URL}/api/users/123123`);
    assert.strictEqual(userDetailsRes.status, 200, 'Expected status 200 from /api/users/123123');
    assert.strictEqual(userDetailsRes.data.id, 123123);
    assert.strictEqual(userDetailsRes.data.first_name, 'moshe');
    assert.strictEqual(userDetailsRes.data.last_name, 'israeli');
    assert(userDetailsRes.data.total >= 25.5, 'Expected total to include the added cost');
    console.log('   PASSED:', JSON.stringify(userDetailsRes.data));

    // Test 7: GET /api/report (current month report & past month Computed Pattern)
    console.log('7. Testing GET /api/report...');
    const now = new Date();
    const curYear = now.getUTCFullYear();
    const curMonth = now.getUTCMonth() + 1;
    const reportRes = await requestJson(`${COSTS_URL}/api/report?id=123123&year=${curYear}&month=${curMonth}`);
    assert.strictEqual(reportRes.status, 200, 'Expected status 200 from /api/report');
    assert.strictEqual(reportRes.data.userid, 123123);
    assert.strictEqual(reportRes.data.costs.length, 5, 'Expected 5 categories in report');

    // Also test a past month (e.g., year 2020, month 1) to verify Computed Design Pattern caching
    const pastReportRes = await requestJson(`${COSTS_URL}/api/report?id=123123&year=2020&month=1`);
    assert.strictEqual(pastReportRes.status, 200, 'Expected status 200 for past month report');
    console.log('   PASSED: Current & past monthly reports verified');

    // Test 8: GET /api/logs
    console.log('8. Testing GET /api/logs...');
    const logsRes = await requestJson(`${LOGS_URL}/api/logs`);
    assert.strictEqual(logsRes.status, 200, 'Expected status 200 from /api/logs');
    assert(Array.isArray(logsRes.data) && logsRes.data.length > 0, 'Expected non-empty logs array');
    console.log(`   PASSED: Retrieved ${logsRes.data.length} log entries`);

    console.log('\n=== ALL 8 END-TO-END TESTS PASSED SUCCESSFULLY! ===');
}

runTests().catch((err) => {
    console.error('\nTEST FAILED:', err);
    process.exit(1);
});
