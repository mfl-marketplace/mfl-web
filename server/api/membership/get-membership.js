const { getMembership } = require('../../services/membership');
const { membershipEndpoint } = require('./endpoint');

// GET /api/membership: the plans and the user's membership
module.exports = membershipEndpoint('get', ({ currentUser }) => getMembership({ currentUser }));
