/* Compatibility loader: index.html still references /assets/js/app.js.
   These parser-blocking loads preserve the legacy bundle's DOMContentLoaded hooks. */
document.write('<script src="/assets/app.js"></' + 'script>');
document.write('<script src="/assets/js/cloud-bootstrap.js"></' + 'script>');
