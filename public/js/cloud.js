// Requests are serialized so rotating session cookies cannot race within a tab.
let queue = Promise.resolve();
let accountId = null;
export function setCloudAccount(id) {
  accountId = id;
}
export function cloudRequest(action, body, params = {}) {
  const expectedAccount = accountId;
  const operation = queue.then(async () => {
    const query = new URLSearchParams({ action, ...params });
    const response = await fetch(`/api/cloud?${query}`, {
      method: body === undefined ? "GET" : "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        ...(expectedAccount ? { "X-Menu-User": expectedAccount } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined
        ? {}
        : {
            body: JSON.stringify(body),
          }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(
        data.error || "云端请求失败 / Cloud request failed",
      );
      error.status = response.status;
      if (response.status === 401)
        window.dispatchEvent(new Event("cloud-session-expired"));
      throw error;
    }
    return data;
  });
  queue = operation.catch(() => {});
  return operation;
}
