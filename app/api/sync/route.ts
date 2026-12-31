import { syncAll } from "@/lib/plaid";
import { failure } from "@/lib/http";
export async function POST() {
  try {
    return Response.json({ results: await syncAll() });
  } catch (error) {
    return failure(error);
  }
}
