import { test } from "node:test";
import assert from "node:assert/strict";
import { completedLinkResults } from "../lib/link-recovery";

test("a finished bank authorization survives a missing browser callback", () => {
  const results = completedLinkResults([
    {
      link_session_id: "fixture-session",
      finished_at: "2026-10-27T15:00:00Z",
      results: { item_add_results: [{ public_token: "fixture-token" }] },
    },
  ]);
  assert.equal(results.length, 1);
  assert.equal(results[0].linkSessionId, "fixture-session");
});
test("unfinished and empty sessions are never treated as consent", () => {
  assert.deepEqual(
    completedLinkResults([
      {
        link_session_id: "in-progress",
        finished_at: null,
        on_success: { public_token: "fixture-token" },
      },
      { link_session_id: "empty", finished_at: "2026-10-27T15:00:00Z" },
    ]),
    [],
  );
});
test("legacy and current callbacks with the same result are recovered once", () => {
  const results = completedLinkResults([
    {
      link_session_id: "finished",
      finished_at: "2026-10-27T15:00:00Z",
      results: { item_add_results: [{ public_token: "fixture-token" }] },
      on_success: { public_token: "fixture-token" },
    },
  ]);
  assert.equal(results.length, 1);
});
