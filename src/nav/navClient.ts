import type { NavRequest, NavResponse } from "./protocol";

type Pending = { resolve: (r: NavResponse) => void; reject: (e: Error) => void };

/** Promise wrapper around the navigation worker. Newer requests of the same type supersede older ones. */
export class NavClient {
  private readonly worker = new Worker(new URL("./navWorker.ts", import.meta.url), { type: "module" });
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;

  constructor() {
    this.worker.onmessage = (e: MessageEvent<NavResponse>) => {
      const p = this.pending.get(e.data.id);
      if (!p) return;
      this.pending.delete(e.data.id);
      if (e.data.type === "error") p.reject(new Error(e.data.message));
      else p.resolve(e.data);
    };
  }

  request<T extends NavRequest["type"]>(
    msg: Omit<Extract<NavRequest, { type: T }>, "id">,
  ): Promise<Extract<NavResponse, { type: T }>> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (r: NavResponse) => void, reject });
      this.worker.postMessage({ ...msg, id });
    });
  }

  dispose(): void {
    this.worker.terminate();
  }
}
