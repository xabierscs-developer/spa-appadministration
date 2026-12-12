export const base = '/api/administration/v1';

export async function api(path, { csrfToken, ...options } = {}) {
  let response;
  try {
    response = await fetch(`${base}${path}`, {
      ...options,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken || '', ...options.headers },
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error('No se pudo conectar con el servicio.');
  }
  if (response.status === 204) return;
  let result;
  try { result = await response.json(); }
  catch { throw new Error('El servicio devolvió una respuesta inesperada.'); }
  if (!response.ok) {
    const error = new Error(result.detail || 'No se pudo completar la solicitud.');
    error.status = response.status;
    throw error;
  }
  return result;
}
