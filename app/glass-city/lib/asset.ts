/**
 * 리그·스프라이트 에셋을 같은 출처 프록시로 받아온다.
 *
 * 게임 서버가 CORS 헤더를 안 보내서 브라우저에서 직접 못 받는다. 그래서 같은
 * 출처 프록시(route.ts 참고)를 거쳐 받는다. 이미지 캐시는 avatar·furniture·
 * room-render 가 함께 쓴다 — 아바타 렌더러와 가구 로더가 같은 손 아이템 리그
 * 아틀라스를 둘 다 받아서, 캐시가 갈라져 있으면 같은 그림을 두 번 받는다.
 */

// 리그·스프라이트는 CORS 가 막혀 있어 같은 출처 프록시로 받는다. (route.ts 참고)
export const PROXY = "/glass-city/asset";
export const src = (path: string) => PROXY + (path.startsWith("/") ? path : "/" + path);

const imgCache = new Map<string, Promise<HTMLImageElement>>();

export function loadImg(url: string): Promise<HTMLImageElement> {
  let p = imgCache.get(url);
  if (!p) {
    p = new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = rej;
      img.src = url;
    });
    imgCache.set(url, p);
  }
  return p;
}
