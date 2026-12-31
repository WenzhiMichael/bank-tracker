import { dataSet, environment } from "@/lib/db";
import { demoData } from "@/lib/demo";
import { buildDashboard, monthInToronto } from "@/lib/spending";
import { isConfigured } from "@/lib/plaid";
import { failure } from "@/lib/http";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  try {
    const params = new URL(req.url).searchParams;
    const month = params.get("month") ?? monthInToronto();
    if (month !== "all" && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
      return Response.json({ error: "月份格式无效。" }, { status: 400 });
    const stored = dataSet(),
      demo = params.get("demo") === "true";
    const data = demo ? demoData() : stored;
    return Response.json(
      buildDashboard(
        data,
        month,
        params.get("account") ?? "",
        params.get("currency") ?? "CAD",
        demo ? "demo" : environment(),
        isConfigured(),
      ),
    );
  } catch (error) {
    return failure(error);
  }
}
