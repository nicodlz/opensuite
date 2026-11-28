/** Notify the active boundary even when a caller catches a direct request error. */
export function boundFetch(onUnauthorized: () => void): typeof fetch {
  return async (input, init) => {
    const response = await fetch(input, init);
    if (response.status === 401) onUnauthorized();
    return response;
  };
}
