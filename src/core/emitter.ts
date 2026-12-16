/** Emisor de eventos tipado y mínimo. */
export class Emitter<E extends Record<string, unknown>> {
  private map = new Map<keyof E, Set<(p: never) => void>>();

  on<K extends keyof E>(type: K, fn: (payload: E[K]) => void): () => void {
    let set = this.map.get(type);
    if (!set) this.map.set(type, (set = new Set()));
    set.add(fn as (p: never) => void);
    return () => set!.delete(fn as (p: never) => void);
  }

  emit<K extends keyof E>(type: K, payload: E[K]) {
    this.map.get(type)?.forEach((fn) => (fn as (p: E[K]) => void)(payload));
  }

  hasListeners(type: keyof E): boolean {
    return (this.map.get(type)?.size ?? 0) > 0;
  }

  clear() {
    this.map.clear();
  }
}
