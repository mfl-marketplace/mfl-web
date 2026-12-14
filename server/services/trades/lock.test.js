const { withTradeLock } = require('./lock');

const later = (ms, value) => new Promise(resolve => setTimeout(() => resolve(value), ms));

describe('withTradeLock', () => {
  it('runs work on one trade one at a time, in order', async () => {
    const log = [];
    const work = (name, ms) => async () => {
      log.push(`${name} start`);
      await later(ms);
      log.push(`${name} end`);
      return name;
    };

    const results = await Promise.all([
      withTradeLock('trade-1', work('a', 20)),
      withTradeLock('trade-1', work('b', 1)),
    ]);

    expect(results).toEqual(['a', 'b']);
    expect(log).toEqual(['a start', 'a end', 'b start', 'b end']);
  });

  it('runs other trades side by side, and goes on after a failure', async () => {
    const log = [];
    const failing = withTradeLock('trade-1', async () => {
      await later(10);
      throw new Error('boom');
    });
    const other = withTradeLock('trade-2', async () => log.push('trade-2'));
    const next = withTradeLock('trade-1', async () => log.push('trade-1 after failure'));

    await expect(failing).rejects.toThrow('boom');
    await Promise.all([other, next]);
    expect(log).toEqual(['trade-2', 'trade-1 after failure']);
  });
});
