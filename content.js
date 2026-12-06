// Inject the main aim assist engine into the page (MAIN world) context
(function () {
  'use strict';

  function injectScript(file) {
    const script = document.createElement('script');
    script.setAttribute('type', 'text/javascript');
    script.setAttribute('src', chrome.runtime.getURL(file));
    (document.head || document.documentElement).appendChild(script);
    script.onload = function () {
      script.remove();
    };
  }

  injectScript('suroi_aim_assist.js');
  injectScript('suroi_melee_assist.js');
  injectScript('suroi_frag_assist.js');
  injectScript('suroi_autofire.js');
})();
