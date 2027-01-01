export default {
  test: {
    globals: true,
    environment: 'node',
    include: [process.env.NEST_E2E_SPEC ?? 'test/**/*.e2e-spec.ts'],
    pool: 'threads',
  },
};
