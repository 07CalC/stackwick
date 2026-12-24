import { useEffect, useState } from "react";
import { describeError, type RequestApi } from "./api";

export function useRequest<T>(api: RequestApi, path: string) {
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<{
    path: string;
    version: number;
    data?: T;
    error?: string;
    settled: boolean;
  }>();

  useEffect(() => {
    const controller = new AbortController();
    void api<T>(path, { signal: controller.signal }).then(
      (data) => {
        if (!controller.signal.aborted)
          setState({ path, version, data, settled: true });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState((previous) => ({
          path,
          version,
          data: previous?.path === path ? previous.data : undefined,
          error: describeError(error),
          settled: true,
        }));
      },
    );
    return () => controller.abort();
  }, [api, path, version]);

  const samePath = state?.path === path;
  const current = samePath && state.version === version;
  return {
    data: samePath ? state.data : undefined,
    error: current ? state.error : undefined,
    loading: !current || !state.settled,
    reload: () => setVersion((previous) => previous + 1),
  };
}
