/*
 * Saludo de Navidad y Año Nuevo de CycloNet: ventana modal al abrir la app.
 *
 * El mismo archivo va en todas las apps web y landings, junto a su imagen
 * (saludo-navidad.webp). No depende de nada y se apaga solo por fecha:
 * - Se muestra del 1 de diciembre de 2026 al 6 de enero de 2027 (hora de Colombia).
 * - Una vez al día por navegador, en la pantalla con la que se abre la app.
 * - Para verla de nuevo el mismo día: agregar ?navidad=ver a la dirección.
 *   Después de la fecha final no se muestra de ninguna forma.
 */
(function () {
  'use strict';
  var script = document.currentScript;
  if (!script || !window.HTMLDialogElement || !Element.prototype.attachShadow) return;
  var IMAGEN = new URL('saludo-navidad.webp', script.src).href;
  var CLAVE = 'cyclonet.saludo-navidad';
  var forzar = /[?&]navidad=ver(&|#|$)/.test(location.href);

  // aaaa-mm-dd en Colombia (UTC-5, sin horario de verano)
  var hoy = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
  if (hoy > '2027-01-06') return;
  if (!forzar) {
    if (hoy < '2026-12-01') return;
    if (window.top !== window.self) return; // incrustada en el sitio de otro
    // No interrumpir a quien viene de un correo o de la pasarela de pago
    if (/reset-password|restablecer|verificar|pago/i.test(location.pathname)) return;
    try { if (localStorage.getItem(CLAVE) === hoy) return; } catch (e) { /* sin almacenamiento */ }
  }

  // Luces del árbol, en % de la imagen
  var LUCES = [[70.2, 62.6], [55.8, 63], [67.8, 59.2], [65, 55.4], [35.1, 54.1], [35.6, 49.5], [45.9, 44.9], [55.8, 39.2], [52.3, 28.2], [57.2, 31], [38, 66], [28, 64], [36.9, 44.2], [64.7, 46.6]];

  var CSS = [
    ':host{all:initial}',
    'dialog{padding:0;border:0;background:none;margin:auto;max-width:none;max-height:none;overflow:visible;outline:none;width:min(92vw,520px,calc(92vh*.8));width:min(92vw,520px,calc(92dvh*.8))}',
    'dialog::backdrop{background:rgba(2,10,30,.72);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px)}',
    '.t{position:relative;aspect-ratio:4/5;border-radius:18px;overflow:hidden;background:#06204a;box-shadow:0 24px 70px rgba(0,0,0,.55),0 0 0 1px rgba(255,214,120,.45)}',
    'img,canvas{position:absolute;inset:0;width:100%;height:100%;display:block}canvas{pointer-events:none}',
    'i{position:absolute;width:9%;aspect-ratio:1;margin:-4.5% 0 0 -4.5%;border-radius:50%;pointer-events:none;background:radial-gradient(circle,rgba(255,236,190,.95) 0,rgba(255,190,90,.45) 22%,rgba(255,170,60,0) 65%);animation:l 2.6s ease-in-out infinite}',
    'i.e{left:50%;top:17.3%;width:44%;margin:-22% 0 0 -22%;opacity:.5;animation-duration:3.8s}',
    'button{position:absolute;top:0;right:0;width:52px;height:52px;padding:8px;border:0;background:none;cursor:pointer;outline:none;-webkit-tap-highlight-color:transparent}',
    'button span{display:flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:50%;background:rgba(4,18,43,.78);box-shadow:0 0 0 1.5px rgba(255,255,255,.75)}',
    'button:hover span{background:#a3121f}button:focus-visible span{box-shadow:0 0 0 3px #ffd76a}svg{width:16px;height:16px;display:block}',
    '@media (max-width:560px){button{width:44px;height:44px;padding:6px}button span{width:32px;height:32px}}',
    '@keyframes l{0%,100%{opacity:.1}50%{opacity:.95}}@keyframes a{from{opacity:0;transform:translateY(26px) scale(.94)}}',
    'dialog[open]{animation:a .5s cubic-bezier(.2,.9,.3,1.15)}',
    '@media (prefers-reduced-motion:reduce){dialog[open],i{animation:none}i{display:none}}',
    '@media print{dialog{display:none}}'
  ].join('');

  function nevar(canvas) {
    var x = canvas.getContext('2d'), W = canvas.width = 540, H = canvas.height = 675, copos = [], id;
    for (var k = 0; k < 70; k++) copos.push({ x: Math.random() * W, y: Math.random() * H, r: .8 + Math.random() * 2.4, f: Math.random() * 6.3 });
    var antes = performance.now();
    (function cuadro(t) {
      var d = Math.min(50, Math.max(0, t - antes)) / 16.7; antes = t;
      x.clearRect(0, 0, W, H); x.fillStyle = '#fff';
      copos.forEach(function (c) {
        c.y += (.35 + c.r * .32) * d; c.x += Math.sin(t / 1400 + c.f) * .35 * d;
        if (c.y > H + 4) { c.y = -4; c.x = Math.random() * W; }
        x.globalAlpha = .35 + c.r * .18; x.beginPath(); x.arc(c.x, c.y, c.r, 0, 6.3); x.fill();
      });
      id = requestAnimationFrame(cuadro);
    })(antes);
    return function () { cancelAnimationFrame(id); };
  }

  function mostrar(img) {
    var host = document.createElement('div'), raiz = host.attachShadow({ mode: 'open' });
    host.id = 'cyclonet-saludo-navidad';
    raiz.innerHTML = '<style>' + CSS + '</style><dialog aria-label="Saludo de Navidad de CycloNet"><div class="t"><canvas></canvas>'
      + '<button type="button" aria-label="Cerrar" title="Cerrar"><span><svg viewBox="0 0 16 16" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13"/></svg></span></button></div></dialog>';
    var dialogo = raiz.querySelector('dialog'), tarjeta = raiz.querySelector('.t'), canvas = raiz.querySelector('canvas');
    img.alt = 'Feliz Navidad y próspero Año Nuevo. Gracias por crecer con nosotros. CycloNet.';
    tarjeta.insertBefore(img, canvas);
    LUCES.concat([null]).forEach(function (p) {
      var l = document.createElement('i');
      if (p) { l.style.left = p[0] + '%'; l.style.top = p[1] + '%'; l.style.animationDelay = -Math.random() * 2.6 + 's'; } else l.className = 'e';
      tarjeta.insertBefore(l, canvas);
    });
    var parar = matchMedia('(prefers-reduced-motion: reduce)').matches ? function () {} : nevar(canvas);
    dialogo.addEventListener('close', function () { parar(); host.remove(); });
    dialogo.addEventListener('click', function (e) { if (e.target === dialogo) dialogo.close(); });
    // Que los atajos de teclado de la app no reaccionen mientras está abierta
    dialogo.addEventListener('keydown', function (e) { e.stopPropagation(); });
    raiz.querySelector('button').addEventListener('click', function () { dialogo.close(); });
    document.body.appendChild(host);
    dialogo.showModal();
    try { localStorage.setItem(CLAVE, hoy); } catch (e) { /* sin almacenamiento */ }
  }

  function iniciar() {
    var img = new Image();
    // Si la imagen no carga (sin internet), la app abre como siempre
    img.onload = function () { setTimeout(function () { mostrar(img); }, 400); };
    img.src = IMAGEN;
  }
  if (document.readyState === 'complete') iniciar(); else window.addEventListener('load', iniciar);
})();
