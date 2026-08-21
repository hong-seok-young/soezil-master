/**
 * setInterval 의 React 판. 콜백을 ref 에 담아두므로 매 렌더마다 새 함수를 넘겨도
 * 타이머가 다시 만들어지지 않는다(1초 타이머가 재생성되면 표시가 튄다).
 */
import { useEffect, useRef } from 'react';

/** delay 가 null 이면 멈춘다. 콜백은 항상 최신 참조를 쓴다. */
export function useInterval(callback: () => void, delay: number | null): void {
  const latest = useRef(callback);

  // 렌더 중 ref 를 만지지 않도록 커밋 이후에 갱신한다.
  useEffect(() => {
    latest.current = callback;
  }, [callback]);

  useEffect(() => {
    if (delay === null) return;
    const id = setInterval(() => {
      latest.current();
    }, Math.max(0, delay));
    return () => {
      clearInterval(id);
    };
  }, [delay]);
}
