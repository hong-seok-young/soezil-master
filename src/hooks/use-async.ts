/**
 * 화면에서 repo 를 부를 때 쓰는 로더.
 *
 * - 화면에 다시 포커스가 오면 자동으로 재조회한다(다른 화면에서 데이터를 바꿨을 수 있으므로).
 *   단, 마운트 직후 첫 포커스는 건너뛴다. 그렇지 않으면 첫 진입에서 같은 쿼리를 두 번 던진다.
 * - `loading` 은 **첫 결과가 올 때까지만** true 다. 재조회 중에는 이전 데이터를 그대로 보여준다
 *   (매번 스켈레톤으로 돌아가면 포커스마다 화면이 깜빡인다).
 * - deps 가 바뀌어 무효해진 응답은 버린다(늦게 도착한 이전 요청이 최신 데이터를 덮는 사고 방지).
 *
 * React Compiler 규칙(`reactCompiler: true`)을 지키려고 두 가지를 피했다.
 *   1) 렌더 중 ref 읽기/쓰기 → fn 갱신은 effect 에서 한다.
 *   2) effect 본문에서 동기 setState → 조회 함수가 곧바로 await 로 진입한다.
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

export type AsyncResult<T> = {
  data: T | null;
  loading: boolean;
  error: Error | null;
  reload: () => Promise<void>;
};

type State<T> = { data: T | null; loading: boolean; error: Error | null };

function toError(e: unknown): Error {
  return e instanceof Error ? e : new Error(String(e));
}

/**
 * deps 배열을 effect 의존성으로 쓸 수 있는 문자열 키로 바꾼다.
 * 배열 길이가 렌더마다 달라도 안전하고, 렌더 중 계산이지만 순수하다.
 */
function serializeDeps(deps: unknown[] | undefined): string {
  if (!deps || deps.length === 0) return '';
  return deps
    .map((d) => {
      if (d === null) return 'null';
      if (d === undefined) return 'undef';
      if (typeof d === 'object') {
        try {
          return JSON.stringify(d);
        } catch {
          return '[obj]';
        }
      }
      return String(d);
    })
    .join('');
}

export function useAsync<T>(
  fn: () => Promise<T>,
  deps?: unknown[],
  opts?: { refetchOnFocus?: boolean },
): AsyncResult<T> {
  const refetchOnFocus = opts?.refetchOnFocus ?? true;

  const [state, setState] = useState<State<T>>({ data: null, loading: true, error: null });

  // fn 은 보통 인라인 화살표 함수라 매 렌더 새 참조다. 의존성으로 쓰면 무한 루프가 되므로
  // ref 에 담되, 렌더가 아니라 effect 에서 갱신한다. 이 effect 가 아래 조회 effect 보다
  // 먼저 선언돼 있어야(= 먼저 실행돼야) 항상 최신 fn 으로 조회한다.
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });

  const depsKey = serializeDeps(deps);

  const reload = useCallback(async () => {
    try {
      const result = await fnRef.current();
      setState({ data: result, loading: false, error: null });
    } catch (e) {
      setState((prev) => ({ data: prev.data, loading: false, error: toError(e) }));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      try {
        const result = await fnRef.current();
        if (!cancelled) setState({ data: result, loading: false, error: null });
      } catch (e) {
        if (!cancelled) setState((prev) => ({ data: prev.data, loading: false, error: toError(e) }));
      }
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [depsKey]);

  const focusedOnceRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!focusedOnceRef.current) {
        // 마운트 시 위 effect 가 이미 조회했다.
        focusedOnceRef.current = true;
        return;
      }
      if (refetchOnFocus) void reload();
    }, [reload, refetchOnFocus]),
  );

  return { data: state.data, loading: state.loading, error: state.error, reload };
}
