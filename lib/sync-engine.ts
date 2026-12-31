import type {
  Transaction as PlaidTransaction,
  RemovedTransaction,
  TransactionsUpdateStatus,
} from "plaid";
export type Page = {
  added: PlaidTransaction[];
  modified: PlaidTransaction[];
  removed: RemovedTransaction[];
  next_cursor: string;
  has_more: boolean;
  transactions_update_status: TransactionsUpdateStatus;
};
export async function collectUpdates(
  startCursor: string | null,
  fetchPage: (cursor: string | null) => Promise<Page>,
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    let cursor = startCursor;
    const pages: Page[] = [];
    try {
      do {
        const page = await fetchPage(cursor);
        pages.push(page);
        cursor = page.next_cursor;
        if (!page.has_more)
          return {
            pages,
            cursor,
            historyStatus: page.transactions_update_status,
          };
      } while (pages.length < 10000);
      throw new Error("同步页数超出范围");
    } catch (error) {
      const code = (error as { response?: { data?: { error_code?: string } } })
        .response?.data?.error_code;
      if (
        code !== "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION" ||
        attempt === 2
      )
        throw error;
    }
  }
  throw new Error("同步失败");
}
