/* Versión de la app. Al publicar un cambio se sube este número: así todos los celulares la renuevan. */
const VERSION = '64';
const CAJA = 'cuadrillas-' + VERSION;
const ARCHIVOS = ['./', 'index.html', 'config.js', 'manifest.webmanifest', 'icono-192.png', 'icono-512.png', 'icono-180.png', 'icono-borde.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CAJA).then(c => c.addAll(ARCHIVOS.map(a => new Request(a, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(l => Promise.all(l.filter(n => n.indexOf('cuadrillas') === 0 && n !== CAJA).map(n => caches.delete(n)))).then(() => self.clients.claim())));
/* La pantalla abre siempre desde el celular, con o sin señal. */
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // config.js trae la dirección del libro: se renueva en cada apertura con señal
  if (/\/config\.js$/.test(new URL(e.request.url).pathname)) e.waitUntil(fetch('config.js', { cache: 'no-cache' }).then(r => r.ok ? caches.open(CAJA).then(c => c.put('config.js', r)) : 0).catch(() => {}));
  e.respondWith(caches.open(CAJA).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});

/* ---- Envío con la app cerrada (Android). El celular llama a «sync» cuando vuelve la señal; si falla, lo repite más tarde. ---- */
function base(f) {
  return new Promise((ok, no) => {
    const r = indexedDB.open('rdc', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('k');
    r.onerror = no;
    r.onsuccess = () => {
      const d = r.result, t = d.transaction('k', 'readwrite'), v = f(t.objectStore('k'));
      t.oncomplete = () => { d.close(); ok(v && v.result); };
      t.onerror = t.onabort = () => { d.close(); no(t.error); };
    };
  });
}
function conTiempo(u, o, ms) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  o.signal = c.signal;
  return fetch(u, o).then(r => r.text()).finally(() => clearTimeout(t));
}
/* Registro de los avisos: qué pasó y a qué hora. Se ve en la app tocando el número de versión. No guarda datos del reporte. */
const anota = t => base(k => { const g = k.get('registro'); g.onsuccess = () => { const l = g.result || []; l.push([Date.now(), t]); k.put(l.slice(-40), 'registro'); }; }).catch(() => {});
const espera = ms => new Promise(r => setTimeout(r, ms));
/* Envía el primero de la cola. Devuelve 'nada', 'bien', 'mal' (el libro lo rechazó) o 'codigo' (cambió el código). */
async function uno() {
  const p = await base(k => k.get('cola'));
  if (!p || !p.tok || !p.cola || !p.cola.length) return 'nada';
  const c = p.cola[0];
  await conTiempo('config.js?p=' + Date.now(), { method: 'HEAD', cache: 'no-store' }, 7000);
  const r = JSON.parse(await conTiempo(p.url, { method: 'POST', body: JSON.stringify({ f: 'enviar', e: { tok: p.tok, dia: c.dia, uid: c.uid, acts: c.acts, otro: c.otro, datos: c.datos, firma: c.firma } }) }, 45000));
  if (r.pin) {   // código cambiado: lo resuelve el líder al abrir la app
    await quita('pendiente');
    await avisa('Su código cambió', 'Toque aquí y escriba el código nuevo para enviar el reporte.', 'rechazo', true);
    return 'codigo';
  }
  if (r.reintentar) throw new Error('ocupado');
  await base(k => {
    const g = k.get('cola');
    g.onsuccess = () => { const q = g.result; if (q) { q.cola = q.cola.filter(z => z.uid !== c.uid); k.put(q, 'cola'); } };
    const h = k.get('hecho');
    h.onsuccess = () => { const x = h.result || { res: {} }; x.res[c.uid] = r.error ? { err: r.error } : { ok: 1 }; if (!r.error) x.r = r; k.put(x, 'hecho'); };
  });
  if (r.error) await avisa('El libro no recibió un reporte', 'Toque aquí para ver por qué.', 'rechazo', true);
  if (!await faltan()) {
    await quita('pendiente');
    if (self.navigator.clearAppBadge) self.navigator.clearAppBadge().catch(() => {});
    if (!r.error && !(await ventanas()).some(w => w.visibilityState === 'visible')) await avisaEnviado();
  }
  (await self.clients.matchAll({ includeUncontrolled: true })).forEach(w => w.postMessage('hecho'));
  return r.error ? 'mal' : 'bien';
}
const ventanas = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => l.filter(w => w.url.split('?')[0].replace(/index\.html$/, '') === self.registration.scope));
/* Avisos del teléfono (solo si el líder los activó). */
/* El ícono va incluido en el aviso: sin señal, el celular no lo podría descargar y el aviso saldría tarde. */
let icono = null;
async function traeIcono() {
  if (icono) return icono;
  const r = await caches.match('icono-192.png', { cacheName: CAJA });
  if (!r) return undefined;
  const b = new Uint8Array(await r.arrayBuffer());
  let t = '';
  for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode.apply(null, b.subarray(i, i + 8192));
  return icono = 'data:image/png;base64,' + btoa(t);
}
const faltan = async () => { const p = await base(k => k.get('cola')); return p && p.tok && p.cola ? p.cola.length : 0; };
/* Los avisos de pendiente se llaman «pendiente-1», «pendiente-2»...: al borrar uno, Chrome elimina después los datos de ese nombre;
 * si el nuevo se llamara igual, quedaría sin datos y ya no respondería al tocarlo ni al borrarlo. */
const esPend = z => z.tag.indexOf('pendiente') === 0;
async function quita(tag, menos) { (await self.registration.getNotifications()).forEach(z => { if ((tag === 'pendiente' ? esPend(z) : z.tag === tag) && z.tag !== menos) z.close(); }); }
let nPend = 0;
const nuevoPend = () => 'pendiente-' + Date.now() + '-' + (++nPend);
async function avisa(t, b, tag, suena) {
  try { await self.registration.showNotification(t, { body: b, tag: tag, renotify: suena, silent: !suena, icon: await traeIcono(), lang: 'es' }); } catch (e) { /* sin permiso */ }
  if (tag.indexOf('pendiente') === 0) await quita('pendiente', tag);   // nunca dos a la vez
}
async function avisaPendiente(suena) {
  const n = await faltan();
  if (!n) return;
  await avisa(n === 1 ? 'Tiene 1 reporte sin enviar' : 'Tiene ' + n + ' reportes sin enviar', 'Cuando tenga señal, toque aquí para enviarlo.', nuevoPend(), suena);
  if (!await faltan()) await quita('pendiente');   // se envió mientras salía el aviso
}
/* Si el líder borra el aviso y todavía hay un reporte sin enviar, vuelve a salir, sin sonido. Se pone de inmediato, con lo mismo que
 * tenía, y después se comprueba: Android duerme al navegador apenas se borra el aviso y no da tiempo de consultar primero. */
self.addEventListener('notificationclose', e => {
  const n = e.notification, t = Date.now();
  if (!esPend(n)) return;
  const pon = o => self.registration.showNotification('Falta enviar su reporte', Object.assign({ body: 'No se ha enviado. Cuando tenga señal, toque aquí.', tag: nuevoPend(), lang: 'es' }, o));
  e.waitUntil(pon({ silent: true, icon: n.icon }).then(() => 'repuesto', x => pon({}).then(() => 'repuesto sin ícono (' + x.name + ')', y => 'NO se pudo reponer: ' + y.name + ' ' + y.message))
    .then(async r => {
      const vistos = (await self.registration.getNotifications()).filter(esPend).length;
      await anota('El teléfono avisó que lo borraron (aviso ' + n.tag.slice(-4) + '). Resultado: ' + r + '. A la vista: ' + vistos + '. Tardó ' + (Date.now() - t) + ' ms');
      if (!await faltan()) await quita('pendiente');
    }).catch(() => {}));
});
/* Uno a la vez con la app. Si la app quedó congelada por detrás con el turno, a los 10 segundos se envía igual: repetir no duplica. */
function turno() {
  let entro = false;
  return self.navigator.locks.request('rdc-envio', { signal: AbortSignal.timeout(10000) }, () => { entro = true; return uno(); })
    .catch(e => { if (entro) throw e; return uno(); });
}
const avisaEnviado = () => avisa('Reporte enviado', 'El libro ya lo recibió. No tiene que hacer nada más.', 'enviado', true);
/* Al tocar el pendiente se envía de una vez, sin abrir la app. El aviso no se quita hasta que el reporte salga. */
async function toca() {
  await avisa('Enviando el reporte…', 'Espere un momento.', nuevoPend(), false);
  let r = 'nada', fin = 'nada';
  try {
    while ((r = await turno()) === 'bien' || r === 'mal') fin = r;
  } catch (e) { /* sin señal: sigue pendiente */ }
  if (r === 'codigo') return;
  const n = await faltan();
  if (!n) { await quita('pendiente'); if (fin !== 'mal') await avisaEnviado(); return; }
  await avisa(n === 1 ? 'Tiene 1 reporte sin enviar' : 'Tiene ' + n + ' reportes sin enviar', 'Todavía no hay buena señal. Cuando vuelva, toque aquí otra vez.', nuevoPend(), false);
}
self.addEventListener('notificationclick', e => {
  e.waitUntil(anota('Tocaron el aviso ' + e.notification.tag.slice(-4)));
  if (esPend(e.notification)) { e.waitUntil(toca()); return; }
  e.notification.close();
  e.waitUntil(ventanas().then(l => l.length ? l[0].focus() : self.clients.openWindow('./')));
});
async function envia() {
  const t0 = Date.now();
  for (let mal = 0; ;) {
    try {
      const r = await turno();
      if (r === 'nada' || r === 'codigo') return;
      mal = 0;
    } catch (e) {
      if (++mal > 4 || Date.now() - t0 > 100000) { await avisaPendiente(true); throw e; }   // el celular lo vuelve a llamar después
      await espera(4000 * mal);
    }
  }
}
self.addEventListener('sync', e => { if (e.tag === 'enviar') e.waitUntil(anota('El teléfono pidió enviar (volvió la señal)').then(envia).then(() => anota('Envío automático terminado'), x => anota('Envío automático no pudo: ' + x.message).then(() => { throw x; }))); });
