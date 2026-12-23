// Existing route tests select a role with the x-telos-demo-persona fixture. New tests that exercise
// real sign-in set TELOS_ALLOW_DEMO_PERSONAS to "0" so the fixture is refused, as in every real runtime.
process.env.TELOS_ALLOW_DEMO_PERSONAS = "1";
