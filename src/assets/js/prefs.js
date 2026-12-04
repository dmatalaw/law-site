/* נטען בראש הדף כדי להחיל העדפות נגישות לפני הציור (ללא הבהוב) */
(function () {
  var d = document.documentElement;
  d.classList.add('js');
  try {
    var p = JSON.parse(localStorage.getItem('a11y') || '{}');
    ['contrast', 'links', 'font', 'motion', 'spacing'].forEach(function (k) { if (p[k]) d.classList.add('a11y-' + k); });
    if (p.scale && p.scale !== 100) d.style.fontSize = p.scale + '%';
  } catch (e) { /* storage blocked */ }
})();
