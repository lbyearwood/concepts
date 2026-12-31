const text = new TextEncoder();

export async function openClassKey(secret) {
  if (!/^[a-f0-9]{64}$/.test(secret || '')) throw new Error('Missing class key');
  const bytes = Uint8Array.from(secret.match(/../g), s => Number.parseInt(s, 16));
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

function params(group, iv) {
  return { name: 'AES-GCM', iv, additionalData: text.encode('class:v1:' + group.owner_id + ':' + group.id) };
}

export async function sealCode(key, group, code) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt(params(group, iv), key, text.encode(code));
  return btoa(String.fromCharCode(...iv, ...new Uint8Array(bytes)));
}

export async function readCode(key, group) {
  // Classes issued before the dashboard may have only a one-way hash.
  if (!group.code_box) return null;
  const box = Uint8Array.from(atob(group.code_box), x => x.charCodeAt(0));
  const bytes = await crypto.subtle.decrypt(params(group, box.subarray(0, 12)), key, box.subarray(12));
  return new TextDecoder().decode(bytes);
}
