// The project pointer is authoritative. A leftover snapshot alone never grants access.
const prefix = "cabinet-studio-project-view-";
const snapshotKey = (token: string) => "cabinet-studio-view-" + token;
export const sampleToken = (id: string) => localStorage.getItem(prefix + id) ?? "";
export const threadKey = (token: string) => "cabinet-studio-thread-" + token;

export function sampleView(token: string) {
  if (!token || !Object.keys(localStorage).some((key) => key.startsWith(prefix) && localStorage.getItem(key) === token))
    return null;
  return JSON.parse(localStorage.getItem(snapshotKey(token)) ?? "null");
}

export function withViews<T>(operation: () => T): Promise<T> {
  return navigator.locks ? navigator.locks.request("cabinet-studio-views", operation) : Promise.resolve(operation());
}

export function publishSample(id: string, expected: string, next: string, view: unknown) {
  return withViews(() => {
    if (sampleToken(id) !== expected) return false;
    if (next) localStorage.setItem(snapshotKey(next), JSON.stringify(view));
    try {
      localStorage.setItem(prefix + id, next);
    } catch (error) {
      if (next) localStorage.removeItem(snapshotKey(next));
      throw error;
    }
    if (expected) {
      localStorage.removeItem(snapshotKey(expected));
      localStorage.removeItem(threadKey(expected));
    }
    return true;
  });
}
