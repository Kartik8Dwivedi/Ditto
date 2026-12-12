export default {
  test: {
    include: ['tests/**/*.test.ts'],
    pool: 'main',
    workerThreads: false,
  },
};
