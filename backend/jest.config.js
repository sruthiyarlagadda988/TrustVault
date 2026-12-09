export default {
  testEnvironment: 'node',
  transform: {},
  setupFiles: ['<rootDir>/test/setup.js'],
  testMatch: ['<rootDir>/test/**/*.test.js'],
  testTimeout: 30_000,
  clearMocks: true,
  restoreMocks: true,
}
