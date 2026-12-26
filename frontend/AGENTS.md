<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Tests

- Pure-logic tests live in `frontend/tests/**/*.test.ts` and run in the `node` environment (Vitest project `unit`).
- Component tests live in `frontend/tests/**/*.test.tsx` and run in `jsdom` (Vitest project `components`), with `@testing-library/react` and `@testing-library/jest-dom/vitest` matchers set up in `frontend/tests/setup.ts`. Do not import matcher setup in individual tests.
- Run everything with `npm test`; run only component tests with `npm test -- --project components`.
