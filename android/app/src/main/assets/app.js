// Ajustes para la app Android.
// Al abrirse la lista de alumnado, no se enfoca el buscador: así el teclado no tapa la lista.
// Para buscar por nombre basta con tocar la caja de búsqueda.
(function () {
  var jq = window.$j || window.jQuery;
  if (!jq || window.__snAppTeclado) return;
  window.__snAppTeclado = true;
  jq(document).on('select2:open', function () {
    setTimeout(function () {
      var f = document.querySelector('.select2-container--open .select2-search__field');
      if (f && document.activeElement === f) f.blur();
    }, 0);
  });
})();
