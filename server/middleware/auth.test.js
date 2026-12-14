jest.mock('../api-util/sdk');

const { getSdk, handleError } = require('../api-util/sdk');
const auth = require('./auth');

const currentUser = { id: { uuid: 'user-1' }, type: 'currentUser', attributes: {} };

const run = async () => {
  const req = {};
  const res = {};
  const next = jest.fn();
  await auth(req, res, next);
  return { req, res, next };
};

describe('auth middleware', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('adds the logged-in user to the request', async () => {
    getSdk.mockReturnValue({
      currentUser: { show: () => Promise.resolve({ data: { data: currentUser } }) },
    });

    const { req, next } = await run();

    expect(next).toHaveBeenCalledWith();
    expect(req.currentUser).toBe(currentUser);
    expect(req.tokenUserId).toBe('user-1');
  });

  it('turns logged-out visitors away without logging an error', async () => {
    const forbidden = Object.assign(new Error('Forbidden'), {
      status: 403,
      statusText: 'Forbidden',
      data: {},
    });
    getSdk.mockReturnValue({ currentUser: { show: () => Promise.reject(forbidden) } });

    const { res, next } = await run();

    expect(next).not.toHaveBeenCalled();
    expect(handleError).toHaveBeenCalledWith(res, forbidden, { skipErrorLogging: true });
  });

  it('answers 401 when there is no current user', async () => {
    getSdk.mockReturnValue({ currentUser: { show: () => Promise.resolve({ data: {} }) } });

    const { next } = await run();

    expect(next).not.toHaveBeenCalled();
    expect(handleError.mock.calls[0][1]).toMatchObject({ status: 401 });
  });
});
