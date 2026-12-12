"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, isAbort, type FeedbackMessage } from "@/lib/client";
import { useAdminAccess } from "./access";

/** Loads one administrator route. Data and errors always belong to the current path. */
export function useAdminResource<T>(path: string) {
  const { failure } = useAdminAccess();
  const [loaded, setLoaded] = useState<{ path: string; data: T } | null>(null);
  const [failed, setFailed] = useState<{ path: string; message: FeedbackMessage } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    api<T>(path, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setLoaded({ path, data });
        setFailed(null);
        setLoading(false);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted || isAbort(reason)) return;
        const message = failure(reason);
        setFailed(message === null ? null : { path, message });
        setLoading(false);
      });
    return () => controller.abort();
  }, [path, attempt, failure]);

  const reload = useCallback(() => {
    setFailed(null);
    setLoading(true);
    setAttempt((value) => value + 1);
  }, []);
  /** Replaces or edits the loaded data, unless another path has loaded meanwhile. */
  const update = useCallback((change: (data: T) => T) => {
    setLoaded((current) => (current?.path === path ? { path, data: change(current.data) } : current));
  }, [path]);

  return {
    data: loaded?.path === path ? loaded.data : null,
    error: failed?.path === path ? failed.message : null,
    loading,
    reload,
    update,
  };
}

interface LoadedPages<T> {
  path: string;
  items: T[];
  cursor: string | null;
}

/**
 * Cursor-paged administrator list. `path` carries the filters; changing it aborts both the first page and any
 * "Load more" in flight, so a page from an older query is never appended to a newer one.
 */
export function useAdminPages<T extends { id: string }>(path: string, key: string) {
  const { failure } = useAdminAccess();
  const [loaded, setLoaded] = useState<LoadedPages<T> | null>(null);
  const [failed, setFailed] = useState<{ path: string; message: FeedbackMessage; more: boolean } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const more = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api<Record<string, unknown>>(path, { signal: controller.signal })
      .then((body) => {
        if (controller.signal.aborted) return;
        // A page requested before this reload would continue the previous list.
        more.current?.abort();
        more.current = null;
        setLoadingMore(false);
        setLoaded({ path, ...pageOf<T>(body, key) });
        setFailed(null);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted || isAbort(reason)) return;
        const message = failure(reason);
        setFailed(message === null ? null : { path, message, more: false });
      });
    return () => {
      controller.abort();
      more.current?.abort();
      more.current = null;
      setLoadingMore(false);
    };
  }, [path, key, attempt, failure]);

  const current = loaded?.path === path ? loaded : null;
  const cursor = current?.cursor ?? null;

  const reload = useCallback(() => {
    setFailed(null);
    setAttempt((value) => value + 1);
  }, []);

  async function loadMore() {
    if (!cursor || more.current) return;
    const controller = new AbortController();
    more.current = controller;
    setLoadingMore(true);
    setFailed(null);
    try {
      const body = await api<Record<string, unknown>>(path + (path.includes("?") ? "&" : "?") + "before=" + encodeURIComponent(cursor), { signal: controller.signal });
      if (controller.signal.aborted) return;
      const page = pageOf<T>(body, key);
      setLoaded((value) => {
        if (value?.path !== path || value.cursor !== cursor) return value;
        const known = new Set(value.items.map((item) => item.id));
        return { path, items: [...value.items, ...page.items.filter((item) => !known.has(item.id))], cursor: page.cursor };
      });
    } catch (reason) {
      if (controller.signal.aborted || isAbort(reason)) return;
      const message = failure(reason);
      // A 400 means the cursor item is gone (for example, a deleted account), so retrying starts over.
      const rejected = reason instanceof ApiError && reason.status === 400;
      setFailed(message === null ? null : { path, message, more: !rejected });
    } finally {
      if (more.current === controller) {
        more.current = null;
        setLoadingMore(false);
      }
    }
  }

  /** Drops a handled item. When it was the last one shown and more exist, the list reloads. */
  function remove(id: string) {
    if (current && current.cursor && current.items.every((item) => item.id === id)) reload();
    setLoaded((value) => (value?.path === path ? { ...value, items: value.items.filter((item) => item.id !== id) } : value));
  }

  const error = failed?.path === path ? failed : null;
  return {
    items: current?.items ?? null,
    /** Results of the previous query, shown dimmed while a search is running. */
    previous: current || error ? null : loaded?.items ?? null,
    cursor,
    error: error?.message ?? null,
    loadingMore,
    loadMore,
    reload,
    /** Repeats whichever request failed. */
    retry: () => (error?.more ? void loadMore() : reload()),
    remove,
  };
}

function pageOf<T>(body: Record<string, unknown> | undefined, key: string): { items: T[]; cursor: string | null } {
  const items = body?.[key];
  const cursor = body?.nextCursor;
  return { items: Array.isArray(items) ? (items as T[]) : [], cursor: typeof cursor === "string" ? cursor : null };
}
