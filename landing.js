/* decantiwine.com landing page: invite codes, email confirmation links, and the "coming soon" note. */
(function () {
  var params = new URLSearchParams(location.search)
  var hash = new URLSearchParams(location.hash.replace(/^#/, ''))

  // Supabase email links (sign-up confirmation) land here. The account is
  // already confirmed by the time the browser arrives; send them to the app.
  var linkError = params.get('error_description') || hash.get('error_description')
  var confirmed =
    hash.has('access_token') || params.has('code') || hash.get('type') === 'signup'
  if (linkError) {
    show('link-error')
  } else if (confirmed) {
    show('confirmed')
  }
  if (linkError || confirmed) {
    // Never leave a token in the address bar or browser history.
    history.replaceState(null, '', location.pathname)
  }

  // Invite links: decantiwine.com/?ref=CODE. Matches normalizeReferralCode in the app.
  var code = String(params.get('ref') || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
  if (/^[A-Z0-9]{6,12}$/.test(code)) {
    var el = document.getElementById('invite-code')
    if (el) el.textContent = code
    show('invite')
  }

  // Until a store listing is live, say so instead of showing empty buttons.
  var appStore = document.getElementById('open-app-store')
  var playStore = document.getElementById('open-play-store')
  var soon = document.getElementById('store-soon')
  if (soon && ((appStore && !appStore.hidden) || (playStore && !playStore.hidden))) {
    soon.hidden = true
  }

  function show(id) {
    var node = document.getElementById(id)
    if (node) node.hidden = false
  }
})()
