import { test } from "node:test";
import assert from "node:assert/strict";
import { collectUpdates, type Page } from "../lib/sync-engine";
import { TransactionsUpdateStatus } from "plaid";
const page = (cursor: string, more = false): Page => ({
  added: [],
  modified: [],
  removed: [],
  next_cursor: cursor,
  has_more: more,
  transactions_update_status: TransactionsUpdateStatus.HistoricalUpdateComplete,
});
test("buffer every page before exposing commit cursor", async () => {
  const cursors: (string | null)[] = [];
  const result = await collectUpdates(null, async (c) => {
    cursors.push(c);
    return c === null ? page("one", true) : page("done");
  });
  assert.deepEqual(cursors, [null, "one"]);
  assert.equal(result.cursor, "done");
  assert.equal(result.pages.length, 2);
});
test("mutation restarts from original cursor and drops partial pages", async () => {
  const cursors: (string | null)[] = [];
  let calls = 0;
  const result = await collectUpdates("start", async (c) => {
    cursors.push(c);
    calls++;
    if (calls === 2)
      throw {
        response: {
          data: { error_code: "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION" },
        },
      };
    return c === "start" ? page(`first-${calls}`, true) : page("end");
  });
  assert.deepEqual(cursors, ["start", "first-1", "start", "first-3"]);
  assert.equal(result.pages.length, 2);
  assert.equal(result.pages[0].next_cursor, "first-3");
});
test("failed pagination never returns an advanced cursor to persist", async () => {
  await assert.rejects(
    collectUpdates("saved", async (c) => {
      if (c === "saved") return page("temporary", true);
      throw new Error("network failed");
    }),
  );
});
