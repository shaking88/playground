import { NextRequest } from "next/server";

/**
 * 퍼니즈 시티의 리그·스프라이트 파일을 같은 출처로 중계한다.
 *
 * 아바타를 그리려면 리그 JSON(fetch)과 아틀라스 이미지가 필요한데, 퍼니즈 서버가
 * CORS 를 열어두지 않아 다른 출처에서 직접 fetch 하면 막힌다. 그래서 /data 와
 * /assets 아래 파일만 이 라우트로 대신 받아온다(열린 프록시가 되지 않게 범위 제한).
 */

const ORIGIN = "https://city.funiz.com";
const ALLOWED = [/^data\//, /^assets\//];

export async function GET(_req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const rel = path.join("/");

  if (!ALLOWED.some((re) => re.test(rel))) {
    return new Response("Not allowed", { status: 403 });
  }

  const upstream = await fetch(`${ORIGIN}/${rel}`, {
    headers: { Accept: "*/*" },
  });

  if (!upstream.ok) {
    return new Response("Upstream error", { status: upstream.status });
  }

  const body = await upstream.arrayBuffer();
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": upstream.headers.get("Content-Type") ?? "application/octet-stream",
      // 리그·스프라이트는 거의 바뀌지 않으니 넉넉히 캐시한다.
      "Cache-Control": "public, max-age=86400, immutable",
    },
  });
}
