import { NextRequest, NextResponse } from "next/server";
export function proxy(req: NextRequest) {
  const host = req.headers.get("host") ?? "";
  let local = false;
  try {
    local = ["127.0.0.1", "localhost", "[::1]"].includes(
      new URL(`http://${host}`).hostname,
    );
  } catch {}
  if (!local)
    return new NextResponse("此应用仅允许本机访问。", { status: 403 });
  if (req.nextUrl.pathname.startsWith("/api/")) {
    const origin = req.headers.get("origin");
    if (
      req.headers.get("sec-fetch-site") === "cross-site" ||
      (origin && origin !== `http://${host}` && origin !== `https://${host}`)
    )
      return new NextResponse("禁止跨站请求。", { status: 403 });
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && !origin)
      return new NextResponse("缺少来源信息。", { status: 403 });
  }
  return NextResponse.next();
}
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
