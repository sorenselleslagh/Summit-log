// SummitLog — log, map areas, and optional local display name. Text is rendered as text.
var Lgc = window.SummitLogLogic;
var Store = window.SummitLogStorage;
var Over = window.SummitLogOverpass;
var Col = window.SummitCollections;
var Partners = window.SummitPartners;
var Photos = window.SummitPhotos;

var FEATURES = { exploreSheet: false };
if (!FEATURES.exploreSheet) document.documentElement.classList.add('explore-sheet-off');

var items = [];
var mineSegment = 'planned';
var mineKinds = {};
var planStages = {};
var logbookView = 'timeline';
var collageLayouts = [];
var collageWidth = 0;
var collageWindow = '';
var collageResize = null;
var collageScrollBound = false;
var collageOpen = null;
var calendarCursor = new Date();
var calendarTouched = false;
var donePromptId = '';
var activePlanId = '';
var peakPhotos = {};
var userLocation = null;
var sourcedLists = [];
var activeCollectionId = '';
var sheetSnap = 'peek';
var sheetMode = 'home';
var exploreHist = { collection: false, peak: false };
var nearNote = '';
var partnerReturn = 'search';
var partnerPosts = [];
var memberships = [];
var objectiveCatalog = [];
var activeObjective = null;
var activePerson = null;
var joinFormOpen = false;
var suggestionIndex = -1;
var currentUser = '';
var map;
var markers = [];
var areaLayers = [];
var osmMarkers = [];
var editingId = null;
var editingList = 'log';
var collectionData = null;
var deferredInstall = null;

var areas = [
  { name: 'Mont Blanc Massif', type: 'Mountain range', lat: 45.8326, lng: 6.8652, radius: 18000 },
  { name: 'Matterhorn area', type: 'Mountain range', lat: 45.9763, lng: 7.6586, radius: 12000 },
  { name: 'Fontainebleau', type: 'Bouldering', lat: 48.404, lng: 2.7, radius: 15000 },
  { name: 'Alps (central)', type: 'Mountain range', lat: 46.5, lng: 9.5, radius: 80000 }
];

function el(tag, props) {
  var node = document.createElement(tag);
  var children = Array.prototype.slice.call(arguments, 2);
  if (props) {
    Object.keys(props).forEach(function (key) {
      var value = props[key];
      if (value == null || value === false) return;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = String(value);
      else node.setAttribute(key, String(value));
    });
  }
  children.forEach(function (child) {
    if (child == null || child === false) return;
    if (Array.isArray(child)) {
      child.forEach(function (nested) {
        if (nested) node.appendChild(nested);
      });
      return;
    }
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  });
  return node;
}

function fill(parent, children) {
  parent.replaceChildren.apply(parent, children.filter(function (child) {
    return child != null && child !== false;
  }));
}

function saveItems() { items = Store.saveItems(items); }
function doneItems() { return items.filter(function (item) { return item.status !== 'planned'; }); }
function plannedItems() { return items.filter(function (item) { return item.status === 'planned'; }); }

var accountButtonBound = false;

function reloadPersonal(userId) {
  var next = userId || '';
  var changed = Store.setOwner ? Store.setOwner(next) : false;
  if (window.SummitPhotos && SummitPhotos.setOwner) SummitPhotos.setOwner(next);
  if (!changed) return;
  items = Store.loadItems();
  partnerPosts = Store.loadPosts();
  memberships = Store.loadMemberships();
  currentUser = Store.getDisplayName();
  if (window.SummitChat && SummitChat.clearAvatarCache) SummitChat.clearAvatarCache();
  renderMine();
  refreshAccountButton();
  if (window.SummitProfile && SummitProfile.reload) SummitProfile.reload();
  if (window.SummitDiscover && SummitDiscover.reload) SummitDiscover.reload();
}

function refreshAccountButton() {
  var button = document.getElementById('logout-btn');
  var avatar = document.getElementById('profile-btn');
  var mapAvatar = document.getElementById('map-profile');
  var label = document.getElementById('user-display');
  var accountUser = window.SummitAccount && SummitAccount.user ? SummitAccount.user() : null;
  var name = currentUser || (accountUser && accountUser.displayName) || '';
  if (label) label.textContent = name;
  function paint(node) {
    if (!node) return;
    if (window.SummitChat && SummitChat.paintAvatar) SummitChat.paintAvatar(node, accountUser ? accountUser.id : '', name || 'You');
    else node.textContent = name ? yourInitials() : 'You';
  }
  paint(avatar);
  paint(mapAvatar);
  if (!button) return;
  if (window.SummitAccount && SummitAccount.configured()) {
    button.textContent = SummitAccount.user() ? 'Sign out' : 'Sign in';
    return;
  }
  button.textContent = currentUser ? 'Sign out' : 'Sign in';
}

items = Store.loadItems();
partnerPosts = Store.loadPosts();
memberships = Store.loadMemberships();
currentUser = Store.getDisplayName();

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js', { scope: './' }).catch(function () {
    // file:// and some private modes cannot install a worker. The page still runs.
  });
}

function updateOfflineBanner() {
  var banner = document.getElementById('offline-banner');
  if (!banner) return;
  banner.classList.toggle('hidden', navigator.onLine);
}

function redrawTiles() {
  if (!map) return;
  map.eachLayer(function (layer) {
    if (typeof layer.redraw === 'function' && typeof layer.getTileUrl === 'function') layer.redraw();
  });
}

// ---- Auth ----
function setScreen(mode) {
  var root = document.documentElement;
  root.classList.remove('boot-hold', 'boot-app', 'show-intro', 'show-login', 'show-name');
  var screenClass = mode === 'app' ? 'boot-app' : mode === 'login' ? 'show-login' : mode === 'name' ? 'show-name' : 'show-intro';
  root.classList.add(screenClass);
  document.getElementById('intro-screen').classList.toggle('hidden', mode !== 'intro');
  document.getElementById('login-screen').classList.toggle('hidden', mode !== 'login');
  var names = document.getElementById('name-screen');
  if (names) names.classList.toggle('hidden', mode !== 'name');
  document.getElementById('app').classList.toggle('hidden', mode !== 'app');
}

function showNameGate(user) {
  setScreen('name');
  var first = document.getElementById('name-first');
  var last = document.getElementById('name-last');
  if (first && !first.value && user && user.firstName) first.value = user.firstName;
  if (last && !last.value && user && user.lastName) last.value = user.lastName;
}

function accountSnapshot() {
  return {
    items: items,
    memberships: memberships,
    level: Store.getLevel(),
    displayName: Store.getDisplayName() || currentUser,
    onApply: function (next) {
      items = Store.saveItems(next);
      renderMine();
    },
    listPhotos: function () {
      if (!Photos || !Photos.list) return Promise.resolve([]);
      var done = items.filter(function (item) { return item.status !== 'planned'; }).slice(0, 20);
      return Promise.all(done.map(function (item) {
        return Photos.list(item.id).then(function (rows) {
          return (rows || []).slice(0, 2).map(function (row) {
            return { itemId: item.id, id: row.id, blob: row.blob };
          });
        }, function () { return []; });
      })).then(function (groups) {
        var flat = [];
        groups.forEach(function (group) { group.forEach(function (row) { if (row && row.blob) flat.push(row); }); });
        return flat.slice(0, 20);
      });
    }
  };
}

function showApp() {
  setScreen('app');
  watchChrome();
  refreshAccountButton();
  updateOfflineBanner();
  initMap();
  renderMine();
  selectTab(window.SummitAccount && SummitAccount.configured() && SummitAccount.user() ? 'explore' : 'plan');
  renderFamous();
  rebuildObjectives();
  loadCollections();
  loadPeakPhotos();
  fillLevelForm();
  if (window.SummitAccount) {
    bindAccountWatcher();
    SummitAccount.boot(accountSnapshot).then(function (sessionUser) {
      refreshAccountButton();
      if (sessionUser && sessionUser.recovery) {
        paintAuthMode('recovery');
        return;
      }
      if (sessionUser && sessionUser.needsName) {
        showNameGate(sessionUser);
        return;
      }
      if (window.SummitChat) SummitChat.start();
    });
  }
}

var pendingEmail = '';
var authChosen = false;

function authStatus(text) {
  var status = document.getElementById('magic-status');
  if (status) status.textContent = text || '';
}

function authFailureText(result, fallback) {
  var message = result && result.message ? String(result.message) : '';
  if (result && result.reason === 'unauthorized') {
    var lead = message || 'Email address not authorized';
    return lead + ' The built-in email sender only delivers to members of this Supabase project until custom SMTP is turned on, so no confirmation was sent.';
  }
  if (result && result.reason === 'rate') return message || 'Too many emails were requested. Wait a minute, then try again.';
  if (result && result.reason === 'exists') return message || 'That email already has an account. Sign in instead.';
  if (result && result.reason === 'email') return message || 'Enter an email address that can receive mail.';
  if (result && result.reason === 'sdk') return message || 'The account service did not load. Check your connection and try again.';
  if (message) return message;
  return fallback;
}

var resendReadyAt = 0;
var resendTimer = null;

function clearResendCooldown() {
  resendReadyAt = 0;
  clearTimeout(resendTimer);
  resendTimer = null;
  var button = document.getElementById('auth-resend');
  if (button) {
    button.disabled = false;
    button.textContent = 'Resend email';
  }
  var wait = document.getElementById('auth-resend-wait');
  if (wait) wait.textContent = '';
}

function startResendCooldown(seconds) {
  resendReadyAt = Date.now() + seconds * 1000;
  clearTimeout(resendTimer);
  function tick() {
    var left = Math.ceil((resendReadyAt - Date.now()) / 1000);
    var button = document.getElementById('auth-resend');
    var wait = document.getElementById('auth-resend-wait');
    if (left <= 0) {
      clearResendCooldown();
      return;
    }
    if (button) {
      button.disabled = true;
      button.textContent = 'Resend email (' + left + 's)';
    }
    if (wait) wait.textContent = 'You can send another email in ' + left + ' seconds.';
    resendTimer = setTimeout(tick, 1000);
  }
  tick();
}

function showPending(email, justSent) {
  pendingEmail = email || pendingEmail;
  var copy = document.getElementById('auth-pending-copy');
  if (copy) copy.textContent = 'Open the confirmation link, then come back here and sign in.';
  var address = document.getElementById('auth-pending-address');
  if (address) address.textContent = pendingEmail || '';
  authStatus('');
  paintAuthMode('pending');
  if (justSent) startResendCooldown(60);
  else clearResendCooldown();
}

function paintAuthMode(mode) {
  authChosen = true;
  var name = mode || 'register';
  var ids = {
    register: 'auth-register',
    signin: 'auth-signin',
    forgot: 'auth-forgot-panel',
    pending: 'auth-pending',
    offline: 'auth-offline',
    recovery: 'auth-recovery'
  };
  Object.keys(ids).forEach(function (key) {
    var node = document.getElementById(ids[key]);
    if (node) node.classList.toggle('hidden', key !== name);
  });
  var social = name === 'register' || name === 'signin';
  var flags = window.SUMMIT_CONFIG && SUMMIT_CONFIG.authProviders ? SUMMIT_CONFIG.authProviders : {};
  var googleOn = social && !!(window.SummitAccount && SummitAccount.configured() && flags.google === true);
  var google = document.getElementById('google-login');
  if (google) google.classList.toggle('hidden', !googleOn);
  var orLine = document.getElementById('auth-or');
  if (orLine) orLine.classList.toggle('hidden', !googleOn);
  var lead = document.getElementById('login-lead');
  var leads = {
    register: 'Create an account to open your log.',
    signin: 'Welcome back. Your log is saved on this account.',
    forgot: 'We email a link so you can choose a new password.',
    pending: 'Confirm your email to finish creating the account.',
    offline: 'Connect to create your account.',
    recovery: 'Choose a new password. Then you land on Explore.'
  };
  if (lead) lead.textContent = leads[name] || leads.register;
  setScreen('login');
}

function bindAccountWatcher() {
  if (accountButtonBound || !window.SummitAccount || !SummitAccount.onChange) return;
  accountButtonBound = true;
  SummitAccount.onChange(function (sessionUser) {
    reloadPersonal(sessionUser ? sessionUser.id : '');
    if (sessionUser && sessionUser.displayName && sessionUser.firstName && sessionUser.lastName) {
      currentUser = Store.setDisplayName(sessionUser.displayName);
    }
    refreshAccountButton();
    if (!sessionUser) return;
    if (sessionUser.recovery) {
      paintAuthMode('recovery');
      return;
    }
    if (!document.getElementById('app').classList.contains('hidden')) {
      if (sessionUser.needsName) showNameGate(sessionUser);
      return;
    }
    if (sessionUser.needsName) {
      showNameGate(sessionUser);
      return;
    }
    showApp();
  });
}

function showLogin() {
  setScreen('login');
}

function showIntro(replay) {
  setScreen('intro');
  var back = document.getElementById('intro-back');
  if (back) back.classList.toggle('hidden', !replay);
  ensureIntroArt();
}

document.getElementById('start-logging').addEventListener('click', function () {
  Store.dismissIntro();
  if (window.SummitAccount && SummitAccount.configured()) {
    if (!navigator.onLine && !SummitAccount.hasCachedSession()) {
      paintAuthMode('offline');
      return;
    }
    if (SummitAccount.user() || (!navigator.onLine && SummitAccount.hasCachedSession())) {
      showApp();
      return;
    }
    paintAuthMode('register');
    return;
  }
  showApp();
});

document.getElementById('intro-back').addEventListener('click', function () {
  showApp();
});

document.getElementById('google-login').addEventListener('click', function () {
  if (window.SummitAccount && SummitAccount.configured()) {
    if (!navigator.onLine) {
      paintAuthMode('offline');
      return;
    }
    SummitAccount.signInWithProvider('google').then(function (result) {
      if (result && !result.ok) authStatus('Google sign-in is not switched on for this project yet.');
    });
    return;
  }
  alert('Google login coming soon.\n\nFor now, use any username and password below.');
});

document.getElementById('auth-to-signin').addEventListener('click', function () {
  var email = document.getElementById('magic-email');
  var signin = document.getElementById('signin-email');
  if (email && signin && email.value) signin.value = email.value;
  authStatus('');
  paintAuthMode('signin');
});
document.getElementById('auth-to-register').addEventListener('click', function () {
  var email = document.getElementById('magic-email');
  var signin = document.getElementById('signin-email');
  if (email && signin && signin.value) email.value = signin.value;
  authStatus('');
  paintAuthMode('register');
});
document.getElementById('auth-forgot').addEventListener('click', function () {
  var signin = document.getElementById('signin-email');
  var reset = document.getElementById('reset-email');
  if (signin && reset && signin.value) reset.value = signin.value;
  authStatus('');
  paintAuthMode('forgot');
});
document.getElementById('auth-forgot-back').addEventListener('click', function () {
  authStatus('');
  paintAuthMode('signin');
});
document.getElementById('auth-pending-signin').addEventListener('click', function () {
  var signin = document.getElementById('signin-email');
  if (signin && pendingEmail) signin.value = pendingEmail;
  authStatus('');
  paintAuthMode('signin');
});
document.getElementById('auth-pending-register').addEventListener('click', function () {
  authStatus('');
  clearResendCooldown();
  paintAuthMode('register');
});
document.getElementById('auth-retry').addEventListener('click', function () {
  if (!navigator.onLine) {
    authStatus('Still offline. Connect, then try again.');
    return;
  }
  authStatus('');
  paintAuthMode('register');
});
document.getElementById('register-send').addEventListener('click', function () {
  if (!window.SummitAccount) return;
  var button = document.getElementById('register-send');
  var email = document.getElementById('magic-email').value;
  var first = document.getElementById('magic-first').value;
  var last = document.getElementById('magic-last').value;
  var password = document.getElementById('register-password').value;
  if (button) button.disabled = true;
  authStatus('Creating your account…');
  SummitAccount.registerWithEmail(email, password, first, last).then(function (result) {
    if (button) button.disabled = false;
    if (result && result.ok && result.pending) {
      showPending(result.email || email, true);
      return;
    }
    if (result && result.ok) return;
    if (result && result.reason === 'name') authStatus('Enter your first name and your last name.');
    else if (result && result.reason === 'email' && !(result && result.message)) authStatus('Enter the email address for this account.');
    else if (result && result.reason === 'password') authStatus('Use a password of at least 8 characters.');
    else if (result && result.reason === 'offline') paintAuthMode('offline');
    else authStatus(authFailureText(result, 'The account could not be created. Nothing was sent.'));
  }, function (err) {
    if (button) button.disabled = false;
    authStatus(err && err.message ? String(err.message) : 'The account could not be created. Nothing was sent.');
  });
});
document.getElementById('password-signin').addEventListener('click', function () {
  if (!window.SummitAccount) return;
  var email = document.getElementById('signin-email').value;
  var password = document.getElementById('signin-password').value;
  SummitAccount.signInWithPassword(email, password).then(function (result) {
    if (result && result.ok) return;
    if (result && result.reason === 'confirm') {
      showPending(result.email || email, false);
      var copy = document.getElementById('auth-pending-copy');
      if (copy) copy.textContent = 'Confirm this address before signing in. Open the link in your email, or send a new one.';
      return;
    }
    if (result && result.reason === 'offline') paintAuthMode('offline');
    else if (result && result.message) authStatus(authFailureText(result, 'That email and password did not match. You can reset the password or create an account.'));
    else authStatus('That email and password did not match. You can reset the password or create an account.');
  }, function (err) {
    authStatus(err && err.message ? String(err.message) : 'Sign-in did not finish. Try again.');
  });
});
document.getElementById('auth-reset').addEventListener('click', function () {
  if (!window.SummitAccount) return;
  var email = document.getElementById('reset-email').value;
  SummitAccount.resetPassword(email).then(function (result) {
    if (result && result.ok) authStatus('If an account uses that email, a reset link is on its way. Open it, choose a new password, then sign in.');
    else if (result && result.reason === 'email' && !(result && result.message)) authStatus('Enter the email address on the account.');
    else if (result && result.reason === 'offline') paintAuthMode('offline');
    else authStatus(authFailureText(result, 'The reset link could not be sent. You can try again, or create an account.'));
  }, function (err) {
    authStatus(err && err.message ? String(err.message) : 'The reset link could not be sent.');
  });
});
document.getElementById('auth-resend').addEventListener('click', function () {
  if (!window.SummitAccount) return;
  if (Date.now() < resendReadyAt) return;
  var button = document.getElementById('auth-resend');
  var email = pendingEmail || (document.getElementById('magic-email') && document.getElementById('magic-email').value);
  if (button) button.disabled = true;
  SummitAccount.resendConfirmation(email).then(function (result) {
    if (result && result.ok) {
      authStatus('A new confirmation email is on its way to ' + email + '. Check your spam folder too.');
      startResendCooldown(60);
      return;
    }
    if (button) button.disabled = false;
    if (result && result.reason === 'offline') paintAuthMode('offline');
    else authStatus(authFailureText(result, 'The email could not be sent. Check the address, or go back and sign in.'));
  }, function (err) {
    if (button) button.disabled = false;
    authStatus(err && err.message ? String(err.message) : 'The email could not be sent.');
  });
});
document.getElementById('auth-recovery-save').addEventListener('click', function () {
  if (!window.SummitAccount) return;
  var password = document.getElementById('recovery-password').value;
  SummitAccount.updatePassword(password).then(function (result) {
    if (result && result.ok) return;
    if (result && result.reason === 'password') authStatus('Use a password of at least 8 characters.');
    else authStatus('The password could not be saved. Try again.');
  });
});

document.getElementById('name-save').addEventListener('click', function () {
  var first = document.getElementById('name-first');
  var last = document.getElementById('name-last');
  var status = document.getElementById('name-status');
  if (!window.SummitAccount || !SummitAccount.saveNames) return;
  SummitAccount.saveNames(first ? first.value : '', last ? last.value : '').then(function (result) {
    if (!result || !result.ok) {
      if (status) status.textContent = result && result.reason === 'name'
        ? 'Enter both your first name and your last name.'
        : 'The name could not be saved. Try again.';
      return;
    }
    currentUser = Store.setDisplayName(result.displayName);
    refreshAccountButton();
    showApp();
  });
});

document.getElementById('login-btn').addEventListener('click', function () {
  var username = document.getElementById('login-username').value.trim().slice(0, 80);
  // Demo only: the password is not checked and is not stored. The name is a label.
  if (!username) {
    alert('Please enter a username');
    return;
  }
  currentUser = Store.setDisplayName(username);
  showApp();
});

document.getElementById('login-back').addEventListener('click', function () {
  showApp();
});

document.getElementById('login-password').addEventListener('keydown', function (event) {
  if (event.key === 'Enter') document.getElementById('login-btn').click();
});

document.getElementById('profile-btn').addEventListener('click', function () {
  selectTab('profile');
});
function openChatFromBar() {
  if (window.SummitChat) SummitChat.openInbox();
}
var chatOpen = document.getElementById('chat-open');
if (chatOpen) chatOpen.addEventListener('click', openChatFromBar);
var mapChat = document.getElementById('map-chat');
if (mapChat) mapChat.addEventListener('click', function (event) {
  event.preventDefault();
  openChatFromBar();
});
var mapProfile = document.getElementById('map-profile');
if (mapProfile) mapProfile.addEventListener('click', function () { selectTab('profile'); });

document.getElementById('connections').addEventListener('click', function (event) {
  var button = event.target.closest ? event.target.closest('button[data-connect]') : null;
  if (!button) return;
  alert(button.getAttribute('data-connect') + ' is coming soon and requires an account.');
});

document.getElementById('logout-btn').addEventListener('click', function () {
  if (window.SummitAccount && SummitAccount.configured()) {
    if (SummitAccount.user()) {
      SummitAccount.signOut().then(function () {
        refreshAccountButton();
        paintAuthMode('signin');
      });
    } else paintAuthMode('register');
    return;
  }
  if (!currentUser) {
    showLogin();
    return;
  }
  currentUser = '';
  Store.clearDisplayName();
  refreshAccountButton();
});

// ---- Tabs ----
function fitMap() {
  if (!document.documentElement.classList.contains('explore-map')) return;
  sizeExploreMap();
}

function watchChrome() {
  var mainEl = document.querySelector('#app main');
  if (!mainEl || mainEl.dataset.chromeWatch) return;
  mainEl.dataset.chromeWatch = '1';
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(function () { fitMap(); }).observe(mainEl);
  }
  window.addEventListener('resize', fitMap);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', fitMap);
}

function selectTab(name) {
  var currentBtn = document.querySelector('#app > nav button.active');
  var sameTab = currentBtn && currentBtn.dataset.tab === name;
  if (window.SummitChat && SummitChat.isOpen && SummitChat.isOpen()) {
    SummitChat.hideMessages();
    if (sameTab) return;
  }
  dismissPeakPage();
  if (name !== 'explore') leaveExploreMap();
  if (name !== 'logbook') dismissCollage();
  if (name !== 'plan' && name !== 'logbook' && form) form.classList.add('hidden');
  document.querySelectorAll('#app > nav button').forEach(function (item) {
    item.classList.toggle('active', item.dataset.tab === name);
  });
  document.querySelectorAll('.tab').forEach(function (section) {
    section.classList.toggle('hidden', section.id !== name);
  });
  var mainEl = document.querySelector('#app main');
  if (mainEl) mainEl.scrollTop = 0;
  if (name === 'explore') enterExploreMap();
  if (name === 'plan') showPlanHome();
  if (name === 'logbook') {
    showLogbookHome();
    renderLogbook();
  }
  if (name === 'partners') showPartnerSearch();
  if (name === 'profile' && window.SummitProfile) SummitProfile.openOwn();
}

function exploreSheetOn() {
  return FEATURES.exploreSheet === true;
}

function showAlps() {
  if (!map) return;
  map.fitBounds([[43.6, 5.0], [48.3, 16.5]], {
    paddingTopLeft: [12, 112],
    paddingBottomRight: [12, 120],
    animate: false
  });
}

function enterExploreMap() {
  document.documentElement.classList.toggle('explore-sheet-off', !exploreSheetOn());
  document.documentElement.classList.add('explore-map');
  initMap();
  setMapGestures(true);
  sizeExploreMap();
  showAlps();
  sheetSnap = sheetSnap || 'peek';
  renderExploreSheet();
  applySheetSnap(false);
  if (window.SummitDiscover && SummitDiscover.place) SummitDiscover.place();
  if (window.SummitRanges) {
    if (SummitRanges.warm) SummitRanges.warm();
    SummitRanges.ensureDisplay(function (peaks) {
      (peaks || []).forEach(rememberPeakKeys);
      indexPeakRanks(peaks);
      if (map) updateMapMarkers();
    });
  }
  setTimeout(function () {
    sizeExploreMap();
    showAlps();
  }, 80);
}

function leaveExploreMap() {
  document.documentElement.classList.remove('explore-map', 'explore-peak');
  var app = document.getElementById('app');
  if (app) {
    app.style.marginTop = '';
    app.style.height = '';
  }
  setMapGestures(false);
}

document.querySelectorAll('#app > nav button').forEach(function (btn) {
  btn.addEventListener('click', function () { selectTab(btn.dataset.tab); });
});

// ---- Intro cards ----
var introArtLoaded = false;

function ensureIntroArt() {
  if (introArtLoaded) return;
  var slot = document.getElementById('intro-art');
  if (!slot) return;
  var src = slot.getAttribute('data-src') || 'illustrations/mountain.svg';
  fetch(src).then(function (response) {
    if (!response.ok) throw new Error('missing art');
    return response.text();
  }).then(function (text) {
    var doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    var svg = doc.querySelector('svg');
    if (!svg || doc.querySelector('parsererror')) return;
    svg.setAttribute('aria-hidden', 'true');
    slot.replaceChildren(document.importNode(svg, true));
    introArtLoaded = true;
  }).catch(function () {
    slot.replaceChildren(el('p', { class: 'muted', text: 'Mountain' }));
  });
}

function introSlides() {
  return Array.prototype.slice.call(document.querySelectorAll('.intro-slide'));
}

function updateIntroDots(index) {
  document.querySelectorAll('.intro-dot').forEach(function (dot, i) {
    var on = i === index;
    dot.classList.toggle('active', on);
    dot.setAttribute('aria-selected', on ? 'true' : 'false');
  });
}

function activeIntroIndex() {
  var scroller = document.getElementById('intro-cards');
  var slides = introSlides();
  var best = 0;
  var bestDist = Infinity;
  slides.forEach(function (slide, i) {
    var dist = Math.abs(slide.offsetLeft - scroller.scrollLeft);
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  });
  return best;
}

function setIntroSlide(index) {
  var scroller = document.getElementById('intro-cards');
  var slides = introSlides();
  if (!slides.length) return;
  var next = (index + slides.length) % slides.length;
  scroller.scrollTo({ left: slides[next].offsetLeft, behavior: 'smooth' });
  updateIntroDots(next);
}

document.getElementById('intro-prev').addEventListener('click', function () {
  setIntroSlide(activeIntroIndex() - 1);
});

document.getElementById('intro-next').addEventListener('click', function () {
  setIntroSlide(activeIntroIndex() + 1);
});

document.getElementById('intro-cards').addEventListener('click', function (event) {
  var slide = event.target.closest ? event.target.closest('.intro-slide') : null;
  if (!slide) return;
  setIntroSlide(introSlides().indexOf(slide));
});

document.getElementById('intro-cards').addEventListener('keydown', function (event) {
  if (event.key === 'ArrowRight') setIntroSlide(activeIntroIndex() + 1);
  if (event.key === 'ArrowLeft') setIntroSlide(activeIntroIndex() - 1);
});

document.querySelectorAll('.intro-dot').forEach(function (dot) {
  dot.addEventListener('click', function () {
    setIntroSlide(Number(dot.getAttribute('data-slide')));
  });
});

document.getElementById('intro-cards').addEventListener('scroll', function () {
  updateIntroDots(activeIntroIndex());
});

document.getElementById('replay-intro').addEventListener('click', function () {
  showIntro(true);
});

// ---- Items ----
function activityLabel(item) {
  if (!item) return '';
  if (item.activityType === 'rock') {
    var names = { sport: 'Sport', trad: 'Trad', multipitch: 'Multipitch', bouldering: 'Bouldering' };
    return 'Rock climbing' + (names[item.discipline] ? ' · ' + names[item.discipline] : '');
  }
  if (item.activityType === 'hiking') return 'Hiking & trekking';
  if (item.activityType === 'mountaineering') return 'Mountaineering';
  return kindLabel(item.kind);
}

function kindLabel(kind) {
  if (kind === 'route') return 'Route';
  if (kind === 'hike') return 'Hike';
  return 'Peak';
}

function itemSummary(item) {
  if (item.kind === 'route') {
    var bits = [item.activity || 'route'];
    if (item.grade) bits.push(item.grade);
    if (item.crag) bits.push(item.crag);
    return bits.join(' · ');
  }
  if (item.kind === 'hike') {
    var hike = [];
    if (item.distance != null) hike.push(item.distance + ' km');
    if (item.elevation != null) hike.push(item.elevation + ' m gain');
    if (item.track) hike.push(item.track);
    return hike.join(' · ') || 'Hike';
  }
  var peak = [];
  if (item.elevation != null) peak.push(item.elevation + ' m');
  if (item.date) peak.push(item.date);
  return peak.join(' · ') || 'Peak';
}

function seasonLabel(season) {
  if (season === 'winter') return 'Winter';
  if (season === 'spring') return 'Spring';
  if (season === 'summer') return 'Summer';
  if (season === 'autumn') return 'Autumn';
  return '';
}

function prettyDate(iso) {
  if (!iso) return '';
  var parts = String(iso).slice(0, 10).split('-');
  var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var month = months[Number(parts[1]) - 1];
  if (!month || parts.length < 3) return String(iso).slice(0, 10);
  return Number(parts[2]) + ' ' + month + ' ' + parts[0];
}

function historyLine(item) {
  var added = item.createdAt ? 'Added ' + prettyDate(item.createdAt) : '';
  var when = '';
  if (item.status !== 'planned' && item.date) when = (item.kind === 'peak' ? 'Summited ' : 'Done ') + prettyDate(item.date);
  return [added, when].filter(Boolean).join(' · ');
}

function matchesLogbook(item) {
  var kinds = Object.keys(mineKinds).filter(function (kind) { return mineKinds[kind]; });
  if (kinds.length && kinds.indexOf(item.activityType || 'mountaineering') < 0) return false;
  var query = document.getElementById('logbook-search');
  var text = query ? Partners.fold(query.value) : '';
  if (!text) return true;
  return Partners.fold(item.name).indexOf(text) >= 0 || Partners.nameKey(item.name).indexOf(text) >= 0;
}

function renderItemCard(item) {
  var planned = item.status === 'planned';
  var notes = item.notes ? el('p', { class: 'entry-notes', text: item.notes }) : null;
  var summary = itemSummary(item);
  if (item.date) {
    summary = summary.split(' · ').filter(function (part) { return part !== item.date; }).join(' · ');
  }
  var meta = [summary, seasonLabel(item.season), historyLine(item)].filter(Boolean).join(' · ');
  var actions = [
    el('button', { class: 'secondary', type: 'button', 'data-action': 'edit', 'data-id': item.id, text: 'Edit' }),
    el('button', { class: 'danger', type: 'button', 'data-action': 'delete', 'data-id': item.id, text: 'Delete' })
  ];
  if (planned) {
    actions.unshift(el('button', { class: 'primary', type: 'button', 'data-action': 'open', 'data-id': item.id, text: 'Open' }));
    actions.unshift(el('button', { class: 'secondary icon-btn', type: 'button', 'data-action': 'down', 'data-id': item.id, 'aria-label': 'Move down', text: '↓' }));
    actions.unshift(el('button', { class: 'secondary icon-btn', type: 'button', 'data-action': 'up', 'data-id': item.id, 'aria-label': 'Move up', text: '↑' }));
  } else {
    actions.unshift(el('button', { class: 'secondary', type: 'button', 'data-action': 'share', 'data-id': item.id, text: 'Share in chat' }));
    actions.unshift(el('button', { class: 'secondary', type: 'button', 'data-action': 'memory', 'data-id': item.id, text: 'Memories' }));
  }
  var card = el('div', { class: 'card mine-card', draggable: planned ? 'true' : 'false', 'data-id': item.id },
    el('h3', { text: item.name }),
    el('span', { class: 'badge', text: activityLabel(item) }),
    el('p', { class: 'entry-meta', text: meta }),
    notes,
    el('div', { class: 'log-actions' }, actions)
  );
  if (planned) {
    card.addEventListener('dragstart', function (event) {
      event.dataTransfer.setData('text/plain', item.id);
      event.dataTransfer.effectAllowed = 'move';
    });
    card.addEventListener('dragover', function (event) { event.preventDefault(); });
    card.addEventListener('drop', function (event) {
      event.preventDefault();
      reorderPlannedTo(event.dataTransfer.getData('text/plain'), item.id);
    });
  }
  return card;
}

function renderResume() {
  var resume = document.getElementById('resume-summary');
  var recent = Lgc.doneOrder(items).slice(0, 5);
  if (!recent.length) {
    resume.replaceChildren(el('p', { text: 'No activity logged yet.' }));
    return;
  }
  resume.replaceChildren(
    el('p', { text: 'Recent activity:' }),
    el('ul', { class: 'resume-list' }, recent.map(function (log) {
      return el('li', { text: log.name + ' — ' + kindLabel(log.kind) });
    }))
  );
}

function planThumb(item) {
  var peak = collectionPeakByName(item);
  var photo = peak ? photoRecord(peak) : null;
  if (!photo || !photo.thumb) {
    return el('div', { class: 'plan-thumb peak-photo-empty', role: 'img', 'aria-label': 'Illustrated placeholder' });
  }
  var img = el('img', { class: 'plan-thumb', alt: '', loading: 'lazy', src: photo.thumb });
  img.addEventListener('error', function () {
    img.replaceWith(el('div', { class: 'plan-thumb peak-photo-empty', role: 'img', 'aria-label': 'Illustrated placeholder' }));
  });
  return img;
}

function queueCount(item) {
  if (!item || item.visibility !== 'community' || !item.lookingForPartner) return 0;
  var objective = Partners.resolveObjective(objectiveCatalog, item);
  if (!objective || !Partners.demoQueue) return 0;
  return Partners.demoQueue(objective).length;
}

function planStatusLine(item) {
  var stage = Lgc.deriveStage(item);
  var label = stage === 'scheduled' ? 'Scheduled' : stage === 'objective' ? 'Objective' : 'Idea';
  var count = queueCount(item);
  if (item.visibility !== 'community' || !item.lookingForPartner) {
    if (item.visibility === 'private' && stage === 'idea') return 'Personal idea';
    return label;
  }
  if (!count) return 'Looking for a partner';
  return count + (count === 1 ? ' in the queue · ' : ' in the queue · ') + label;
}

function bindPlanSwipe(row, card, item) {
  var startX = 0;
  var startY = 0;
  var dx = 0;
  var tracking = false;
  var pointer = null;
  card.addEventListener('pointerdown', function (event) {
    if (event.target.closest && event.target.closest('button')) return;
    tracking = true;
    pointer = event.pointerId;
    startX = event.clientX;
    startY = event.clientY;
    dx = 0;
    try { card.setPointerCapture(event.pointerId); } catch (err) { /* a synthetic pointer has no capture */ }
  });
  card.addEventListener('pointermove', function (event) {
    if (!tracking || event.pointerId !== pointer) return;
    var next = event.clientX - startX;
    var dy = event.clientY - startY;
    if (Math.abs(next) < 8 || Math.abs(next) < Math.abs(dy)) return;
    dx = next;
    card.draggable = false;
    var base = row.classList.contains('is-open') ? -96 : 0;
    var shift = Math.min(0, Math.max(-96, base + dx));
    card.style.transform = 'translateX(' + shift + 'px)';
  });
  function end(event) {
    if (!tracking || (event && event.pointerId !== pointer)) return;
    tracking = false;
    card.style.transform = '';
    card.draggable = true;
    if (dx <= -48) {
      document.querySelectorAll('.plan-swipe.is-open').forEach(function (open) {
        if (open !== row) open.classList.remove('is-open');
      });
      row.classList.add('is-open');
    } else {
      row.classList.remove('is-open');
    }
    dx = 0;
  }
  card.addEventListener('pointerup', end);
  card.addEventListener('pointercancel', end);
  card.addEventListener('click', function (event) {
    if (event.target.closest && event.target.closest('button')) return;
    if (row.classList.contains('is-open')) return;
    showPlanDetail(item.id);
  });
  card.addEventListener('dragstart', function (event) {
    if (Math.abs(dx) > 8) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.setData('text/plain', item.id);
    event.dataTransfer.effectAllowed = 'move';
  });
}

function renderPlanCard(item) {
  var when = item.fixedDate ? prettyDate(item.fixedDate) : (item.timeframe || 'Date not set');
  var card = el('article', { class: 'card plan-record', draggable: 'true', 'data-id': item.id },
    planThumb(item),
    el('div', { class: 'plan-record-body' },
      el('h3', { text: item.name }),
      el('p', { class: 'entry-meta', text: activityLabel(item) }),
      el('p', { text: item.routeName || 'Route TBD' }),
      el('p', { class: 'entry-meta', text: when }),
      item.partnersWith ? el('p', { class: 'entry-meta', text: 'With ' + item.partnersWith }) : null,
      el('p', { class: 'plan-status', text: planStatusLine(item) })
    ),
    el('div', { class: 'log-actions' },
      el('button', { class: 'primary', type: 'button', 'data-action': 'open', 'data-id': item.id, text: 'Open' }),
      el('button', { class: 'danger icon-btn plan-delete', type: 'button', 'data-action': 'delete', 'data-id': item.id, 'aria-label': 'Delete plan', text: 'Delete' })
    )
  );
  card.addEventListener('dragover', function (event) { event.preventDefault(); });
  card.addEventListener('drop', function (event) {
    event.preventDefault();
    reorderPlannedTo(event.dataTransfer.getData('text/plain'), item.id);
  });
  var reveal = el('button', {
    class: 'plan-swipe-delete',
    type: 'button',
    'data-action': 'delete',
    'data-id': item.id,
    text: 'Delete'
  });
  var row = el('div', { class: 'plan-swipe', 'data-swipe': item.id }, reveal, card);
  bindPlanSwipe(row, card, item);
  return row;
}

function timelineStamp(iso) {
  if (!iso) return '';
  var text = String(iso);
  var parts = text.slice(0, 10).split('-');
  var months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  var month = months[Number(parts[1]) - 1];
  if (!month || parts.length < 3) return text.slice(0, 10);
  var label = month + ' ' + Number(parts[2]);
  var time = text.match(/T(\d{2}):(\d{2})/);
  if (time) {
    var hour = Number(time[1]);
    var suffix = hour >= 12 ? 'PM' : 'AM';
    var h12 = hour % 12 || 12;
    label += ', ' + h12 + (time[2] === '00' ? '' : ':' + time[2]) + ' ' + suffix;
  }
  return label;
}

function timelineMonthName(iso) {
  var names = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  var month = Number(String(iso || '').slice(5, 7));
  return names[month - 1] || '';
}

function timelineSize(item) {
  var elevation = Number(item.elevation);
  if (item.kind === 'peak' && elevation >= 3000) return 'large';
  if (item.notes && item.notes.length > 80) return 'large';
  if (item.kind === 'hike' && Number(item.distance) >= 20) return 'large';
  return 'small';
}

function timelineTint(item) {
  if (item.activityType === 'rock') return 'rock';
  if (item.activityType === 'hiking') return 'hiking';
  return 'mountaineering';
}

function timelineTopo(item) {
  var lat = Number(item.lat);
  var lng = Number(item.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    lat = 45.832;
    lng = 6.865;
  }
  var pad = 0.045;
  var bbox = [lng - pad, lat - pad, lng + pad, lat + pad].join(',');
  return 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/export?bbox=' +
    encodeURIComponent(bbox) + '&bboxSR=4326&size=424,352&format=jpg&f=image';
}

function timelineFacts(item) {
  var height = item.kind !== 'route' && Number(item.elevation) > 0 ? item.elevation + ' m' : '';
  return [timelineStamp(item.date), height, item.grade || '', item.partnersWith || ''].filter(Boolean).join(' · ');
}

function timelineEmpty(narrowed) {
  if (narrowed) return el('p', { class: 'muted', text: 'Nothing matches.' });
  return el('div', { class: 'timeline-empty' },
    el('p', { class: 'timeline-empty-kicker', text: 'logbook' }),
    el('h3', { text: 'Your first day out belongs here.' }),
    el('p', { text: 'Log a summit, a route, or a walk. The timeline keeps the day, the place, and who you went with.' })
  );
}

function renderTimeline(done) {
  var nodes = [el('div', { class: 'timeline-pin', id: 'timeline-pin', text: '' })];
  var year = '';
  var month = '';
  done.forEach(function (item, index) {
    var iso = item.date || item.createdAt || '';
    var nextYear = iso.slice(0, 4);
    var nextMonth = iso.slice(0, 7);
    if (nextYear && nextYear !== year) {
      year = nextYear;
      nodes.push(el('h2', { class: 'timeline-year', text: year }));
    }
    if (nextMonth && nextMonth !== month) {
      month = nextMonth;
      var label = timelineMonthName(iso);
      if (label) nodes.push(el('h3', { class: 'timeline-month', text: label }));
    }
    var photo = el('img', { class: 'timeline-photo', alt: '', 'data-src': timelineTopo(item) });
    var facts = timelineFacts(item);
    var tile = el('button', {
      class: 'timeline-tile',
      type: 'button',
      'data-action': 'memory',
      'data-id': item.id
    },
      photo,
      el('span', { class: 'timeline-kicker', text: item.activityType || 'mountaineering' }),
      el('strong', { class: 'timeline-name', text: item.name }),
      facts ? el('span', { class: 'timeline-facts', text: facts }) : null
    );
    nodes.push(el('article', {
      class: 'timeline-entry is-' + timelineSize(item) + ' tint-' + timelineTint(item) + ' side-' + (index % 2 ? 'right' : 'left'),
      'data-id': item.id
    }, tile));
  });
  return el('div', { class: 'timeline' }, nodes);
}

var timelinePinObserver = null;

function bindTimelinePin() {
  var main = document.querySelector('#app main');
  var pin = document.getElementById('timeline-pin');
  if (!main || !pin) return;
  if (timelinePinObserver) timelinePinObserver.disconnect();
  var current = '';
  timelinePinObserver = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      if (entry.boundingClientRect.top > main.getBoundingClientRect().top + 80) return;
      current = entry.target.textContent;
      pin.textContent = current;
      pin.classList.remove('is-quiet');
    });
  }, { root: main, rootMargin: '0px 0px -70% 0px', threshold: [0, 1] });
  document.querySelectorAll('#logbook-list .timeline-month').forEach(function (label) {
    timelinePinObserver.observe(label);
  });
  if (!current) {
    pin.textContent = '';
    pin.classList.add('is-quiet');
  }
}

function syncTimelinePin() {
  bindTimelinePin();
}

function activeTabName() {
  var btn = document.querySelector('#app > nav button.active');
  return btn && btn.dataset.tab || 'plan';
}

function renderPlanList() {
  var planList = document.getElementById('plan-list');
  if (!planList) return;
  var stages = Object.keys(planStages).filter(function (stage) { return planStages[stage]; });
  var plans = Lgc.plannedOrder(items).filter(function (item) {
    return !stages.length || stages.indexOf(Lgc.deriveStage(item)) >= 0;
  });
  var emptyPlan = stages.length
    ? 'Nothing in this stage.'
    : 'Nothing planned yet. Add an objective, or bookmark one in Explore.';
  planList.replaceChildren.apply(planList, plans.length
    ? plans.map(renderPlanCard)
    : [el('p', { class: 'muted', text: emptyPlan })]);
}

function renderLogbook() {
  var bookList = document.getElementById('logbook-list');
  if (!bookList || document.getElementById('logbook').classList.contains('hidden')) return;
  var done = Lgc.doneOrder(items).filter(matchesLogbook);
  var filtered = Object.keys(mineKinds).some(function (kind) { return mineKinds[kind]; });
  var search = document.getElementById('logbook-search');
  var narrowed = !!((search && search.value.trim()) || filtered);
  bookList.replaceChildren(done.length ? renderTimeline(done) : timelineEmpty(narrowed));
  if (done.length) paintLogPhotos(done);
  bindTimelinePin();
  observeTimelinePhotos();
  refreshLogbookView(done);
}

function renderMine() {
  var tab = activeTabName();
  if (tab === 'plan') renderPlanList();
  if (tab === 'logbook') renderLogbook();
  if (tab === 'explore') {
    updateMapMarkers();
    renderCollections();
    renderExplore();
  }
  renderResume();
  if (tab === 'plan') syncAreas();
}

function setMineSegment(name) {
  donePromptId = '';
  var prompt = document.getElementById('done-prompt');
  if (prompt) prompt.classList.add('hidden');
  selectTab(name === 'done' ? 'logbook' : 'plan');
  renderMine();
}

function buttonFromEvent(event) {
  var target = event.target instanceof Element ? event.target : event.target.parentElement;
  if (!target) return null;
  var button = target.closest('button[data-action]');
  if (!button || !event.currentTarget.contains(button)) return null;
  return button;
}

function onItemClick(event) {
  var button = buttonFromEvent(event);
  if (!button) return;
  var id = button.getAttribute('data-id');
  var action = button.getAttribute('data-action');
  if (action === 'edit') editItem(id);
  if (action === 'delete') {
    if (plannedItems().some(function (item) { return item.id === id; })) deletePlan(id);
    else deleteItem(id);
  }
  if (action === 'done') openDonePrompt(id);
  if (action === 'open') showPlanDetail(id);
  if (action === 'memory') showMemory(id);
  if (action === 'share') shareLogInChat(id);
  if (action === 'partner') startPartnerFrom(id);
  if (action === 'up') movePlanned(id, -1);
  if (action === 'down') movePlanned(id, 1);
}

document.getElementById('plan-list').addEventListener('click', onItemClick);
document.getElementById('logbook-list').addEventListener('click', onItemClick);
var logbookSearchTimer = 0;
document.getElementById('logbook-search').addEventListener('input', function () {
  clearTimeout(logbookSearchTimer);
  logbookSearchTimer = setTimeout(renderLogbook, 40);
});
document.getElementById('plan-stages').addEventListener('click', function (event) {
  var chip = event.target.closest ? event.target.closest('[data-stage]') : null;
  if (!chip) return;
  var stage = chip.getAttribute('data-stage');
  planStages[stage] = !planStages[stage];
  chip.setAttribute('aria-pressed', planStages[stage] ? 'true' : 'false');
  chip.classList.toggle('active', !!planStages[stage]);
  renderMine();
});
document.getElementById('form-more').addEventListener('click', function () {
  form.classList.remove('form-brief');
  document.getElementById('form-more').classList.add('hidden');
});
document.querySelectorAll('.chip').forEach(function (chip) {
  chip.addEventListener('click', function () {
    var kind = chip.getAttribute('data-kind');
    if (!kind) return;
    mineKinds[kind] = !mineKinds[kind];
    chip.setAttribute('aria-pressed', mineKinds[kind] ? 'true' : 'false');
    chip.classList.toggle('active', !!mineKinds[kind]);
    renderMine();
  });
});

// ---- Form handling ----
var form = document.getElementById('add-form');

function fillActivities(selected) {
  var select = document.getElementById('activity');
  if (select.options.length) {
    select.value = selected || select.value || 'sport';
    return;
  }
  Lgc.ACTIVITIES.forEach(function (activity) {
    var option = document.createElement('option');
    option.value = activity.id;
    option.textContent = activity.label;
    select.appendChild(option);
  });
  select.value = selected || 'sport';
}

function syncKindFields() {
  var kind = document.getElementById('item-kind').value;
  document.getElementById('route-fields').classList.toggle('hidden', kind !== 'route');
  document.getElementById('hike-fields').classList.toggle('hidden', kind !== 'hike');
  document.getElementById('peak-fields').classList.toggle('hidden', kind === 'route');
  document.getElementById('peak-links').classList.toggle('hidden', kind === 'peak');
  document.getElementById('elevation').placeholder = kind === 'hike' ? 'Elevation gain (m)' : 'Summit elevation (m)';
  document.getElementById('grade').placeholder = Lgc.gradeHint(document.getElementById('activity').value);
}

function renderPeakLinks(selected) {
  var box = document.getElementById('peak-links');
  var chosen = selected || [];
  var peaks = items.filter(function (item) { return item.kind === 'peak' && item.id !== editingId; });
  if (!peaks.length) {
    box.replaceChildren(el('p', { class: 'muted', text: 'Link peaks after you have added them.' }));
    return;
  }
  box.replaceChildren.apply(box, [el('p', { class: 'muted', text: 'Peaks this also ticks off' })].concat(peaks.map(function (peak) {
    var input = el('input', { type: 'checkbox', value: peak.id });
    input.checked = chosen.indexOf(peak.id) >= 0;
    return el('label', { class: 'check-row' }, input, el('span', { text: peak.name }));
  })));
}

function selectedPeakIds() {
  var box = document.getElementById('peak-links');
  return Array.prototype.map.call(box.querySelectorAll('input:checked'), function (input) { return input.value; });
}

function syncStatusFields() {
  var planned = editingList === 'planned';
  document.getElementById('date').classList.toggle('hidden', planned);
  document.getElementById('season-fields').classList.toggle('hidden', !planned);
}

function resetEntryForm(listName) {
  editingId = null;
  editingList = listName === 'done' ? 'done' : 'planned';
  document.getElementById('form-title').textContent = editingList === 'planned' ? 'Add an objective' : 'Log an ascent';
  form.classList.toggle('form-brief', editingList === 'planned');
  document.getElementById('form-more').classList.toggle('hidden', editingList !== 'planned');
  document.getElementById('item-kind').value = 'peak';
  document.getElementById('name').value = '';
  document.getElementById('grade').value = '';
  document.getElementById('crag').value = '';
  document.getElementById('elevation').value = '';
  document.getElementById('distance').value = '';
  document.getElementById('track').value = '';
  var stages = document.getElementById('hike-stages');
  if (stages) stages.value = '';
  document.getElementById('notes').value = '';
  document.getElementById('lat').value = '';
  document.getElementById('lng').value = '';
  document.getElementById('date').value = editingList === 'done' ? Lgc.todayISO() : '';
  document.getElementById('season').value = '';
  fillActivities('sport');
  syncKindFields();
  syncStatusFields();
  renderPeakLinks([]);
}

function openEntryForm(listName) {
  if (!form.classList.contains('hidden') && !editingId && editingList === listName) {
    form.classList.add('hidden');
    return;
  }
  resetEntryForm(listName);
  form.classList.remove('hidden');
  form.classList.toggle('form-brief', listName !== 'done' && !editingId);
  form.classList.toggle('form-pick', listName === 'done' && !editingId);
  document.getElementById('activity-type-picker').classList.toggle('hidden', listName !== 'done' || !!editingId);
  form.scrollIntoView({ behavior: 'smooth' });
}

function stagesFromInput() {
  var box = document.getElementById('hike-stages');
  if (!box || !box.value.trim()) return [];
  return box.value.split('\n').map(function (line) {
    return { name: line.trim() };
  }).filter(function (stage) { return stage.name; });
}

function renderNameSuggestions() {
  var input = document.getElementById('name');
  var list = document.getElementById('name-suggestions');
  if (!input || !list) return;
  var query = input.value.trim();
  if (!collectionData || query.length < 2) {
    list.replaceChildren();
    return;
  }
  var folded = Partners.fold(query);
  var matches = collectionData.peaks.filter(function (peak) {
    return Partners.fold(peak.name).indexOf(folded) >= 0 || Col.normName(peak.name).indexOf(folded) >= 0;
  }).slice(0, 6);
  list.replaceChildren.apply(list, matches.map(function (peak) {
    return el('li', null, el('button', { type: 'button', 'data-peak-id': peak.id },
      el('span', { class: 'suggestion-name', text: peak.name }),
      el('span', { class: 'suggestion-meta', text: peak.elevation + ' m · ' + (peak.subrange || '') + ' · ' + Col.countryLabel(peak) })
    ));
  }));
}

document.getElementById('name').addEventListener('input', renderNameSuggestions);
document.getElementById('name-suggestions').addEventListener('click', function (event) {
  var button = event.target.closest ? event.target.closest('[data-peak-id]') : null;
  if (!button || !collectionData) return;
  var peak = null;
  collectionData.peaks.forEach(function (item) {
    if (item.id === button.getAttribute('data-peak-id')) peak = item;
  });
  if (!peak) return;
  document.getElementById('name').value = peak.name;
  document.getElementById('item-kind').value = 'peak';
  document.getElementById('elevation').value = peak.elevation;
  document.getElementById('lat').value = peak.lat;
  document.getElementById('lng').value = peak.lng;
  document.getElementById('name-suggestions').replaceChildren();
  syncKindFields();
});

document.getElementById('activity-type-picker').addEventListener('click', function (event) {
  var button = event.target.closest ? event.target.closest('[data-activity-type]') : null;
  if (!button) return;
  var type = button.getAttribute('data-activity-type');
  document.getElementById('item-kind').value = type === 'rock' ? 'route' : type === 'hiking' ? 'hike' : 'peak';
  if (type === 'rock') document.getElementById('activity').value = 'sport';
  form.classList.remove('form-pick');
  document.getElementById('activity-type-picker').classList.add('hidden');
  syncKindFields();
});

document.getElementById('item-kind').addEventListener('change', syncKindFields);
document.getElementById('activity').addEventListener('change', syncKindFields);
document.getElementById('add-planned-btn').addEventListener('click', function () {
  selectTab('plan');
  openEntryForm('planned');
});
document.getElementById('add-done-btn').addEventListener('click', function () {
  selectTab('logbook');
  openEntryForm('done');
});

document.getElementById('save-btn').addEventListener('click', function () {
  var kind = document.getElementById('item-kind').value;
  var coords = Lgc.readCoordPair(document.getElementById('lat').value, document.getElementById('lng').value);
  if (coords.error) return alert(coords.error);
  var elevation = Lgc.readElevation(document.getElementById('elevation').value);
  if (kind !== 'route' && elevation.error) return alert(elevation.error);
  var previous = editingId ? items.find(function (item) { return item.id === editingId; }) : null;
  var planned = (previous ? previous.status : editingList) === 'planned';
  var fields = {
    kind: kind,
    name: document.getElementById('name').value,
    activity: document.getElementById('activity').value,
    grade: document.getElementById('grade').value,
    crag: document.getElementById('crag').value,
    date: planned ? '' : document.getElementById('date').value,
    elevation: kind === 'route' ? (previous ? previous.elevation : null) : elevation.value,
    distance: document.getElementById('distance').value,
    track: document.getElementById('track').value,
    peakIds: selectedPeakIds(),
    notes: document.getElementById('notes').value,
    lat: coords.lat,
    lng: coords.lng,
    activityType: kind === 'route' ? 'rock' : kind === 'hike' ? 'hiking' : 'mountaineering',
    discipline: kind === 'route' ? document.getElementById('activity').value : '',
    stages: stagesFromInput(),
    status: planned ? 'planned' : 'done',
    season: planned ? document.getElementById('season').value : '',
    priority: previous ? previous.priority : 0
  };
  if (!previous && planned) {
    items = items.map(function (item) {
      if (item.status !== 'planned') return item;
      return Object.assign({}, item, { priority: (item.priority || 0) + 1 });
    });
  }
  var entry = previous ? Lgc.updateLog(previous, fields) : Lgc.createLog(fields);
  if (!entry) return alert('Name is required');
  if (previous) {
    var index = items.findIndex(function (item) { return item.id === editingId; });
    if (index >= 0) items[index] = entry;
  } else items.push(entry);
  saveItems();
  form.classList.add('hidden');
  editingId = null;
  renderMine();
});

function editItem(id) {
  var item = items.find(function (entry) { return entry.id === id; });
  if (!item) return;
  editingId = item.id;
  editingList = item.status === 'planned' ? 'planned' : 'done';
  document.getElementById('form-title').textContent = 'Edit';
  document.getElementById('item-kind').value = item.kind;
  document.getElementById('name').value = item.name;
  fillActivities(item.activity || 'sport');
  document.getElementById('grade').value = item.grade || '';
  document.getElementById('crag').value = item.crag || '';
  document.getElementById('elevation').value = Lgc.formatNumberInput(item.elevation);
  document.getElementById('distance').value = Lgc.formatNumberInput(item.distance);
  document.getElementById('track').value = item.track || '';
  document.getElementById('date').value = item.date || '';
  document.getElementById('season').value = item.season || '';
  document.getElementById('notes').value = item.notes || '';
  document.getElementById('lat').value = Lgc.formatNumberInput(item.lat);
  document.getElementById('lng').value = Lgc.formatNumberInput(item.lng);
  syncKindFields();
  syncStatusFields();
  renderPeakLinks(item.peakIds || []);
  form.classList.remove('hidden', 'form-brief', 'form-pick');
  document.getElementById('form-more').classList.add('hidden');
  form.scrollIntoView({ behavior: 'smooth' });
}

function deleteItem(id) {
  if (!confirm('Delete this entry?')) return;
  items = items.filter(function (item) { return item.id !== id; });
  saveItems();
  renderMine();
}

function openDonePrompt(id) {
  var item = items.find(function (entry) { return entry.id === id && entry.status === 'planned'; });
  if (!item) return;
  donePromptId = id;
  activePlanId = id;
  document.getElementById('plan-home').classList.add('hidden');
  document.getElementById('plan-detail').classList.add('hidden');
  document.getElementById('partner-flow').classList.add('hidden');
  document.getElementById('done-prompt-name').textContent = item.name + (item.peakIds && item.peakIds.length ? '. Linked peaks are marked done with the same date.' : '');
  document.getElementById('done-date').value = item.date || Lgc.todayISO();
  document.getElementById('done-note').value = '';
  document.getElementById('done-photo').value = '';
  ['done-route', 'done-partners', 'done-weather', 'done-snow', 'done-temp', 'done-duration', 'done-distance', 'done-gain'].forEach(function (fieldId) {
    var field = document.getElementById(fieldId);
    if (field) field.value = '';
  });
  document.getElementById('done-prompt').classList.remove('hidden');
  var mainEl = document.querySelector('#app main');
  if (mainEl) mainEl.scrollTop = 0;
}

function movePlanned(id, delta) {
  var visible = Lgc.plannedOrder(items);
  var index = -1;
  visible.forEach(function (item, i) { if (item.id === id) index = i; });
  var next = index + delta;
  if (index < 0 || next < 0 || next >= visible.length) return;
  var order = Lgc.plannedOrder(items).map(function (item) { return item.id; });
  var from = order.indexOf(id);
  var to = order.indexOf(visible[next].id);
  if (from < 0 || to < 0) return;
  order.splice(from, 1);
  order.splice(to, 0, id);
  items = Lgc.reorderPlanned(items, order);
  saveItems();
  renderMine();
}

function reorderPlannedTo(fromId, toId) {
  if (!fromId || !toId || fromId === toId) return;
  var order = Lgc.plannedOrder(items).map(function (item) { return item.id; });
  var from = order.indexOf(fromId);
  var to = order.indexOf(toId);
  if (from < 0 || to < 0) return;
  order.splice(from, 1);
  order.splice(to, 0, fromId);
  items = Lgc.reorderPlanned(items, order);
  saveItems();
  renderMine();
}

document.getElementById('done-cancel').addEventListener('click', function () {
  var id = donePromptId;
  donePromptId = '';
  document.getElementById('done-prompt').classList.add('hidden');
  if (id) showPlanDetail(id);
  else showPlanHome();
});

document.getElementById('done-save').addEventListener('click', function () {
  if (!donePromptId) return;
  var id = donePromptId;
  var files = Array.prototype.slice.call(document.getElementById('done-photo').files || []);
  items = Lgc.markDone(items, id, {
    date: document.getElementById('done-date').value,
    notes: document.getElementById('done-note').value,
    routeTaken: document.getElementById('done-route').value,
    partnersWith: document.getElementById('done-partners').value,
    conditions: {
      weather: document.getElementById('done-weather').value,
      snow: document.getElementById('done-snow').value,
      temp: document.getElementById('done-temp').value
    },
    duration: document.getElementById('done-duration').value,
    distance: document.getElementById('done-distance').value,
    elevationGain: document.getElementById('done-gain').value
  });
  saveItems();
  donePromptId = '';
  document.getElementById('done-prompt').classList.add('hidden');
  var saved = files.map(function (file) {
    return downscaleFile(file).then(function (blob) { return Photos.add(id, blob); }).catch(function () { return null; });
  });
  Promise.all(saved).then(function () {
    renderMine();
    selectTab('logbook');
    showMemory(id);
  });
});

// ---- Map ----
function setMapNote(text) {
  var note = document.getElementById('map-note');
  if (note) note.textContent = text;
}

function alreadyPlanned(name) {
  var key = String(name || '').trim().toLowerCase();
  return plannedItems().some(function (item) { return item.name.toLowerCase() === key; });
}

function alreadyLogged(name) {
  var key = String(name || '').trim().toLowerCase();
  return doneItems().some(function (item) { return item.name.toLowerCase() === key; });
}

function addCatalogItem(place) {
  if (alreadyPlanned(place.name)) return null;
  items = items.map(function (item) {
    if (item.status !== 'planned') return item;
    return Object.assign({}, item, { priority: (item.priority || 0) + 1 });
  });
  var entry = Lgc.createLog({
    kind: place.kind || 'peak',
    name: place.name,
    lat: place.lat,
    lng: place.lng,
    elevation: place.elevation,
    notes: place.note || '',
    collectionId: place.collectionId || '',
    status: 'planned',
    priority: 0
  });
  if (!entry) return;
  items.push(entry);
  saveItems();
  renderMine();
  return entry;
}

function adoptSharedTrip(message, partnerName) {
  if (!message || !message.payload || message.payload.status !== 'accepted' || !message.payload.name) return;
  var tripId = String(message.id || '');
  if (!tripId) return;
  var checklist = Array.isArray(message.payload.checklist) ? message.payload.checklist : [];
  var fields = {
    name: message.payload.name,
    kind: message.payload.kind === 'hike' || message.payload.kind === 'route' ? message.payload.kind : 'peak',
    status: 'planned',
    routeName: message.payload.route || '',
    timeframe: message.payload.dates || '',
    notes: message.payload.note || '',
    elevation: typeof message.payload.elevation === 'number' ? message.payload.elevation : null,
    partnersWith: partnerName || '',
    checklist: checklist,
    tripId: tripId,
    visibility: 'private'
  };
  var existing = null;
  items.forEach(function (item) { if (item.tripId === tripId) existing = item; });
  if (existing) {
    items = items.map(function (item) {
      if (item.tripId !== tripId) return item;
      return Lgc.updateLog(item, fields) || item;
    });
  } else {
    var entry = Lgc.createLog(fields);
    if (!entry) return;
    items.push(entry);
  }
  saveItems();
  renderMine();
}

var toastUndoId = '';
var planUndo = null;
var peakPagePeak = null;
var peakPageStack = [];

function showToast(message, actions, duration) {
  var toast = document.getElementById('plan-toast');
  if (!toast) return;
  var buttons = (actions || []).map(function (action) {
    var button = el('button', { type: 'button', text: action.label });
    button.addEventListener('click', function () {
      hideToast();
      action.run();
    });
    return button;
  });
  toast.replaceChildren(el('p', { text: message }), el('div', { class: 'plan-toast-actions' }, buttons));
  toast.classList.remove('hidden');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(hideToast, duration || 4200);
}

function hideToast() {
  var toast = document.getElementById('plan-toast');
  if (toast) toast.classList.add('hidden');
}

function planQueueLink(item) {
  if (!item) return { objective: { id: '', name: '' }, membership: null };
  rebuildObjectives();
  var objective = Partners.resolveObjective(objectiveCatalog, item);
  var named = objective ? objective.name : item.name;
  var objectiveId = objective ? objective.id : '';
  var membership = null;
  memberships.forEach(function (row) {
    if (!row) return;
    var sameId = objectiveId && row.objectiveId && row.objectiveId === objectiveId;
    var sameName = Partners.fold(row.objectiveName) === Partners.fold(named);
    if (sameId || sameName) membership = row;
  });
  return {
    objective: { id: objectiveId, name: named },
    membership: membership
  };
}

function deletePlan(id) {
  var index = items.findIndex(function (item) { return item.id === id && item.status === 'planned'; });
  if (index < 0) return;
  var item = items[index];
  var link = planQueueLink(item);
  var snapshot = {
    item: JSON.parse(JSON.stringify(item)),
    membership: link.membership ? JSON.parse(JSON.stringify(link.membership)) : null,
    objective: link.objective
  };
  items.splice(index, 1);
  if (link.membership) {
    memberships = Store.saveMemberships(Partners.removeMembership(memberships, link.objective));
  }
  saveItems();
  if (activePlanId === id) showPlanHome();
  renderMine();
  if (window.SummitAccount && SummitAccount.removePlan) SummitAccount.removePlan(snapshot.item, snapshot.membership);
  planUndo = snapshot;
  showToast(item.name + ' deleted', [
    { label: 'Undo', run: undoDeletePlan }
  ], 5000);
}

function undoDeletePlan() {
  var snapshot = planUndo;
  planUndo = null;
  if (!snapshot || !snapshot.item) return;
  if (items.some(function (item) { return item.id === snapshot.item.id; })) return;
  if (plannedItems().some(function (item) { return Partners.fold(item.name) === Partners.fold(snapshot.item.name); })) {
    showToast(snapshot.item.name + ' is already in your plan', []);
    return;
  }
  items.push(snapshot.item);
  saveItems();
  if (snapshot.membership) {
    var present = false;
    memberships.forEach(function (row) {
      if (!row) return;
      if (snapshot.objective.id && row.objectiveId === snapshot.objective.id) present = true;
      if (Partners.fold(row.objectiveName) === Partners.fold(snapshot.objective.name)) present = true;
    });
    if (!present) memberships = Store.saveMemberships(memberships.concat([snapshot.membership]));
  }
  renderMine();
  if (window.SummitAccount && SummitAccount.user() && SummitAccount.publishItem) {
    SummitAccount.publishItem(snapshot.item);
    if (snapshot.membership && SummitAccount.publishMembership) {
      SummitAccount.publishMembership(snapshot.objective, snapshot.membership, snapshot.item);
    }
  }
  if (peakPagePeak) renderPeakPage(peakPagePeak);
}

function undoPlan(id) {
  if (!id) return;
  items = items.filter(function (item) { return item.id !== id; });
  saveItems();
  renderMine();
  if (peakPagePeak) renderPeakPage(peakPagePeak);
  showToast('Removed from your plan', []);
}

function confirmPlan(place, options) {
  options = options || {};
  if (alreadyPlanned(place.name)) {
    showToast(place.name + ' is already in your plan', [{
      label: 'View plan',
      run: function () { openPlanByName(place.name); }
    }]);
    return null;
  }
  if (!options.again && alreadyLogged(place.name)) {
    showToast('You have logged ' + place.name, [{
      label: 'Plan it again',
      run: function () { confirmPlan(place, { again: true, extra: options.extra }); }
    }]);
    return null;
  }
  var entry = addCatalogItem(place);
  if (!entry) return null;
  if (options.extra) entry = patchItem(entry.id, options.extra) || entry;
  toastUndoId = entry.id;
  showToast(place.name + ' added to your plan', [
    { label: 'View plan', run: function () { openPlanByName(place.name); } },
    { label: 'Undo', run: function () { undoPlan(toastUndoId); } }
  ]);
  if (peakPagePeak && Col.normName(peakPagePeak.name) === Col.normName(place.name)) renderPeakPage(peakPagePeak);
  renderExplore();
  return entry;
}

function peakInCollection(peak) {
  if (!peak || !collectionData || !collectionData.peaks) return false;
  return collectionData.peaks.some(function (item) {
    return item.id === peak.id || (item.wikidata && item.wikidata === peak.wikidata);
  });
}
function placeForPeak(peak) {
  return {
    name: peak.name,
    kind: 'peak',
    lat: peak.lat,
    lng: peak.lng,
    elevation: peak.elevation,
    note: '',
    collectionId: peakInCollection(peak) ? collectionData.id : ''
  };
}

function openQuickPlan(place) {
  var sheet = document.getElementById('plan-quick');
  if (!sheet) {
    confirmPlan(place, { again: true });
    return;
  }
  document.getElementById('plan-quick-name').textContent = place.name;
  document.getElementById('plan-quick-stage').value = 'idea';
  document.getElementById('plan-quick-time').value = '';
  sheet.classList.remove('hidden');
  sheet._place = place;
}

function finishQuickPlan(useFields) {
  var sheet = document.getElementById('plan-quick');
  var place = sheet && sheet._place;
  if (sheet) sheet.classList.add('hidden');
  if (!place) return;
  var extra = {};
  if (useFields) {
    extra.stage = document.getElementById('plan-quick-stage').value;
    extra.stageManual = true;
    extra.timeframe = document.getElementById('plan-quick-time').value;
    extra.planDates = extra.timeframe;
  }
  confirmPlan(place, { again: true, extra: extra });
}

function renderFamous() {
  var list = document.getElementById('famous-list');
  if (!list) return;
  list.replaceChildren.apply(list, Lgc.FAMOUS.map(function (place) {
    return el('div', { class: 'suggestion' },
      el('strong', { text: place.name }),
      el('span', { class: 'badge', text: kindLabel(place.kind) }),
      el('p', { text: place.note }),
      el('button', {
        class: 'secondary',
        type: 'button',
        'data-famous': place.name,
        text: 'Add to plan'
      })
    );
  }));
}

function famousByName(name) {
  var found = null;
  Lgc.FAMOUS.forEach(function (place) { if (place.name === name) found = place; });
  return found;
}

function showMapFallback() {
  var container = document.getElementById('map-container');
  if (!container || container.dataset.fallback === '1') return;
  container.dataset.fallback = '1';
  container.appendChild(el('p', {
    class: 'map-fallback',
    text: 'The map did not load. Your log still works. Open this page once while online so the map can be saved for offline use.'
  }));
}

function areaPopup(area, done) {
  var children = [
    el('strong', { text: (done ? '✓ ' : '') + area.name }),
    el('br'),
    document.createTextNode(area.type)
  ];
  if (done) {
    children.push(el('br'));
    children.push(el('small', { text: 'You’ve logged something here' }));
  }
  return el('div', null, children);
}

function markerPopup(item) {
  return el('div', null,
    el('strong', { text: item.name }),
    el('br'),
    document.createTextNode(kindLabel(item.kind) + (item.date ? ' · ' + item.date : ''))
  );
}

function placePopup(place) {
  var button = el('button', { type: 'button', text: 'Add to plan' });
  button.addEventListener('click', function () { addCatalogItem(place); });
  return el('div', null,
    el('strong', { text: place.name }),
    el('br'),
    document.createTextNode(place.note || 'OpenStreetMap'),
    el('br'),
    button
  );
}

function syncAreas() {
  if (!map) return;
  areaLayers.forEach(function (layer) {
    if (layer.circle) map.removeLayer(layer.circle);
  });
  areaLayers = [];
  if (map.closePopup) map.closePopup();
}

function configureMarkerIcons() {
  if (typeof L === 'undefined' || !L.Icon || !L.Icon.Default) return;
  var base = 'vendor/leaflet/images/';
  L.Icon.Default.mergeOptions({
    iconUrl: base + 'marker-icon.png',
    iconRetinaUrl: base + 'marker-icon-2x.png',
    shadowUrl: base + 'marker-shadow.png'
  });
}

var mapExpanded = false;
var mapHistoryPushed = false;
var sheetHistoryPushed = false;
var mapHistoryLock = false;
var suppressMapClick = false;
var mapAnimating = false;
var MAP_MS = 380;
var MAP_EASE = 'cubic-bezier(0.22, 1.18, 0.36, 1)';

function prefersReducedMotion() {
  return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function mapBox() {
  return document.getElementById('map-scaler');
}

function embeddedMapHeight() {
  var mainEl = document.querySelector('#app main');
  if (!mainEl) return 320;
  var padTop = parseFloat(getComputedStyle(mainEl).paddingTop) || 0;
  return Math.max(180, Math.floor(mainEl.clientHeight - padTop) - 2);
}

function showSpacer(height) {
  var spacer = document.getElementById('map-spacer');
  if (!spacer) return;
  spacer.style.height = height + 'px';
  spacer.hidden = false;
}

function hideSpacer() {
  var spacer = document.getElementById('map-spacer');
  if (!spacer) return;
  spacer.hidden = true;
  spacer.style.height = '';
}

function clearMotion(container) {
  container.style.transition = '';
  container.style.transform = '';
  container.style.transformOrigin = '';
  container.style.borderRadius = '';
  container.style.willChange = '';
  container.style.opacity = '';
}

function settleTiles() {
  var root = document.documentElement;
  root.classList.add('map-resizing');
  sizeFullMap();
  if (map) {
    map.invalidateSize({ animate: false, pan: false });
    if (map._keptCenter) map.setView(map._keptCenter, map._keptZoom, { animate: false });
  }
  requestAnimationFrame(function () {
    requestAnimationFrame(function () { root.classList.remove('map-resizing'); });
  });
}

function playTransform(container, next, done) {
  mapAnimating = true;
  var finished = false;
  function finish(event) {
    if (finished) return;
    if (event && event.target !== container) return;
    if (event && event.propertyName !== 'transform') return;
    finished = true;
    container.removeEventListener('transitionend', finish);
    done();
  }
  container.addEventListener('transitionend', finish);
  setTimeout(function () { finish(); }, MAP_MS + 80);
  var computed = getComputedStyle(container).transform;
  container.style.transformOrigin = '0 0';
  container.style.willChange = 'transform';
  container.style.transition = 'none';
  if (computed && computed !== 'none') container.style.transform = computed;
  container.getBoundingClientRect();
  container.style.transition = 'transform ' + MAP_MS + 'ms ' + MAP_EASE + ', border-radius ' + MAP_MS + 'ms ' + MAP_EASE;
  container.style.transform = next;
}

function viewRect() {
  var view = window.visualViewport;
  if (!view) return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
  return { left: view.offsetLeft, top: view.offsetTop, width: view.width, height: view.height };
}

function growTransform(rect) {
  var view = viewRect();
  var scaleX = view.width / Math.max(1, rect.width);
  var scaleY = view.height / Math.max(1, rect.height);
  return 'translate(' + (view.left - rect.left) + 'px,' + (view.top - rect.top) + 'px) scale(' + scaleX + ',' + scaleY + ')';
}

function shrinkTransform(rect) {
  var view = viewRect();
  var scaleX = rect.width / Math.max(1, view.width);
  var scaleY = rect.height / Math.max(1, view.height);
  return 'translate(' + (rect.left - view.left) + 'px,' + (rect.top - view.top) + 'px) scale(' + scaleX + ',' + scaleY + ')';
}

function showMapStatus(text) {
  var status = document.getElementById('map-status');
  if (!status) return;
  status.textContent = text;
  status.classList.remove('hidden');
  setTimeout(function () { status.classList.add('hidden'); }, 3200);
}

function mapSheetOpen() {
  var root = document.documentElement;
  return root.classList.contains('map-show-peak') || root.classList.contains('map-show-layers') || root.classList.contains('map-show-collections');
}

function showMapSheet(name, fromPop) {
  var root = document.documentElement;
  var wasOpen = mapSheetOpen();
  ['layers', 'collections', 'peak'].forEach(function (sheet) {
    root.classList.toggle('map-show-' + sheet, sheet === name);
  });
  if (!name) {
    root.classList.remove('map-sheet-tall');
    var detail = document.getElementById('peak-detail');
    if (detail && root.classList.contains('map-expanded')) detail.classList.add('hidden');
    clearSheetMotion();
    if (!fromPop && sheetHistoryPushed) {
      sheetHistoryPushed = false;
      try { history.back(); } catch (err) { sheetHistoryPushed = false; }
      return;
    }
    sheetHistoryPushed = false;
    return;
  }
  if (!wasOpen && !sheetHistoryPushed && root.classList.contains('map-expanded')) {
    try {
      history.pushState({ summitlogMap: true, summitlogSheet: true }, '');
      sheetHistoryPushed = true;
    } catch (err) {
      sheetHistoryPushed = false;
    }
  }
}

function requestCloseSheet() {
  if (document.documentElement.classList.contains('explore-map') && sheetMode === 'peak') {
    closeExplorePeak(false);
    return;
  }
  if (mapSheetOpen()) {
    showMapSheet('', false);
    return;
  }
  var detail = document.getElementById('peak-detail');
  if (detail && !document.documentElement.classList.contains('explore-map')) detail.classList.add('hidden');
}

function clearSheetMotion() {
  var detail = document.getElementById('peak-detail');
  if (!detail) return;
  detail.style.transition = '';
  detail.style.transform = '';
}

function sheetMotionOff() {
  return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function setMapGestures(enabled) {
  if (!map) return;
  var names = ['dragging', 'touchZoom', 'scrollWheelZoom', 'doubleClickZoom', 'boxZoom', 'keyboard'];
  names.forEach(function (name) {
    if (!map[name]) return;
    if (enabled) map[name].enable();
    else map[name].disable();
  });
}

function pushMapHistory() {
  try {
    history.pushState({ summitlogMap: true }, '');
    mapHistoryPushed = true;
  } catch (err) {
    mapHistoryPushed = false;
  }
}

function popMapHistory(fromPop) {
  if (!fromPop && mapHistoryPushed) {
    mapHistoryPushed = false;
    history.back();
  } else {
    mapHistoryPushed = false;
  }
}

function coverMap(container, height) {
  showSpacer(height);
  document.documentElement.classList.add('map-cover');
  document.getElementById('map-container').style.height = '';
  clearMotion(container);
  sizeFullMap();
}

function sizeFullMap() {
  var vv = window.visualViewport;
  var root = document.documentElement;
  if (!vv) return;
  root.style.setProperty('--vv-top', vv.offsetTop + 'px');
  root.style.setProperty('--vv-left', vv.offsetLeft + 'px');
  root.style.setProperty('--vv-width', vv.width + 'px');
  root.style.setProperty('--vv-height', vv.height + 'px');
  if (root.classList.contains('explore-map')) {
    var app = document.getElementById('app');
    if (app) {
      app.style.marginTop = vv.offsetTop + 'px';
      app.style.height = vv.height + 'px';
    }
    if (map) map.invalidateSize({ animate: false, pan: false });
    return;
  }
  if (root.classList.contains('map-cover') && map) map.invalidateSize({ animate: false, pan: false });
}

function sizeExploreMap() {
  sizeFullMap();
  applySheetSnap(false);
}

function bindViewport() {
  if (!window.visualViewport || window.visualViewport.__summitBound) return;
  window.visualViewport.__summitBound = true;
  window.visualViewport.addEventListener('resize', sizeFullMap);
  window.visualViewport.addEventListener('scroll', sizeFullMap);
}

function expandMap() {
  if (mapExpanded || mapAnimating) return;
  var container = mapBox();
  if (!container) return;
  var first = container.getBoundingClientRect();
  var root = document.documentElement;
  mapExpanded = true;
  if (map) {
    map._keptCenter = map.getCenter();
    map._keptZoom = map.getZoom();
  }
  root.classList.add('map-expanded');
  pushMapHistory();
  if (prefersReducedMotion()) {
    coverMap(container, first.height);
    root.classList.add('map-settled');
    container.style.opacity = '0';
    container.getBoundingClientRect();
    container.style.transition = 'opacity 180ms linear';
    container.style.opacity = '1';
    setTimeout(function () {
      container.style.transition = '';
      container.style.opacity = '';
      settleTiles();
      setMapGestures(true);
    }, 190);
    return;
  }
  container.style.borderRadius = '0px';
  playTransform(container, growTransform(first), function () {
    if (!mapExpanded) return;
    coverMap(container, first.height);
    root.classList.add('map-settled');
    mapAnimating = false;
    settleTiles();
    setMapGestures(true);
  });
}

function collapseMap(fromPop) {
  if (mapHistoryLock) return;
  if (!mapExpanded && !mapAnimating) return;
  var container = mapBox();
  var root = document.documentElement;
  var covered = root.classList.contains('map-cover');
  var steps = 0;
  if (!fromPop && sheetHistoryPushed) steps += 1;
  if (!fromPop && mapHistoryPushed) steps += 1;
  sheetHistoryPushed = false;
  mapExpanded = false;
  root.classList.remove('map-settled', 'map-show-layers', 'map-show-collections', 'map-show-peak', 'map-sheet-tall');
  clearSheetMotion();
  setMapGestures(false);
  if (fromPop) {
    mapHistoryPushed = false;
  } else if (steps) {
    mapHistoryPushed = false;
    mapHistoryLock = true;
    try { history.go(-steps); } catch (err) { mapHistoryLock = false; }
  }
  if (!container) return;
  if (prefersReducedMotion()) {
    root.classList.remove('map-expanded', 'map-cover');
    clearMotion(container);
    hideSpacer();
    mapAnimating = false;
    fitMap();
    settleTiles();
    return;
  }
  if (!covered) {
    root.classList.remove('map-expanded');
    container.style.borderRadius = '';
    playTransform(container, 'translate(0px, 0px) scale(1, 1)', function () {
      clearMotion(container);
      mapAnimating = false;
    });
    return;
  }
  root.classList.remove('map-expanded');
  var spacer = document.getElementById('map-spacer');
  var target = spacer ? spacer.getBoundingClientRect() : container.getBoundingClientRect();
  container.style.borderRadius = '12px';
  playTransform(container, shrinkTransform(target), function () {
    root.classList.remove('map-cover');
    clearMotion(container);
    hideSpacer();
    mapAnimating = false;
    fitMap();
    settleTiles();
  });
}

function bindMapHandle() {
  var handle = document.getElementById('map-handle');
  if (!handle) return;
  var swipe = null;
  handle.addEventListener('pointerdown', function (event) {
    if (!mapExpanded || mapAnimating || !document.documentElement.classList.contains('map-settled')) return;
    swipe = { id: event.pointerId, y: event.clientY, lastY: event.clientY, lastT: Date.now(), dy: 0, vy: 0 };
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener('pointermove', function (event) {
    if (!swipe || event.pointerId !== swipe.id) return;
    var now = Date.now();
    swipe.vy = (event.clientY - swipe.lastY) / Math.max(1, now - swipe.lastT);
    swipe.lastY = event.clientY;
    swipe.lastT = now;
    swipe.dy = Math.max(0, event.clientY - swipe.y);
    var container = mapBox();
    container.style.transition = 'none';
    container.style.transform = 'translateY(' + swipe.dy + 'px)';
  });
  function endSwipe(event) {
    if (!swipe || event.pointerId !== swipe.id) return;
    var dy = swipe.dy;
    var vy = swipe.vy;
    swipe = null;
    if (dy > 96 || vy > 0.65) {
      collapseMap(false);
      return;
    }
    var container = mapBox();
    container.style.transition = 'transform 280ms ' + MAP_EASE;
    container.style.transform = 'translateY(0px)';
    container.addEventListener('transitionend', function clear(ev) {
      if (ev.propertyName !== 'transform') return;
      container.removeEventListener('transitionend', clear);
      container.style.transition = '';
      container.style.transform = '';
    });
  }
  handle.addEventListener('pointerup', endSwipe);
  handle.addEventListener('pointercancel', endSwipe);
}

function bindMarkerPress(root) {
  var press = null;
  root.addEventListener('pointerdown', function (event) {
    if (event.pointerType === 'mouse') return;
    var marker = event.target && event.target.closest ? event.target.closest('.leaflet-marker-icon') : null;
    if (!marker) return;
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, marker: marker, pan: false };
    marker.classList.add('is-press');
  });
  root.addEventListener('pointermove', function (event) {
    if (!press || event.pointerId !== press.id || press.pan) return;
    if (Math.abs(event.clientX - press.x) > 8 || Math.abs(event.clientY - press.y) > 8) {
      press.pan = true;
      press.marker.classList.remove('is-press');
      press.marker.classList.remove('is-pop');
    }
  });
  function endPress(event) {
    if (!press || event.pointerId !== press.id) return;
    var marker = press.marker;
    var pan = press.pan;
    press = null;
    marker.classList.remove('is-press');
    if (pan || prefersReducedMotion()) return;
    marker.classList.remove('is-pop');
    marker.offsetWidth;
    marker.classList.add('is-pop');
    setTimeout(function () { marker.classList.remove('is-pop'); }, 220);
  }
  root.addEventListener('pointerup', endPress);
  root.addEventListener('pointercancel', endPress);
}

function initMap() {
  if (typeof L === 'undefined') {
    showMapFallback();
    return;
  }
  try {
    if (!map) {
      configureMarkerIcons();
      map = L.map('map-container', {
        zoomControl: false,
        dragging: false,
        touchZoom: false,
        scrollWheelZoom: false,
        doubleClickZoom: false,
        boxZoom: false,
        keyboard: false
      }).setView([46.3, 9.5], 5);
      mutedTiles().addTo(map);
      quietAttribution(map);
      map.on('locationerror', function () {
        showMapStatus('Location is unavailable on this device.');
      });
      map.on('zoomend moveend', function () { updateMapMarkers(); });
      bindMarkerPress(map.getContainer());
      map.on('click', function (event) {
        if (suppressMapClick) {
          suppressMapClick = false;
          return;
        }
        if (mapFocus && event.latlng && !focusContains(event.latlng.lat, event.latlng.lng)) {
          clearMapFocus();
          return;
        }
        if (sheetMode === 'peak' || mapSheetOpen()) requestCloseSheet();
      });
      var mapTap = null;
      var mapPointers = 0;
      var mapPinch = false;
      var mapEl = document.getElementById('map-container');
      mapEl.addEventListener('pointerdown', function (event) {
        mapPointers += 1;
        if (mapPointers > 1) mapPinch = true;
        if (event.target.closest && event.target.closest('.leaflet-control, .leaflet-interactive, .leaflet-marker-icon, .photo-pin, .pin-dot, .pin-cluster')) return;
        mapTap = { id: event.pointerId, x: event.clientX, y: event.clientY };
      });
      mapEl.addEventListener('pointerup', function (event) {
        mapPointers = Math.max(0, mapPointers - 1);
        var pinched = mapPinch;
        if (!mapPointers) mapPinch = false;
        if (!mapTap || event.pointerId !== mapTap.id) return;
        var dx = event.clientX - mapTap.x;
        var dy = event.clientY - mapTap.y;
        mapTap = null;
        if (pinched || dx * dx + dy * dy > 64) return;
        if (window.SummitDiscover && SummitDiscover.close) SummitDiscover.close();
        if (sheetMode === 'peak' || mapSheetOpen()) requestCloseSheet();
      });
      mapEl.addEventListener('pointercancel', function (event) {
        mapPointers = Math.max(0, mapPointers - 1);
        if (!mapPointers) mapPinch = false;
        if (mapTap && event.pointerId === mapTap.id) mapTap = null;
      });
      mapEl.addEventListener('click', function (event) {
        var marker = event.target.closest && event.target.closest('.leaflet-marker-icon, .leaflet-interactive, .photo-pin, .pin-dot, .pin-cluster');
        if (!marker || !window.SummitDiscover || !SummitDiscover.close) return;
        SummitDiscover.close();
      });
      syncAreas();
    }
    updateMapMarkers();
    setTimeout(function () { if (map) map.invalidateSize(); }, 100);
  } catch (err) {
    showMapFallback();
  }
}

function mutedTiles() {
  return L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', {
    attribution: '',
    maxZoom: 16,
    errorTileUrl: 'icons/tile-offline.svg'
  });
}

function quietAttribution(leafletMap) {
  if (leafletMap && leafletMap.attributionControl) leafletMap.attributionControl.setPrefix('');
}

function addCircle(item, color, popup) {
  if (!Lgc.hasCoords(item)) return;
  var marker = L.circleMarker([item.lat, item.lng], {
    radius: 8,
    color: color,
    fillColor: color,
    fillOpacity: 0.88,
    weight: 2
  }).addTo(map);
  marker.bindPopup(popup || markerPopup(item));
  markers.push(marker);
}

var mapFilter = 'all';
var mapQuery = '';
var mapQueryFold = '';

function rememberPeakKeys(peak) {
  if (!peak || peak._fold) return peak;
  peak._fold = Partners.fold(peak.name || '');
  peak._norm = Col.normName(peak.name || '');
  peak._aliasFold = (peak.aliases || []).map(function (alias) { return Partners.fold(alias); });
  return peak;
}

function featureMatchesQuery(name, foldKey, normKey) {
  if (!mapQueryFold) return true;
  var folded = foldKey || Partners.fold(name);
  if (folded.indexOf(mapQueryFold) >= 0) return true;
  var norm = normKey || Col.normName(name);
  return norm.indexOf(mapQueryFold) >= 0;
}

var mapPeakPoolCache = null;
var mapPeakPoolData = null;
var mapPeakPoolLists = null;
function mapPeakPool() {
  if (mapPeakPoolCache && mapPeakPoolData === collectionData && mapPeakPoolLists === sourcedLists) return mapPeakPoolCache;
  mapPeakPoolData = collectionData;
  mapPeakPoolLists = sourcedLists;
  mapPeakPoolCache = dedupedMapPeaks();
  mapPeakPoolCache.forEach(rememberPeakKeys);
  return mapPeakPoolCache;
}

var rankByWiki = {};
var rankByNorm = {};
var mapFocus = null;
var focusMask = null;

function indexPeakRanks(peaks) {
  (peaks || []).forEach(function (peak) {
    if (!peak) return;
    if (peak.wikidata) rankByWiki[peak.wikidata] = peak;
    var norm = peak._norm || Col.normName(peak.name || '');
    if (norm) rankByNorm[norm] = peak;
  });
}

function rankOf(peak) {
  if (!peak) return 'secondary';
  if (peak.rank) return peak.rank;
  var known = (peak.wikidata && rankByWiki[peak.wikidata]) || (peak._norm && rankByNorm[peak._norm]);
  if (known && known.rank) return known.rank;
  if ((peak.elevation || 0) < 3000) return 'low';
  return 'secondary';
}

function focusContains(lat, lng) {
  if (!mapFocus || !Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return lat <= mapFocus.north && lat >= mapFocus.south && lng <= mapFocus.east && lng >= mapFocus.west;
}

function showAtZoom(rank, zoom, personal, zone) {
  if (personal) return true;
  if (zone === 'inside') return true;
  if (zone === 'outside') return rank === 'major';
  if (rank === 'ridge' || rank === 'low') return zoom >= 12;
  if (rank === 'secondary') return zoom >= 10;
  return true;
}

function mapFeatures() {
  var list = [];
  var active = activeCollectionRecord();
  var personal = window.SummitLayers && SummitLayers.personal ? SummitLayers.personal() : { planned: false, done: false };
  var plannedNames = {};
  var doneNames = {};
  var doneIds = {};
  items.forEach(function (item) {
    if (!item || !item.name) return;
    if (item.status === 'planned') plannedNames[String(item.name).trim().toLowerCase()] = true;
    else if (item.kind === 'peak') {
      doneNames[Col.normName(item.name)] = true;
      if (item.collectionId) doneIds[item.collectionId] = true;
    }
  });
  function peakPlanned(name) { return !!plannedNames[String(name || '').trim().toLowerCase()]; }
  function peakDone(peak) {
    if (peak && peak.id && doneIds[peak.id]) return true;
    var key = peak && (peak._norm || Col.normName(peak.name));
    return !!doneNames[key];
  }
  function passesPersonal(planned, done) {
    if (!personal.planned && !personal.done) return true;
    if (personal.planned && planned) return true;
    if (personal.done && done) return true;
    return false;
  }
  var mountaineering = !window.SummitLayers || !SummitLayers.on || SummitLayers.on('mountaineering');
  var showPeaks = mountaineering;
  var showTreks = window.SummitLayers && SummitLayers.on ? SummitLayers.on('hiking') : (mapFilter === 'all' || mapFilter === 'treks');
  if (active && active.kind === 'treks') {
    showPeaks = false;
    showTreks = true;
  } else if (active && active.peaks) {
    if (!mountaineering) return [];
    showTreks = false;
    active.peaks.forEach(function (peak) {
      rememberPeakKeys(peak);
      if (!featureMatchesQuery(peak.name, peak._fold, peak._norm)) return;
      var planned = peakPlanned(peak.name);
      var done = peakDone(peak);
      if (!passesPersonal(planned, done)) return;
      var rank = rankOf(peak);
      var zone = mapFocus ? (focusContains(peak.lat, peak.lng) ? 'inside' : 'outside') : '';
      if (!showAtZoom(rank, map ? map.getZoom() : 6, planned || done, zone)) return;
      list.push({ type: 'peak', name: peak.name, lat: peak.lat, lng: peak.lng, peak: peak, planned: planned, done: done, rank: rank, zone: zone });
    });
    return list.filter(function (feature) { return Number.isFinite(feature.lat) && Number.isFinite(feature.lng); });
  }
  var view = map && map.getBounds ? map.getBounds() : null;
  var north = view ? view.getNorth() : 0;
  var south = view ? view.getSouth() : 0;
  var east = view ? view.getEast() : 0;
  var west = view ? view.getWest() : 0;
  function inside(lat, lng) {
    if (!view) return true;
    return lat <= north && lat >= south && lng <= east && lng >= west;
  }
  if (showPeaks && collectionData) {
    var pool = mapPeakPool();
    var seenPeak = {};
    pool.forEach(function (peak) {
      if (!inside(peak.lat, peak.lng)) {
        if (peak.wikidata) seenPeak[peak.wikidata] = true;
        seenPeak[peak._norm] = true;
        return;
      }
      if (!featureMatchesQuery(peak.name, peak._fold, peak._norm)) return;
      var planned = peakPlanned(peak.name);
      var done = peakDone(peak);
      if (!passesPersonal(planned, done)) return;
      var rank = rankOf(peak);
      var zone = mapFocus ? (focusContains(peak.lat, peak.lng) ? 'inside' : 'outside') : '';
      if (!showAtZoom(rank, map ? map.getZoom() : 6, planned || done, zone)) return;
      if (peak.wikidata) seenPeak[peak.wikidata] = true;
      seenPeak[peak._norm] = true;
      list.push({ type: 'peak', name: peak.name, lat: peak.lat, lng: peak.lng, peak: peak, planned: planned, done: done, rank: rank, zone: zone });
    });
    if (window.SummitRanges) {
      if (!SummitRanges.ready()) SummitRanges.ensureDisplay(function (peaks) {
        (peaks || []).forEach(rememberPeakKeys);
        indexPeakRanks(peaks);
        updateMapMarkers();
      });
      else SummitRanges.peaks().forEach(function (peak) {
        if (!inside(peak.lat, peak.lng)) return;
        rememberPeakKeys(peak);
        if ((peak.wikidata && seenPeak[peak.wikidata]) || seenPeak[peak._norm]) return;
        var named = !mapQueryFold || featureMatchesQuery(peak.name, peak._fold, peak._norm) || (peak._aliasFold || []).some(function (alias) { return alias.indexOf(mapQueryFold) >= 0; });
        if (!named) return;
        var extraPlanned = peakPlanned(peak.name);
        var extraDone = peakDone(peak);
        if (!passesPersonal(extraPlanned, extraDone)) return;
        var extraRank = rankOf(peak);
        var extraZone = mapFocus ? (focusContains(peak.lat, peak.lng) ? 'inside' : 'outside') : '';
        if (!showAtZoom(extraRank, map ? map.getZoom() : 6, extraPlanned || extraDone, extraZone)) return;
        list.push({ type: 'peak', name: peak.name, lat: peak.lat, lng: peak.lng, peak: peak, planned: extraPlanned, done: extraDone, extra: true, rank: extraRank, zone: extraZone });
      });
    }
  }
  if (showPeaks && mapFilter !== '4000') {
    plannedItems().concat(doneItems()).forEach(function (item) {
      if (!Lgc.hasCoords(item) || collectionPeakByName(item)) return;
      if (!featureMatchesQuery(item.name)) return;
      var planned = item.status === 'planned';
      if (!passesPersonal(planned, !planned)) return;
      list.push({ type: 'item', name: item.name, lat: item.lat, lng: item.lng, item: item, planned: planned, done: !planned });
    });
  }
  if (showTreks) {
    Lgc.FAMOUS.forEach(function (place) {
      if (place.kind !== 'hike' || !featureMatchesQuery(place.name)) return;
      list.push({ type: 'trek', name: place.name, lat: place.lat, lng: place.lng, place: place });
    });
  }
  if (showPeaks && document.getElementById('osm-layer') && document.getElementById('osm-layer').checked) {
    osmMarkers.forEach(function (place) {
      if (!featureMatchesQuery(place.name)) return;
      list.push({ type: 'osm', name: place.name, lat: place.lat, lng: place.lng, place: place });
    });
  }
  list = list.filter(function (feature) { return Number.isFinite(feature.lat) && Number.isFinite(feature.lng); });
  if (window.discoverPeakIds) {
    list = list.filter(function (feature) {
      if (!feature.peak || !feature.peak.id) return feature.type !== 'peak';
      return !!window.discoverPeakIds[feature.peak.id];
    });
  }
  return list;
}

function featuresInView(features) {
  if (!map) return features;
  var bounds = map.getBounds();
  return features.filter(function (feature) {
    return bounds.contains([feature.lat, feature.lng]);
  });
}

function safePhotoUrl(url) {
  return typeof url === 'string' && /^https:\/\/(thumb|upload)\.wikimedia\.org\//.test(url) ? url : '';
}

function pinPhotoUrl(url) {
  var safe = safePhotoUrl(url);
  if (!safe) return '';
  return safe.replace(/\/\d+px-/, '/120px-');
}

function markerClass(feature) {
  if (feature.type === 'trek') return ' is-trek';
  if (feature.done) return ' is-done';
  if (feature.planned) return ' is-planned';
  return '';
}

function photoFace(feature) {
  var photo = feature.peak ? photoRecord(feature.peak) : (feature.type === 'trek' ? peakPhotos['place:' + feature.name] : null);
  var src = pinPhotoUrl(photo && photo.thumb);
  if (!src) return '<span class="pin-face"></span>';
  return '<span class="pin-face" style="background-image:url(\'' + src.replace(/'/g, '') + '\')"></span>';
}

function openFeature(feature) {
  if (feature.type === 'peak') showPeakDetail(feature.peak);
  else if (feature.type === 'trek') showTrailSheet(feature.place);
  else if (feature.item) showMemoryOrPlan(feature.item);
  else if (feature.place) showTrailSheet(feature.place);
}

function showMemoryOrPlan(item) {
  if (item.status === 'planned') {
    selectTab('plan');
    showPlanDetail(item.id);
    return;
  }
  selectTab('logbook');
  showMemory(item.id);
}

var liveMarkers = {};
var appliedQuery = '';
var appliedFilter = 'all';

function addDivMarker(lat, lng, icon, onClick, key, animateIn, tooltip) {
  var marker = L.marker([lat, lng], { icon: icon, keyboard: false });
  if (tooltip) marker.bindTooltip(tooltip, { direction: 'top', opacity: 0.95, className: 'peak-tip' });
  marker.on('click', function (event) {
    suppressMapClick = true;
    if (event.originalEvent) L.DomEvent.stopPropagation(event.originalEvent);
    onClick();
  });
  marker.addTo(map);
  liveMarkers[key] = marker;
  markers.push(marker);
  syncMarkerState(marker, icon && icon.options && icon.options.className);
  var node = marker.getElement();
  if (node && animateIn && !prefersReducedMotion()) {
    node.classList.add('pin-enter');
    requestAnimationFrame(function () { node.classList.add('pin-in'); });
  }
  return marker;
}

function retireMarker(key, animateOut) {
  var marker = liveMarkers[key];
  if (!marker) return;
  delete liveMarkers[key];
  var node = marker.getElement();
  if (node && animateOut && !prefersReducedMotion()) {
    node.classList.add('pin-leave');
    setTimeout(function () {
      if (map && marker) map.removeLayer(marker);
    }, 220);
    return;
  }
  if (map) map.removeLayer(marker);
}

function updateMapSummary(count, noun) {
  var summary = document.getElementById('map-summary');
  if (!summary) return;
  var label = count === 1 ? noun.replace(/s$/, '') : noun;
  summary.textContent = count + ' ' + label + ' in view';
}

function featureKey(feature) {
  if (feature.peak && feature.peak.id) return 'peak:' + feature.peak.id;
  return feature.type + ':' + feature.name;
}

function markerLabel(name) {
  var text = String(name || '').split('/')[0].trim();
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function declutterPeaks(features, zoom) {
  var peaks = [];
  var rest = [];
  features.forEach(function (feature) {
    if (feature.type === 'peak') peaks.push(feature);
    else rest.push(feature);
  });
  var lat = map ? map.getCenter().lat : 46;
  var metres = 156543.03 * Math.cos(lat * Math.PI / 180) / Math.pow(2, zoom || 6);
  // Overview cells are about a label wide, so names do not stack.
  var cellPx = zoom < 9 ? 72 : zoom < 12 ? 34 : 22;
  var cell = (metres * cellPx) / 111320;
  if (!(cell > 0)) return features;
  var kept = {};
  function score(feature) {
    var tier = (feature.planned || feature.done) ? 4 : feature.rank === 'major' ? 3 : feature.rank === 'secondary' ? 2 : feature.rank === 'ridge' ? 1 : 0;
    var prom = (feature.peak && feature.peak.prominence) || 0;
    var ele = (feature.peak && feature.peak.elevation) || 0;
    return tier * 1e12 + prom * 1e6 + ele;
  }
  peaks.forEach(function (feature) {
    var key = Math.floor(feature.lat / cell) + ':' + Math.floor(feature.lng / cell);
    var prev = kept[key];
    if (!prev || score(feature) > score(prev)) kept[key] = feature;
  });
  var winners = [];
  Object.keys(kept).forEach(function (key) { winners.push(kept[key]); });
  return winners.concat(rest);
}

function peakMarker(feature, zoom) {
  var rank = feature.rank || 'secondary';
  var personal = !!(feature.planned || feature.done);
  var labelOn = personal ? zoom >= 11 : (rank === 'major' && zoom >= 7) || (rank === 'secondary' && zoom >= 12) || (rank === 'ridge' && zoom >= 14);
  var outside = feature.zone === 'outside';
  if (outside) labelOn = false;
  var labelHtml = '<span class="pin-label' + (labelOn ? ' is-on' : '') + '">' + markerLabel(feature.name) + '</span>';
  var state = markerClass(feature) + (outside ? ' is-outside' : '');
  function shell(inner, originX, originY, size, anchor) {
    return {
      className: state,
      html: '<span class="pin-hit" style="transform-origin:' + originX + 'px ' + originY + 'px">' + inner + labelHtml + '</span>',
      iconSize: size,
      iconAnchor: anchor,
      tip: labelOn ? '' : (feature.name || '')
    };
  }
  if (personal) {
    var drawn = shell(photoFace(feature), 14, 14, [28, 28], [14, 14]);
    drawn.className = 'photo-pin' + state;
    return drawn;
  }
  if (rank === 'major') {
    var major = shell('<svg class="pin-tri pin-tri-major" viewBox="0 0 12 10" aria-hidden="true"><polygon points="6,0.7 11.3,9.3 0.7,9.3"/></svg>', 6, 10, [13, 11], [6, 10]);
    major.className = 'marker-major' + state;
    return major;
  }
  if (rank === 'ridge') {
    var ridge = shell('<span class="pin-ridge"></span>', 5, 5, [10, 10], [5, 5]);
    ridge.className = 'marker-ridge' + state;
    return ridge;
  }
  var secondary = shell('<svg class="pin-tri pin-tri-sec" viewBox="0 0 12 10" aria-hidden="true"><polygon points="6,1.2 10.6,9 1.4,9"/></svg>', 4, 7, [9, 8], [4, 7]);
  secondary.className = 'marker-sec' + state;
  return secondary;
}

function markerSpecs() {
  var features = mapFeatures();
  var visible = declutterPeaks(featuresInView(features), map ? map.getZoom() : 6);
  var peakCount = visible.filter(function (feature) { return feature.type !== 'trek'; }).length;
  var trailCount = visible.filter(function (feature) { return feature.type === 'trek'; }).length;
  if (mapFilter === 'treks') updateMapSummary(trailCount, 'trails');
  else updateMapSummary(peakCount, 'peaks');
  var zoom = map.getZoom();
  var specs = [];
  visible.forEach(function (feature) {
    if (feature.type !== 'peak') {
      specs.push(dotSpec(feature, feature.lat, feature.lng, 'dot:' + featureKey(feature)));
      return;
    }
    var drawn = peakMarker(feature, zoom);
    specs.push({
      key: feature.rank + ':' + featureKey(feature),
      lat: feature.lat,
      lng: feature.lng,
      tooltip: drawn.tip || '',
      icon: L.divIcon(drawn),
      onClick: function () { openFeature(feature); }
    });
  });
  return specs;
}

function dotSpec(feature, lat, lng, key) {
  return {
    key: key,
    lat: lat,
    lng: lng,
    tooltip: feature.name || '',
    icon: L.divIcon({
      className: 'pin-dot' + markerClass(feature),
      html: '<span></span>',
      iconSize: [16, 16],
      iconAnchor: [8, 8]
    }),
    onClick: function () { openFeature(feature); }
  };
}

function syncMarkerState(marker, className) {
  var node = marker && marker.getElement ? marker.getElement() : marker;
  if (!node) return;
  var names = String(className || '').split(/\s+/);
  var done = names.indexOf('is-done') >= 0;
  ['is-done', 'is-planned', 'is-trek'].forEach(function (name) {
    node.classList.toggle(name, names.indexOf(name) >= 0);
  });
  node.classList.remove('pin-leave');
  if (marker && marker.setZIndexOffset) marker.setZIndexOffset(done ? 800 : 0);
}

var mapMarkerFrame = 0;
function updateMapMarkers() {
  if (mapMarkerFrame) return;
  mapMarkerFrame = requestAnimationFrame(function () {
    mapMarkerFrame = 0;
    paintMapMarkers();
  });
}
function paintFocusChip() {
  var chip = document.getElementById('map-focus-chip');
  var name = document.getElementById('map-focus-name');
  if (!chip) return;
  chip.classList.toggle('hidden', !mapFocus);
  if (name) name.textContent = mapFocus ? mapFocus.name : '';
}

var focusHazeEl = null;
var focusHazeBound = false;
var focusHazeTimer = 0;

function ensureFocusHaze() {
  if (focusHazeEl) return focusHazeEl;
  var el = document.createElement('div');
  el.className = 'focus-haze';
  el.setAttribute('aria-hidden', 'true');
  map.getContainer().appendChild(el);
  focusHazeEl = el;
  if (!focusHazeBound) {
    map.on('move zoom resize', positionFocusHaze);
    focusHazeBound = true;
  }
  return el;
}

function positionFocusHaze() {
  if (!focusHazeEl || !mapFocus || !map) return;
  var sw = map.latLngToContainerPoint([mapFocus.south, mapFocus.west]);
  var ne = map.latLngToContainerPoint([mapFocus.north, mapFocus.east]);
  var cx = (sw.x + ne.x) / 2;
  var cy = (sw.y + ne.y) / 2;
  var rx = Math.max(48, Math.abs(ne.x - sw.x) / 2);
  var ry = Math.max(48, Math.abs(ne.y - sw.y) / 2);
  var viewW = map.getSize().x || 390;
  var feather = Math.max(80, Math.min(140, viewW * 0.3));
  var ox = rx + feather;
  var oy = ry + feather;
  var inner = Math.max(12, Math.min(86, (rx / ox) * 100));
  var mask = 'radial-gradient(ellipse ' + Math.round(ox) + 'px ' + Math.round(oy) + 'px at ' + Math.round(cx) + 'px ' + Math.round(cy) + 'px, transparent 0, transparent ' + inner.toFixed(1) + '%, #000 100%)';
  var el = focusHazeEl;
  el.style.webkitMaskImage = mask;
  el.style.maskImage = mask;
}

function paintFocusMask() {
  if (!map) return;
  if (!mapFocus) {
    if (!focusHazeEl) return;
    var fading = focusHazeEl;
    fading.classList.remove('is-on');
    clearTimeout(focusHazeTimer);
    var drop = function () {
      if (mapFocus || !fading.parentNode) return;
      fading.parentNode.removeChild(fading);
      if (focusHazeEl === fading) focusHazeEl = null;
    };
    if (prefersReducedMotion()) drop();
    else focusHazeTimer = setTimeout(drop, 260);
    return;
  }
  var fresh = !focusHazeEl || !focusHazeEl.classList.contains('is-on');
  var el = ensureFocusHaze();
  clearTimeout(focusHazeTimer);
  positionFocusHaze();
  if (!fresh) return;
  el.classList.remove('is-on');
  if (prefersReducedMotion()) {
    el.classList.add('is-on');
    return;
  }
  requestAnimationFrame(function () {
    requestAnimationFrame(function () {
      if (focusHazeEl === el && mapFocus) el.classList.add('is-on');
    });
  });
}

function syncFocusButton() {
  var button = document.getElementById('map-focus-here');
  if (!button || !map) return;
  button.classList.toggle('hidden', !!mapFocus || map.getZoom() < 11);
}

function setMapFocus(spec) {
  if (!spec) {
    clearMapFocus();
    return;
  }
  if (spec.points && spec.points.length) {
    var south = 90;
    var north = -90;
    var west = 180;
    var east = -180;
    spec.points.forEach(function (point) {
      south = Math.min(south, point[0]);
      north = Math.max(north, point[0]);
      west = Math.min(west, point[1]);
      east = Math.max(east, point[1]);
    });
    var pad = 0.06;
    mapFocus = { name: spec.name || 'This area', south: south - pad, north: north + pad, west: west - pad, east: east + pad };
  } else {
    var radius = spec.radiusKm || 8;
    var lat = spec.lat;
    var lng = spec.lng;
    var dLat = radius / 111;
    var dLng = radius / (111 * Math.max(0.2, Math.cos(lat * Math.PI / 180)));
    mapFocus = { name: spec.name || 'This area', south: lat - dLat, north: lat + dLat, west: lng - dLng, east: lng + dLng };
  }
  paintFocusChip();
  paintFocusMask();
  syncFocusButton();
  updateMapMarkers();
  if (typeof renderMapSuggestions === 'function') renderMapSuggestions();
}

function clearMapFocus() {
  mapFocus = null;
  paintFocusChip();
  paintFocusMask();
  syncFocusButton();
  updateMapMarkers();
  if (typeof renderMapSuggestions === 'function') renderMapSuggestions();
}

function focusHere() {
  if (!map) return;
  var center = map.getCenter();
  var name = 'This area';
  var nearest = null;
  if (window.SummitRanges && SummitRanges.peaks) {
    SummitRanges.peaks().forEach(function (peak) {
      if (peak.rank !== 'major') return;
      var gap = Math.abs(peak.lat - center.lat) + Math.abs(peak.lng - center.lng);
      if (!nearest || gap < nearest.gap) nearest = { gap: gap, name: peak.subrange || peak.name };
    });
  }
  if (nearest && nearest.gap < 0.8) name = String(nearest.name || '').split('/')[0].trim();
  setMapFocus({ name: name, lat: center.lat, lng: center.lng, radiusKm: map.getZoom() >= 13 ? 5 : 9 });
}

window.setMapFocus = setMapFocus;
window.clearMapFocus = clearMapFocus;
window.focusContains = focusContains;

function paintMapMarkers() {
  if (!map) return;
  syncFocusButton();
  var animate = mapQuery !== appliedQuery || mapFilter !== appliedFilter;
  appliedQuery = mapQuery;
  appliedFilter = mapFilter;
  var specs = markerSpecs();
  var wanted = {};
  specs.forEach(function (spec) { wanted[spec.key] = spec; });
  Object.keys(liveMarkers).forEach(function (key) {
    if (!wanted[key]) retireMarker(key, animate);
  });
  specs.forEach(function (spec) {
    var existing = liveMarkers[spec.key];
    if (existing) {
      existing.setLatLng([spec.lat, spec.lng]);
      if (existing.setIcon && spec.icon) existing.setIcon(spec.icon);
      syncMarkerState(existing, spec.icon && spec.icon.options && spec.icon.options.className);
      return;
    }
    addDivMarker(spec.lat, spec.lng, spec.icon, spec.onClick, spec.key, animate, spec.tooltip);
  });
  markers = Object.keys(liveMarkers).map(function (key) { return liveMarkers[key]; });
  if (window.SummitLayers) SummitLayers.draw(map);
}

function loadPeaksInView() {
  if (!map || typeof Over === 'undefined') return;
  if (!navigator.onLine) {
    setMapNote('Offline. Famous routes stay available. Peaks in this view need a connection.');
    return;
  }
  var gate = Over.canFetch(map.getZoom(), Date.now());
  if (!gate.ok) {
    setMapNote(gate.reason);
    return;
  }
  var bounds = map.getBounds();
  var box = { south: bounds.getSouth(), west: bounds.getWest(), north: bounds.getNorth(), east: bounds.getEast() };
  var key = Over.bboxKey(box);
  var cached = Store.readCache('peaks', key);
  if (cached) {
    osmMarkers = cached;
    document.getElementById('osm-layer').checked = true;
    updateMapMarkers();
    setMapNote('Showing saved OpenStreetMap peaks for this area.');
    return;
  }
  Over.noteRequest(Date.now());
  setMapNote('Asking OpenStreetMap…');
  fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: 'data=' + encodeURIComponent(Over.buildQuery(box))
  }).then(function (response) {
    if (!response.ok) throw new Error('Overpass ' + response.status);
    return response.json();
  }).then(function (data) {
    osmMarkers = Over.parseElements(data);
    Store.writeCache('peaks', key, osmMarkers);
    document.getElementById('osm-layer').checked = true;
    updateMapMarkers();
    setMapNote(osmMarkers.length ? osmMarkers.length + ' peaks from OpenStreetMap.' : 'No named peaks in this view.');
  }).catch(function () {
    setMapNote('OpenStreetMap did not answer. Famous routes are still listed below.');
  });
}

// ---- Partner queues ----
var AVATAR_COLORS = ['#1e3a5f', '#3f2d12', '#1f3d32', '#3b1d3a', '#243044', '#3a2a1b'];

function rebuildObjectives() {
  objectiveCatalog = Partners.buildCatalog({
    peaks: dedupedMapPeaks(),
    famous: Lgc.FAMOUS,
    logs: doneItems(),
    backlog: plannedItems(),
    region: collectionData ? collectionData.region : 'Alps'
  });
}

function refreshActiveObjective() {
  if (!activeObjective) {
    renderSuggestions();
    return;
  }
  var next = null;
  var want = Partners.fold(activeObjective.name);
  objectiveCatalog.forEach(function (objective) {
    if (Partners.fold(objective.name) === want) next = objective;
  });
  if (next) activeObjective = next;
  renderSuggestions();
  if (!document.getElementById('objective-page').classList.contains('hidden')) renderObjective();
}

function avatarNode(initials, key) {
  var index = 0;
  String(key || '').split('').forEach(function (ch) { index += ch.charCodeAt(0); });
  return el('span', {
    class: 'avatar',
    'aria-hidden': 'true',
    style: 'background:' + AVATAR_COLORS[index % AVATAR_COLORS.length],
    text: initials || '?'
  });
}

function showPartnerSearch() {
  activePerson = null;
  joinFormOpen = false;
  partnerReturn = 'search';
  showPartnerFlow();
  document.getElementById('partner-home').classList.remove('hidden');
  var find = document.getElementById('partner-find');
  if (find) find.classList.remove('hidden');
  document.getElementById('objective-page').classList.add('hidden');
  document.getElementById('partner-profile').classList.add('hidden');
  var panel = document.getElementById('messages-panel');
  var chat = document.getElementById('chat-screen');
  var shared = document.getElementById('shared-plan-view');
  if (panel) panel.classList.remove('hidden');
  if (chat) chat.classList.add('hidden');
  if (shared) shared.classList.add('hidden');
  if (window.SummitConnections) SummitConnections.refresh();
  var mine = document.getElementById('my-partners');
  if (mine) mine.classList.remove('hidden');
  if (window.SummitChat) {
    if (window.SummitAccount && SummitAccount.user()) SummitChat.refresh();
    else SummitChat.renderInbox();
  }
  renderSuggestions();
}

function showObjective(objective) {
  if (!objective) return;
  activeObjective = objective;
  activePerson = null;
  joinFormOpen = false;
  showPartnerFlow();
  document.getElementById('partner-home').classList.add('hidden');
  document.getElementById('objective-page').classList.remove('hidden');
  document.getElementById('partner-profile').classList.add('hidden');
  var panel = document.getElementById('messages-panel');
  if (panel) panel.classList.add('hidden');
  renderObjective();
  var mainEl = document.querySelector('#app main');
  if (mainEl) mainEl.scrollTop = 0;
}

function markedName(text, query) {
  var parts = window.SummitRanges && SummitRanges.mark ? SummitRanges.mark(text, query) : [{ text: text, match: false }];
  var span = el('span', { class: 'suggestion-name' });
  parts.forEach(function (part) {
    if (!part.text) return;
    span.appendChild(part.match ? el('mark', { text: part.text }) : document.createTextNode(part.text));
  });
  return span;
}

function suggestHits(query, rangeHits) {
  var hits = [];
  (rangeHits || []).forEach(function (hit) {
    if (hit.type === 'peak' || hit.type === 'route') hits.push(hit);
  });
  if (window.SummitLayers && SummitLayers.search) {
    SummitLayers.search(query).forEach(function (hit) {
      if (hit.type === 'area') hits.push(hit);
    });
  }
  Partners.searchObjectives(objectiveCatalog, query, 6).forEach(function (objective) {
    hits.push({
      type: objective.kind === 'hike' ? 'trek' : 'peak',
      id: objective.id,
      name: objective.name,
      score: Partners.scoreObjective(query, objective),
      elevation: objective.elevation,
      subrange: objective.region || objective.range || '',
      objective: objective
    });
  });
  return window.SummitRanges && SummitRanges.nest ? SummitRanges.nest(hits) : [];
}

function objectiveFromHit(hit) {
  if (!hit) return null;
  if (hit.objective) return hit.objective;
  if (hit.type === 'route') {
    var digits = String(hit.url || '').match(/(\d+)\/?$/);
    return {
      id: digits ? 'route:' + digits[1] : '',
      name: hit.name,
      kind: 'route',
      grade: hit.grade || '',
      peakId: hit.peakId ? 'range:' + hit.peakId : '',
      peakName: hit.peakName || '',
      elevation: hit.elevation,
      subrange: hit.subrange || ''
    };
  }
  if (hit.type === 'area') {
    return { id: hit.id ? 'area:' + hit.id : '', name: hit.name, kind: 'area', range: hit.areaName || '' };
  }
  return {
    id: hit.id && String(hit.id).indexOf('osm-') === 0 ? 'range:' + hit.id : (hit.id || ''),
    name: hit.name,
    kind: hit.type === 'trek' ? 'hike' : 'peak',
    elevation: hit.elevation,
    subrange: hit.subrange || ''
  };
}

function renderSuggestList(list, input, rows, query, idPrefix) {
  suggestionIndex = -1;
  var option = 0;
  var nodes = rows.map(function (row) {
    if (row.kind === 'label') return el('li', { class: 'suggestion-group', text: row.text });
    if (row.kind === 'free') {
      var free = el('button', {
        type: 'button', role: 'option', id: idPrefix + option,
        'data-free': '1', 'aria-selected': 'false'
      }, el('span', { class: 'suggestion-name', text: 'Search for “' + query + '”' }));
      option += 1;
      return el('li', null, free);
    }
    var hit = row.hit;
    var index = option;
    option += 1;
    var meta = hit.type === 'route'
      ? [hit.grade, hit.elevation ? hit.elevation + ' m' : '', hit.subrange || hit.peakName].filter(Boolean).join(' · ')
      : [hit.elevation ? hit.elevation + ' m' : '', hit.subrange || ''].filter(Boolean).join(' · ');
    var button = el('button', {
      type: 'button',
      role: 'option',
      id: idPrefix + index,
      'data-suggest': String(index),
      'aria-selected': 'false'
    },
      el('span', { class: 'suggestion-top' },
        markedName(hit.name, query),
        el('span', { class: 'badge', text: Partners.kindLabel(hit.type === 'trek' ? 'hike' : hit.type === 'peak' ? 'peak' : hit.type) })
      ),
      meta ? el('span', { class: 'suggestion-meta', text: meta }) : null
    );
    return el('li', { class: row.nested ? 'suggestion-nested' : '' }, button);
  });
  var choices = nodes.filter(function (node) { return node.querySelector && node.querySelector('[role="option"]'); });
  if (choices.length) {
    suggestionIndex = 0;
    choices[0].querySelector('[role="option"]').setAttribute('aria-selected', 'true');
  }
  input.setAttribute('aria-expanded', choices.length ? 'true' : 'false');
  list.replaceChildren.apply(list, nodes);
  return choices.length;
}

var partnerSuggestRows = [];

function renderSuggestions() {
  var input = document.getElementById('objective-query');
  var list = document.getElementById('objective-suggestions');
  if (!input || !list) return;
  var query = input.value.trim();
  if (query.length < 2) {
    partnerSuggestRows = [];
    suggestionIndex = -1;
    input.setAttribute('aria-expanded', 'false');
    list.replaceChildren();
    return;
  }
  if (window.SummitRanges && SummitRanges.searchAsync) {
    SummitRanges.searchAsync(query, function (rangeHits) {
      if (input.value.trim() !== query) return;
      var rows = suggestHits(query, rangeHits);
      if (query) rows.push({ kind: 'free' });
      partnerSuggestRows = rows;
      renderSuggestList(list, input, rows, query, 'objective-option-');
    });
    return;
  }
  var rows = suggestHits(query, []);
  if (query) rows.push({ kind: 'free' });
  partnerSuggestRows = rows;
  renderSuggestList(list, input, rows, query, 'objective-option-');
}

function openSuggestion(hit, freeText) {
  var list = document.getElementById('objective-suggestions');
  if (list) list.replaceChildren();
  var input = document.getElementById('objective-query');
  if (input) input.setAttribute('aria-expanded', 'false');
  var objective = hit ? objectiveFromHit(hit) : { id: '', name: freeText, kind: 'peak' };
  if (objective && objective.name) showObjective(objective);
}

function yourLevelText() {
  var saved = Store.getLevel();
  var level = Col.estimateLevel(doneItems(), collectionData ? collectionData.peaks : [], saved);
  var bits = [];
  if (level.grade) bits.push(level.grade);
  if (level.elevation != null) bits.push(level.elevation + ' m');
  if (level.glacier === true) bits.push('glacier');
  return bits.length ? 'From your log: ' + bits.join(' · ') : '';
}

function yourInitials() {
  var name = (currentUser || '').trim();
  if (!name) return 'You';
  var parts = name.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

function sharedLogLine(log) {
  return log.name + ' · ' + Partners.kindLabel(log.kind) + (log.detail ? ' · ' + log.detail : '');
}

function yourSharedLogs(membership) {
  return (membership.attachedIds || []).map(function (id) {
    var item = null;
    doneItems().forEach(function (entry) { if (entry.id === id) item = entry; });
    if (!item) return null;
    return { name: item.name, kind: item.kind, detail: itemSummary(item) };
  }).filter(Boolean);
}

function personCard(person) {
  var shared = person.logs && person.logs.length
    ? person.logs.map(function (log) { return log.name; }).join(', ')
    : '';
  var button = el('button', { class: 'queue-person', type: 'button', 'data-person': person.id },
    avatarNode(person.initials, person.id),
    el('span', { class: 'queue-copy' },
      el('span', { class: 'suggestion-top' },
        el('span', { class: 'suggestion-name', text: person.name }),
        el('span', {
          class: person.demo ? 'badge demo-badge' : (person.account ? 'badge account-badge' : 'badge device-badge'),
          text: person.demo ? 'Demo' : (person.account ? 'Signed in' : 'Only on this device')
        })
      ),
      person.level ? el('span', { class: 'queue-level', text: person.level }) : null,
      person.dates ? el('span', { class: 'queue-dates', text: person.dates }) : null,
      person.note ? el('span', { class: 'queue-note', text: person.note }) : null,
      el('span', { class: 'queue-shared', text: shared ? 'Shared logs: ' + shared : 'No logs shared' })
    )
  );
  return button;
}

function personRow(person, onCard) {
  var card = personCard(person);
  if (onCard) card.addEventListener('click', function (event) {
    if (event.target && event.target.closest && event.target.closest('.partner-actions')) return;
    onCard();
  });
  var extra = window.SummitChat && SummitChat.actionsForPerson ? SummitChat.actionsForPerson(person) : null;
  var addPartner = window.SummitConnections && person.userId ? SummitConnections.buttonFor(person.userId, person.name) : null;
  if (!extra && !addPartner) return card;
  return el('div', { class: 'queue-row' }, card, extra, addPartner);
}

function accountHint() {
  return el('p', {
    class: 'account-hint',
    text: 'Sign in to be visible to others. Joining a queue for real requires an account. Your place is saved on this device for now.'
  });
}

function renderJoinPanel(membership) {
  var panel = document.getElementById('join-panel');
  if (membership && !joinFormOpen) {
    panel.replaceChildren(
      el('div', { class: 'join-actions' },
        el('button', { class: 'secondary', type: 'button', id: 'edit-queue', text: 'Edit your place' }),
        el('button', { class: 'danger', type: 'button', id: 'leave-queue', text: 'Leave the queue' })
      ),
      accountHint()
    );
    return;
  }
  if (!joinFormOpen) {
    panel.replaceChildren(
      el('button', { class: 'primary btn-block', type: 'button', id: 'join-queue', text: 'Post a partner request' }),
      accountHint()
    );
    return;
  }
  var selected = {};
  (membership && membership.attachedIds || []).forEach(function (id) { selected[id] = true; });
  var choices = doneItems().length
    ? doneItems().slice().reverse().map(function (item) {
      var input = el('input', { type: 'checkbox', value: item.id });
      input.checked = !!selected[item.id];
      return el('label', { class: 'check-row' }, input, el('span', { text: item.name + ' · ' + kindLabel(item.kind) }));
    })
    : [el('p', { class: 'muted', text: 'No log entries to attach. Nothing is shared until you tick one.' })];
  var dates = el('input', {
    type: 'text',
    id: 'join-dates',
    maxlength: '120',
    placeholder: 'Preferred dates or period (optional)',
    'aria-label': 'Preferred dates or period'
  });
  dates.value = membership ? membership.dates : '';
  var note = el('textarea', {
    id: 'join-note',
    rows: '2',
    maxlength: '400',
    placeholder: 'Short note (optional)',
    'aria-label': 'Short note'
  });
  note.value = membership ? membership.note : '';
  panel.replaceChildren(
    el('h3', { text: membership ? 'Edit your place' : 'Post a partner request' }),
    dates,
    note,
    el('div', { id: 'join-logs' },
      el('p', { class: 'muted', text: 'Choose logs to share. None are included until you tick them.' }),
      choices
    ),
    el('div', { class: 'join-actions' },
      el('button', { class: 'primary', type: 'button', id: 'join-save', text: membership ? 'Save' : 'Post a partner request' }),
      el('button', { class: 'secondary', type: 'button', id: 'join-cancel', text: 'Cancel' })
    ),
    accountHint()
  );
}

function queuePeopleFor(objective) {
  if (!objective) return [];
  var people = [];
  var membership = Partners.membershipFor(objective, memberships);
  if (membership) {
    people.push({
      id: 'you',
      demo: false,
      name: currentUser || 'You',
      initials: yourInitials(),
      level: yourLevelText(),
      dates: membership.dates,
      note: membership.note,
      logs: yourSharedLogs(membership)
    });
  }
  Partners.demoQueue(objective).forEach(function (person) { people.push(person); });
  if (objective.peakName && Partners.fold(objective.peakName) !== Partners.fold(objective.name)) {
    Partners.demoQueue({ name: objective.peakName }).forEach(function (person) { people.push(person); });
  }
  memberships.forEach(function (item) {
    if (!Partners.matchesObjective(item, objective)) return;
    if (people.some(function (person) { return person.id === 'you'; })) return;
    people.unshift({
      id: 'you',
      demo: false,
      name: currentUser || 'You',
      initials: yourInitials(),
      level: yourLevelText(),
      dates: item.dates,
      note: item.note,
      logs: yourSharedLogs(item)
    });
  });
  if (window.SummitChat && SummitChat.peopleFor) {
    SummitChat.peopleFor(objective).forEach(function (person) { people.push(person); });
  }
  return people;
}

function renderObjective() {
  if (!activeObjective) return;
  var head = document.getElementById('objective-head');
  head.replaceChildren(
    el('h2', { text: activeObjective.name }),
    el('p', { class: 'objective-meta' },
      el('span', { class: 'badge', text: Partners.kindLabel(activeObjective.kind) }),
      el('span', { text: Partners.detailLine(activeObjective) }),
      activeObjective.range ? el('span', { text: activeObjective.range }) : null
    )
  );
  var people = queuePeopleFor(activeObjective);
  var membership = Partners.membershipFor(activeObjective, memberships);
  var list = document.getElementById('queue-list');
  if (!people.length) {
    list.replaceChildren(el('p', { class: 'muted', text: 'No one is in this queue yet.' }));
  } else {
    list.replaceChildren.apply(list, people.map(function (person) { return personRow(person); }));
  }
  renderJoinPanel(membership);
  if (window.SummitChat && SummitChat.prefetchQueue) {
    SummitChat.prefetchQueue(activeObjective, function () {
      if (joinFormOpen) return;
      if (document.getElementById('objective-page').classList.contains('hidden')) return;
      renderObjective();
    });
  }
}

function showPerson(person) {
  if (!person) return;
  activePerson = person;
  document.getElementById('objective-page').classList.add('hidden');
  document.getElementById('partner-profile').classList.remove('hidden');
  var panel = document.getElementById('messages-panel');
  if (panel) panel.classList.add('hidden');
  var logsBox = person.logs && person.logs.length
    ? person.logs.map(function (log) {
      return el('div', { class: 'card shared-log' },
        el('h3', { text: log.name }),
        el('p', { class: 'entry-meta', text: Partners.kindLabel(log.kind) + (log.detail ? ' · ' + log.detail : '') })
      );
    })
    : [el('p', { class: 'muted', text: person.demo ? 'No logs shared.' : 'You have not attached any logs.' })];
  fill(document.getElementById('partner-profile-body'), [
    el('div', { class: 'profile-head' },
      avatarNode(person.initials, person.id),
      el('div', null,
        el('h2', { text: person.name }),
        el('span', {
          class: person.demo ? 'badge demo-badge' : (person.account ? 'badge account-badge' : 'badge device-badge'),
          text: person.demo ? 'Demo' : (person.account ? 'Signed in' : 'Only on this device')
        })
      )
    ),
    el('p', {
      class: 'muted',
      text: person.account
        ? 'Signed-in climber. A chat opens only after they accept a partner request. Private notes are not shown.'
        : (person.demo
          ? 'Sample profile. Not a real person. Only the logs chosen for this objective are shown.'
          : 'This place is on your device. Other people cannot see it until you have an account.')
    }),
    person.level ? el('p', { text: person.level }) : null,
    person.dates ? el('p', { class: 'queue-dates', text: person.dates }) : null,
    person.note ? el('p', { class: 'queue-note', text: person.note }) : null,
    el('h3', { text: person.demo ? 'Logs they chose to share' : 'Logs you chose to share' }),
    el('div', { class: 'shared-logs' }, logsBox),
    window.SummitChat && SummitChat.actionsForPerson ? SummitChat.actionsForPerson(person) : null,
    person.userId && window.SummitConnections ? SummitConnections.buttonFor(person.userId, person.name) : null,
    person.account && window.SummitProfile ? (function () {
      var view = el('button', { class: 'secondary', type: 'button', text: 'View profile' });
      view.addEventListener('click', function () {
        selectTab('profile');
        SummitProfile.openOther(person);
      });
      return view;
    })() : null,
    person.demo || person.account ? null : accountHint()
  ]);
  var mainEl = document.querySelector('#app main');
  if (mainEl) mainEl.scrollTop = 0;
}

function personFromQueue(id) {
  if (window.SummitChat && SummitChat.personById) {
    var remote = SummitChat.personById(id);
    if (remote) return remote;
  }
  if (id === 'you') {
    var membership = Partners.membershipFor(activeObjective, memberships);
    if (!membership) return null;
    return {
      id: 'you',
      demo: false,
      name: currentUser || 'You',
      initials: yourInitials(),
      level: yourLevelText(),
      dates: membership.dates,
      note: membership.note,
      logs: yourSharedLogs(membership)
    };
  }
  var found = null;
  Partners.demoQueue(activeObjective).forEach(function (person) {
    if (person.id === id) found = person;
  });
  return found;
}

function checkedLogIds() {
  return Array.prototype.map.call(
    document.querySelectorAll('#join-logs input:checked'),
    function (input) { return input.value; }
  );
}

function saveQueuePlace() {
  if (!activeObjective) return;
  memberships = Store.saveMemberships(Partners.upsertMembership(memberships, {
    objectiveId: activeObjective.id,
    peakId: activeObjective.peakId || '',
    objectiveName: activeObjective.name,
    dates: document.getElementById('join-dates').value,
    note: document.getElementById('join-note').value,
    attachedIds: checkedLogIds()
  }, { now: new Date().toISOString(), mint: Lgc.mintId }));
  joinFormOpen = false;
  renderObjective();
  if (window.SummitAccount && SummitAccount.configured() && SummitAccount.user() && activeObjective) {
    var joinedPlan = null;
    plannedItems().forEach(function (entry) {
      if (Partners.fold(entry.name) === Partners.fold(activeObjective.name)) joinedPlan = entry;
    });
    if (joinedPlan && (joinedPlan.visibility !== 'community' || joinedPlan.lookingForPartner !== true)) {
      var published = patchItem(joinedPlan.id, { visibility: 'community', lookingForPartner: true });
      if (published) joinedPlan = published;
    }
    SummitAccount.publishMembership(activeObjective, Partners.membershipFor(activeObjective, memberships), joinedPlan);
  }
  var mainEl = document.querySelector('#app main');
  if (mainEl) mainEl.scrollTop = 0;
}

function startPartnerFrom(id) {
  var item = plannedItems().find(function (entry) { return entry.id === id; });
  if (!item) return;
  rebuildObjectives();
  var objective = Partners.resolveObjective(objectiveCatalog, item);
  if (!objective) return;
  activePlanId = id;
  selectTab('partners');
  partnerReturn = 'plan';
  showObjective(objective);
}

var climbSuggestRows = [];
var climbPick = null;

function renderClimbSuggestions() {
  var input = document.getElementById('climb-query');
  var list = document.getElementById('climb-matches');
  if (!input || !list) return;
  var query = input.value.trim();
  if (climbPick && Partners.fold(climbPick.name) !== Partners.fold(query)) climbPick = null;
  if (query.length < 2) {
    climbSuggestRows = [];
    input.setAttribute('aria-expanded', 'false');
    list.replaceChildren();
    return;
  }
  if (window.SummitRanges && SummitRanges.searchAsync) {
    SummitRanges.searchAsync(query, function (rangeHits) {
      if (input.value.trim() !== query) return;
      var rows = suggestHits(query, rangeHits);
      if (query) rows.push({ kind: 'free' });
      climbSuggestRows = rows;
      renderSuggestList(list, input, rows, query, 'climb-option-');
    });
    return;
  }
  var rows = suggestHits(query, []);
  if (query) rows.push({ kind: 'free' });
  climbSuggestRows = rows;
  renderSuggestList(list, input, rows, query, 'climb-option-');
}

function applyClimbPick(hit, freeText) {
  var input = document.getElementById('climb-query');
  var list = document.getElementById('climb-matches');
  var objective = hit ? objectiveFromHit(hit) : { id: '', name: freeText, kind: 'peak' };
  climbPick = objective && objective.name ? objective : null;
  if (input && climbPick) input.value = climbPick.name;
  if (list) list.replaceChildren();
  if (input) input.setAttribute('aria-expanded', 'false');
}

function bindClimbRequest() {
  var query = document.getElementById('climb-query');
  var matches = document.getElementById('climb-matches');
  var send = document.getElementById('climb-send');
  if (!query || !matches || !send) return;
  query.setAttribute('role', 'combobox');
  query.setAttribute('aria-autocomplete', 'list');
  query.setAttribute('aria-controls', 'climb-matches');
  query.addEventListener('focus', function () {
    if (window.SummitRanges && SummitRanges.warm) SummitRanges.warm();
  });
  var climbSuggestTimer = 0;
  query.addEventListener('input', function () {
    clearTimeout(climbSuggestTimer);
    climbSuggestTimer = setTimeout(renderClimbSuggestions, 40);
  });
  query.addEventListener('keydown', function (event) {
    var picked = moveSuggest(query, 'climb-matches', event);
    if (picked === undefined || event.key !== 'Enter') return;
    if (!picked || picked.getAttribute('data-free') === '1') applyClimbPick(null, query.value.trim());
    else applyClimbPick(suggestHitAt(picked, climbSuggestRows), query.value.trim());
  });
  matches.addEventListener('mousedown', function (event) { event.preventDefault(); });
  matches.addEventListener('click', function (event) {
    var button = event.target.closest ? event.target.closest('[role="option"]') : null;
    if (!button) return;
    if (button.getAttribute('data-free') === '1') applyClimbPick(null, query.value.trim());
    else applyClimbPick(suggestHitAt(button, climbSuggestRows), query.value.trim());
  });
  send.addEventListener('click', function () {
    var name = query.value.trim();
    var status = document.getElementById('climb-status');
    if (!name) {
      if (status) status.textContent = 'Choose a peak, route, or trek.';
      return;
    }
    if (!window.SummitChat || !SummitChat.sendClimb) return;
    var picked = climbPick && Partners.fold(climbPick.name) === Partners.fold(name) ? climbPick : null;
    var match = picked;
    if (!match) {
      objectiveCatalog.forEach(function (row) {
        if (row && Partners.fold(row.name) === Partners.fold(name)) match = row;
      });
    }
    var planned = null;
    plannedItems().forEach(function (item) {
      if (Partners.fold(item.name) === Partners.fold(name)) planned = item;
    });
    var route = match && match.kind === 'route' ? match.name : ((planned && planned.routeName) || '');
    var elevation = match && typeof match.elevation === 'number' ? match.elevation : (planned ? planned.elevation : null);
    var photo = '';
    if (collectionData && collectionData.peaks) {
      collectionData.peaks.forEach(function (peak) {
        if (!Col || Col.normName(peak.name) !== Col.normName(name)) return;
        if (!route && peak.normalRoute) route = peak.normalRoute;
        if (elevation == null && typeof peak.elevation === 'number') elevation = peak.elevation;
        photo = safePhotoUrl(photoRecord(peak) && photoRecord(peak).thumb);
      });
    }
    SummitChat.sendClimb(null, {
      name: name,
      dates: (document.getElementById('climb-dates').value || '').trim(),
      note: (document.getElementById('climb-note').value || '').trim(),
      kind: (match && match.kind) || (planned && planned.kind) || 'peak',
      route: route,
      elevation: elevation,
      photo: photo,
      objectiveId: match && match.id || '',
      peakId: match && (match.peakId || (match.kind === 'peak' ? match.id : '')) || ''
    });
  });
}

bindClimbRequest();

function moveSuggest(input, listId, event) {
  var options = document.querySelectorAll('#' + listId + ' [role="option"]');
  if (event.key === 'ArrowDown' && options.length) {
    event.preventDefault();
    suggestionIndex = Math.min(options.length - 1, suggestionIndex + 1);
  } else if (event.key === 'ArrowUp' && options.length) {
    event.preventDefault();
    suggestionIndex = Math.max(0, suggestionIndex - 1);
  } else if (event.key === 'Enter') {
    event.preventDefault();
    return options[suggestionIndex] || options[0] || null;
  } else if (event.key === 'Escape') {
    var list = document.getElementById(listId);
    if (list) list.replaceChildren();
    input.setAttribute('aria-expanded', 'false');
    suggestionIndex = -1;
    return null;
  } else return undefined;
  Array.prototype.forEach.call(options, function (option, index) {
    option.setAttribute('aria-selected', index === suggestionIndex ? 'true' : 'false');
  });
  if (options[suggestionIndex]) input.setAttribute('aria-activedescendant', options[suggestionIndex].id);
  return undefined;
}

function suggestHitAt(button, rows) {
  if (!button || button.getAttribute('data-free') === '1') return null;
  var index = Number(button.getAttribute('data-suggest'));
  var seen = -1;
  var hit = null;
  (rows || []).forEach(function (item) {
    if (!item || item.kind === 'label') return;
    seen += 1;
    if (seen === index) hit = item.hit || null;
  });
  return hit;
}

function pickSuggest(button, rows, freeText) {
  if (!button || button.getAttribute('data-free') === '1') {
    if (freeText) openSuggestion(null, freeText);
    return;
  }
  var hit = suggestHitAt(button, rows);
  if (hit) openSuggestion(hit, freeText);
}

document.getElementById('objective-query').addEventListener('focus', function () {
  if (window.SummitRanges && SummitRanges.warm) SummitRanges.warm();
});

var partnerSuggestTimer = 0;
document.getElementById('objective-query').addEventListener('input', function () {
  suggestionIndex = -1;
  clearTimeout(partnerSuggestTimer);
  partnerSuggestTimer = setTimeout(renderSuggestions, 40);
});

document.getElementById('objective-query').addEventListener('keydown', function (event) {
  var picked = moveSuggest(event.target, 'objective-suggestions', event);
  if (picked === undefined) return;
  if (event.key === 'Enter') pickSuggest(picked, partnerSuggestRows, event.target.value.trim());
});

document.getElementById('objective-suggestions').addEventListener('mousedown', function (event) {
  event.preventDefault();
});

document.getElementById('objective-suggestions').addEventListener('click', function (event) {
  var button = event.target.closest ? event.target.closest('[role="option"]') : null;
  if (!button) return;
  pickSuggest(button, partnerSuggestRows, document.getElementById('objective-query').value.trim());
});

document.getElementById('objective-back').addEventListener('click', function () {
  if (partnerReturn === 'plan' && activePlanId) {
    var id = activePlanId;
    selectTab('plan');
    showPlanDetail(id);
    return;
  }
  showPartnerSearch();
});

document.getElementById('partner-home-back').addEventListener('click', function () {
  if (activePlanId) showPlanDetail(activePlanId);
  else showPlanHome();
});

document.getElementById('partner-profile-back').addEventListener('click', function () {
  if (activeObjective) showObjective(activeObjective);
  else showPartnerSearch();
});

document.getElementById('queue-list').addEventListener('click', function (event) {
  var button = event.target.closest ? event.target.closest('[data-person]') : null;
  if (!button) return;
  showPerson(personFromQueue(button.getAttribute('data-person')));
});

document.getElementById('join-panel').addEventListener('click', function (event) {
  var button = event.target.closest ? event.target.closest('button') : null;
  if (!button || !event.currentTarget.contains(button)) return;
  var id = button.id;
  if (id === 'join-queue' || id === 'edit-queue') {
    joinFormOpen = true;
    renderObjective();
  } else if (id === 'join-cancel') {
    joinFormOpen = false;
    renderObjective();
  } else if (id === 'join-save') {
    saveQueuePlace();
  } else if (id === 'leave-queue') {
    memberships = Store.saveMemberships(Partners.removeMembership(memberships, activeObjective));
    joinFormOpen = false;
    renderObjective();
  }
});

// ---- Export / Import ----
document.getElementById('export-btn').addEventListener('click', function () {
  var data = {
    schema: 4,
    items: items,
    logs: doneItems(),
    backlog: plannedItems(),
    partnerPosts: partnerPosts,
    queues: memberships,
    exported: new Date().toISOString()
  };
  var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  var link = document.createElement('a');
  var url = URL.createObjectURL(blob);
  link.href = url;
  link.download = 'summitlog-export.json';
  link.click();
  setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
});

document.getElementById('famous-list').addEventListener('click', function (event) {
  var button = event.target.closest ? event.target.closest('button[data-famous]') : null;
  if (!button) return;
  var place = famousByName(button.getAttribute('data-famous'));
  if (place) addCatalogItem(place);
});

document.getElementById('osm-layer').addEventListener('change', updateMapMarkers);
document.getElementById('load-peaks-btn').addEventListener('click', loadPeaksInView);

bindMapHandle();
bindSheetDismiss();
bindExploreSheet();
document.getElementById('map-focus-chip').addEventListener('click', function () { clearMapFocus(); });
document.getElementById('map-focus-here').addEventListener('click', function () { focusHere(); });
document.getElementById('map-locate').addEventListener('click', function () {
  if (map) map.locate({ setView: true, maxZoom: 12 });
});
var layersBtn = document.getElementById('map-layers-btn');
if (layersBtn) layersBtn.addEventListener('click', function () {
  if (document.documentElement.classList.contains('map-show-layers')) showMapSheet('');
  else showMapSheet('layers');
});
document.getElementById('collections-close').addEventListener('click', requestCloseSheet);
document.getElementById('layers-close').addEventListener('click', requestCloseSheet);
window.addEventListener('popstate', function (event) {
  if (mapHistoryLock) {
    mapHistoryLock = false;
    return;
  }
  var state = event.state || {};
  if (exploreHist.peak && !state.explorePeak) {
    closeExplorePeak(true);
    return;
  }
  if (exploreHist.collection && !state.exploreCollection) {
    clearCollection(true);
    return;
  }
  if (sheetHistoryPushed && !state.summitlogSheet) {
    sheetHistoryPushed = false;
    showMapSheet('', true);
    return;
  }
  if (mapExpanded && !state.summitlogMap) collapseMap(true);
});
document.addEventListener('keydown', function (event) {
  if (event.key !== 'Escape') return;
  if (sheetMode === 'peak') {
    closeExplorePeak(false);
    return;
  }
  if (activeCollectionId) {
    clearCollection(false);
    return;
  }
  if (mapSheetOpen()) {
    requestCloseSheet();
    return;
  }
  if (mapExpanded) collapseMap(false);
});

function collectionPeakByName(item) {
  if (!collectionData || !item) return null;
  var want = Col.normName(item.name);
  var found = null;
  collectionData.peaks.forEach(function (peak) {
    if (Col.normName(peak.name) === want) found = peak;
  });
  return found;
}

function loadCollections() {
  if (collectionData) {
    renderCollections();
    renderExploreSheet();
    return;
  }
  Promise.all([
    fetch('data/collections/uiaa-alps-4000.json').then(function (response) {
      if (!response.ok) throw new Error('collections');
      return response.json();
    }),
    fetch('data/collections/sourced-lists.json').then(function (response) {
      if (!response.ok) throw new Error('sourced');
      return response.json();
    })
  ]).then(function (docs) {
    collectionData = docs[0].collections && docs[0].collections[0];
    sourcedLists = (docs[1].collections || []).slice();
    renderCollections();
    renderExploreSheet();
    updateMapMarkers();
    rebuildObjectives();
    refreshActiveObjective();
    renderMine();
  }).catch(function () {
    var box = document.getElementById('collections');
    if (box) box.textContent = 'The peak list could not be loaded.';
  });
}

function formatProgress(peaks) {
  var count = Col.progress(peaks, doneItems());
  return count.done + '/' + count.total;
}

function renderCollections() {
  var box = document.getElementById('collections');
  if (!box || !collectionData) return;
  var total = Col.progress(collectionData.peaks, doneItems());
  var groups = Col.groupCollection(collectionData);
  var details = el('details', { class: 'collection-block', open: 'open' },
    el('summary', null,
      el('span', { text: collectionData.region + ' · ' + collectionData.name }),
      el('span', { class: 'progress-count', text: total.done + '/' + total.total })
    )
  );
  groups.forEach(function (group) {
    var country = el('details', { class: 'subrange-block' },
      el('summary', null,
        el('span', { text: group.name }),
        el('span', { class: 'progress-count', text: formatProgress(group.peaks) })
      )
    );
    group.subranges.forEach(function (sub) {
      var block = el('details', { class: 'subrange-block' },
        el('summary', null,
          el('span', { text: sub.name }),
          el('span', { class: 'progress-count', text: formatProgress(sub.peaks) })
        )
      );
      sub.peaks.forEach(function (peak) {
        var input = el('input', { type: 'checkbox', 'aria-label': 'Mark ' + peak.name + ' summited' });
        input.checked = Col.isSummited(peak, doneItems());
        input.addEventListener('change', function () {
          if (input.checked) markSummited(peak);
          else clearSummited(peak);
        });
        var button = el('button', { class: 'linkish', type: 'button', text: peak.name });
        button.addEventListener('click', function () { showPeakDetail(peak); });
        block.appendChild(el('div', { class: 'peak-row' },
          input,
          el('div', null,
            button,
            el('p', { class: 'entry-meta', text: peakLine(peak) })
          )
        ));
      });
      country.appendChild(block);
    });
    details.appendChild(country);
  });
  box.replaceChildren(details);
}

function peakLine(peak) {
  return peak.elevation + ' m · ' + Col.countryLabel(peak) + ' · ' + peak.subrange +
    ' · grade ' + (peak.grade || 'unknown');
}

function applyKnownRoute(planId, peak) {
  if (!peak || !peak.normalRoute || !planId) return;
  var updated = patchItem(planId, {
    routeName: peak.normalRoute,
    routeGrade: peak.grade || '',
    routeSource: peak.sourceUrl || '',
    stageManual: false
  });
  if (!updated) return;
  selectTab('plan');
  showPlanDetail(updated.id);
}

function useRouteButton(peak) {
  var button = el('button', { class: 'secondary', type: 'button', text: 'Use this route' });
  button.addEventListener('click', function () {
    var existing = null;
    plannedItems().forEach(function (item) {
      if (item.name.toLowerCase() === peak.name.toLowerCase()) existing = item;
    });
    if (!existing) {
      addCatalogItem({
        name: peak.name,
        kind: 'peak',
        lat: peak.lat,
        lng: peak.lng,
        elevation: peak.elevation,
        note: '',
        collectionId: collectionData ? collectionData.id : ''
      });
      plannedItems().forEach(function (item) {
        if (item.name.toLowerCase() === peak.name.toLowerCase()) existing = item;
      });
    }
    if (existing) applyKnownRoute(existing.id, peak);
  });
  return button;
}

function sharePeakButton(peak) {
  var button = el('button', { class: 'secondary', type: 'button', text: 'Share in chat' });
  button.addEventListener('click', function () {
    if (!window.SummitChat || !SummitChat.openShare) return;
    var photo = photoRecord(peak);
    SummitChat.openShare({
      share: 'peak',
      name: peak.name,
      elevation: peak.elevation,
      route: peak.normalRoute || '',
      grade: peak.grade || '',
      photo: safePhotoUrl(photo && photo.thumb)
    });
  });
  return button;
}

function shareRouteButton(peak) {
  var button = el('button', { class: 'secondary', type: 'button', text: 'Share this route' });
  button.addEventListener('click', function () {
    if (!window.SummitChat || !SummitChat.openShare || !peak.normalRoute) return;
    SummitChat.openShare({
      share: 'route',
      name: peak.normalRoute,
      route: peak.name,
      grade: peak.grade || '',
      elevation: peak.elevation
    });
  });
  return button;
}

function shareLogInChat(id) {
  var item = null;
  items.forEach(function (entry) { if (entry.id === id) item = entry; });
  if (!item || !window.SummitChat || !SummitChat.openShare) return;
  SummitChat.openShare({
    share: 'log',
    name: item.name,
    route: item.routeTaken || item.routeName || '',
    elevation: item.elevation,
    date: item.date || '',
    note: ''
  });
}

function c2cRoute(peak) {
  var doc = window.SummitC2C;
  if (!doc || !doc.peaks || !peak) return null;
  return doc.peaks[peak.id] || null;
}
function sourcedRoutes(peak) {
  var list = [];
  var seen = {};
  function add(route) {
    if (!route || !route.name || seen[route.name]) return;
    seen[route.name] = true;
    list.push(route);
  }
  (peak && peak.routes || []).forEach(add);
  var info = c2cRoute(peak);
  if (info && info.name) add(info);
  if (peak && peak.normalRoute) add({ name: peak.normalRoute, grade: peak.grade || '', url: peak.sourceUrl || '' });
  return list;
}
function routeTitle(peak) {
  var routes = sourcedRoutes(peak);
  if (!routes.length) return 'No sourced route';
  return routes[0].name + (routes.length > 1 ? ' · +' + (routes.length - 1) + ' more' : '');
}
function routeGrade(peak) {
  var routes = sourcedRoutes(peak);
  if (routes[0] && routes[0].grade) return routes[0].grade;
  return 'Grade unknown';
}
function routeGlacier(peak) {
  var info = c2cRoute(peak);
  if (!info || info.glacier == null) return '';
  return info.glacier ? 'Glacier' : 'No glacier';
}
function routeLink(peak) {
  var info = c2cRoute(peak);
  var href = info && info.url ? info.url : '';
  if (!href) return null;
  return el('a', { href: href, target: '_blank', rel: 'noopener noreferrer', text: 'Route info: Camptocamp' });
}
function routeBlock(peak) {
  var routes = sourcedRoutes(peak);
  var lines = routes.map(function (route) {
    var label = route.name + (route.grade ? ' · ' + route.grade : '');
    var link = route.url ? el('a', { href: route.url, target: '_blank', rel: 'noopener noreferrer', text: label }) : el('span', { text: label });
    return el('p', null, link);
  });
  var primary = routes[0];
  var view = primary ? Object.assign({}, peak, { normalRoute: primary.name, grade: primary.grade || peak.grade || '', sourceUrl: primary.url || peak.sourceUrl || '' }) : peak;
  return el('div', { class: 'reference-data' },
    el('p', { class: 'field-label', text: routes.length > 1 ? 'Routes' : 'Known route' }),
    lines.length ? el('div', { class: 'route-list' }, lines) : el('p', { text: 'No sourced route is stored for this summit.' }),
    el('p', { class: 'muted', text: 'Grades belong to the route they are written next to. Camptocamp text is CC BY-SA. Adding the mountain does not add the route.' }),
    routes.length ? null : routeLink(peak),
    primary ? useRouteButton(view) : null,
    primary ? shareRouteButton(view) : null
  );
}

function showPeakDetail(peak) {
  var box = document.getElementById('peak-detail');
  if (!box) return;
  document.documentElement.classList.remove('map-sheet-tall');
  var level = Col.estimateLevel(doneItems(), collectionData.peaks, Store.getLevel());
  var plan = Col.suggestBuildUp(peak, collectionData.peaks, level);
  var summited = el('button', { class: 'primary', type: 'button', text: Col.isSummited(peak, doneItems()) ? 'Summited' : 'Mark summited' });
  summited.addEventListener('click', function () {
    if (Col.isSummited(peak, doneItems())) clearSummited(peak);
    else markSummited(peak);
    showPeakDetail(peak);
  });
  var backlogBtn = el('button', { class: 'primary', type: 'button', text: alreadyPlanned(peak.name) ? 'In your plan' : 'Add to plan' });
  backlogBtn.addEventListener('click', function () {
    if (alreadyPlanned(peak.name)) {
      showToast(peak.name + ' is already in your plan', [{ label: 'View plan', run: function () { openPlanByName(peak.name); } }]);
      return;
    }
    confirmPlan(placeForPeak(peak));
  });
  var steps = plan.steps.map(function (step) {
    var button = el('button', { class: 'linkish', type: 'button', text: step.name });
    button.addEventListener('click', function () { showPeakDetail(step); });
    return el('div', { class: 'build-step' },
      button,
      el('p', { class: 'entry-meta', text: peakLine(step) })
    );
  });
  var progressHost = progressHostFor(peak);
  var progress = progressHost ? Col.progress(progressHost.peaks, doneItems()) : null;
  var grab = el('button', { class: 'sheet-grab', type: 'button', 'aria-label': 'Drag down to close' });
  var partnersBtn = el('button', { class: 'secondary', type: 'button', text: 'Find partners' });
  partnersBtn.addEventListener('click', function () {
    var existing = null;
    plannedItems().forEach(function (item) {
      if (item.name.toLowerCase() === peak.name.toLowerCase()) existing = item;
    });
    if (!existing) {
      confirmPlan(placeForPeak(peak));
      plannedItems().forEach(function (item) {
        if (item.name.toLowerCase() === peak.name.toLowerCase()) existing = item;
      });
    }
    if (existing) startPartnerFrom(existing.id);
  });
  var hero = summitHero(peak);
  hero.classList.add('sheet-open');
  hero.addEventListener('click', function (event) {
    if (event.target.closest && event.target.closest('a')) return;
    openPeakPage(peak, 'map');
  });
  var sheetTitle = el('button', { class: 'summit-name sheet-title', type: 'button', text: peak.name });
  sheetTitle.addEventListener('click', function () { openPeakPage(peak, 'map'); });
  var copy = [
    sheetTitle,
    el('p', { class: 'sheet-meta' },
      el('span', { text: peak.elevation + ' m' }),
      el('span', { text: peak.subrange || 'Alps' }),
      el('span', { text: Col.countryLabel(peak) })
    ),
    el('p', null,
      el('span', { text: routeTitle(peak) }),
      el('span', { class: 'grade-badge', text: routeGrade(peak) }),
      routeGlacier(peak) ? el('span', { text: routeGlacier(peak) }) : null
    ),
    progress ? el('p', { class: 'muted', text: progress.done + ' of ' + progress.total + ' · ' + progressHost.name }) : null,
    el('div', { class: 'log-actions' }, backlogBtn, partnersBtn, sharePeakButton(peak)),
    routeBlock(peak),
    el('div', { class: 'log-actions' }, summited),
    el('h3', { text: 'Build up to this peak' }),
    el('p', { text: plan.note })
  ];
  if (!plan.steps.length) copy.push(el('p', { class: 'muted', text: 'No lower summit in this list fits those fields.' }));
  box.replaceChildren(
    grab,
    sheetCloseButton(),
    hero,
    el.apply(null, ['div', { class: 'detail-copy' }].concat(copy).concat([steps]))
  );
  box.classList.remove('hidden');
  if (document.documentElement.classList.contains('explore-map')) openExplorePeak();
  else if (document.documentElement.classList.contains('map-expanded')) showMapSheet('peak');
  else box.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
  if (map) {
    map.setView([peak.lat, peak.lng], Math.max(map.getZoom(), 10), { animate: !prefersReducedMotion() });
  }
}

function saveBoulder(problem, status) {
  if (!problem || !problem.name) return;
  var key = 'boolder-' + problem.id;
  var existing = null;
  items.forEach(function (item) {
    if (item.collectionId === key) existing = item;
  });
  if (existing && status === 'planned' && existing.status === 'planned') {
    showToast(problem.name + ' is already in your plan');
    return;
  }
  var circuit = [problem.circuitColor, problem.circuitNumber].filter(Boolean).join(' ');
  var fields = {
    kind: 'route',
    name: problem.name,
    activity: 'bouldering',
    grade: problem.grade || '',
    crag: problem.area || '',
    lat: problem.lat,
    lng: problem.lng,
    notes: circuit ? 'Circuit ' + circuit : '',
    collectionId: key,
    status: status,
    date: status === 'done' ? Lgc.todayISO() : ''
  };
  if (existing) {
    items = items.map(function (item) {
      if (item.collectionId !== key) return item;
      return Lgc.updateLog(item, fields) || item;
    });
  } else {
    var entry = Lgc.createLog(fields);
    if (!entry) return;
    items.push(entry);
  }
  saveItems();
  renderMine();
  if (status === 'done') saveProblemLog(problem);
  showToast(status === 'done' ? 'Logged ' + problem.name : 'Added ' + problem.name);
  if (status === 'done') showClimbProblem(problem);
}

function saveProblemLog(problem) {
  var account = window.SummitAccount;
  if (!problem || !account || !account.user || !account.user() || !account.client) return;
  var id = String(problem.id || '');
  if (!/^[0-9]{1,12}$/.test(id)) return;
  account.client().from('problem_logs').upsert({
    user_id: account.user().id,
    problem_id: id,
    climbed_on: Lgc.todayISO()
  }, { onConflict: 'user_id,problem_id' }).then(function () {}, function () {});
}

var problemPhotoPreview = {};
var PROBLEM_COLORS = {
  yellow: '#d4a017', orange: '#e07a1f', blue: '#2f6fbf', red: '#d64545',
  black: '#241f1a', white: '#f7f4ef', green: '#2f8f57', purple: '#7a4ea3'
};

function problemSnapshot(problem) {
  var pad = 0.003;
  var bbox = [problem.lng - pad, problem.lat - pad, problem.lng + pad, problem.lat + pad].join(',');
  return 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/export?bbox=' +
    encodeURIComponent(bbox) + '&bboxSR=4326&size=800,420&format=jpg&f=image';
}

function problemHero(problem) {
  var frame = el('div', { class: 'problem-hero summit-hero' });
  var src = problemPhotoPreview[problem.id] || problem.photoUrl || problemSnapshot(problem);
  var img = el('img', { alt: '', src: src });
  img.addEventListener('error', function () {
    img.replaceWith(el('div', { class: 'summit-hero-fallback', role: 'img', 'aria-label': 'Map of this problem' }));
  });
  frame.appendChild(img);
  if (problem.circuitNumber) {
    var badge = el('span', { class: 'problem-badge', text: String(problem.circuitNumber) });
    badge.style.background = PROBLEM_COLORS[String(problem.circuitColor || '').toLowerCase()] || '#1f6b45';
    if (String(problem.circuitColor || '').toLowerCase() === 'white') badge.style.color = '#1c1915';
    frame.appendChild(badge);
  }
  return frame;
}

function problemInitials(name) {
  var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

function paintProblemPeople(problem, host) {
  var own = null;
  items.forEach(function (item) {
    if (item.collectionId === 'boolder-' + problem.id && item.status === 'done') own = item;
  });
  var row = el('div', { class: 'problem-people' });
  function finish(extra) {
    var nodes = [el('h3', { text: 'Climbed by' })];
    if (own) nodes.push(el('p', { class: 'muted', text: 'You climbed this' + (own.date ? ' · ' + own.date : '') }));
    if (extra && extra.length) nodes.push(row);
    else nodes.push(el('p', { class: 'muted', text: 'No one you know has logged this yet' }));
    host.replaceChildren.apply(host, nodes);
  }
  var account = window.SummitAccount;
  if (!account || !account.user || !account.user() || !account.client) {
    finish([]);
    return;
  }
  account.client().from('problem_logs').select('user_id, climbed_on').eq('problem_id', String(problem.id)).then(function (result) {
    if (result.error || !result.data) {
      finish([]);
      return;
    }
    var mine = account.user().id;
    var people = result.data.filter(function (entry) { return entry.user_id !== mine; });
    people.sort(function (a, b) {
      var ap = window.SummitConnections && SummitConnections.stateFor && SummitConnections.stateFor(a.user_id) === 'accepted' ? 0 : 1;
      var bp = window.SummitConnections && SummitConnections.stateFor && SummitConnections.stateFor(b.user_id) === 'accepted' ? 0 : 1;
      return ap - bp;
    });
    people.forEach(function (entry) {
      var face = el('button', { class: 'problem-face', type: 'button', 'aria-label': 'Profile' });
      face.textContent = '?';
      face.addEventListener('click', function () {
        if (window.SummitProfile && SummitProfile.openOther && window.selectTab) {
          selectTab('profile');
          SummitProfile.openOther({ userId: entry.user_id, name: 'Climber' });
        }
      });
      row.appendChild(face);
      account.client().from('profiles').select('display_name, first_name, last_name, avatar_path').eq('id', entry.user_id).maybeSingle().then(function (profile) {
        var data = profile.data || {};
        var name = (data.first_name && data.last_name) ? (data.first_name + ' ' + data.last_name) : (data.display_name || 'Climber');
        face.textContent = problemInitials(name);
        face.setAttribute('aria-label', name);
        if (!data.avatar_path) return;
        var pub = account.client().storage.from('avatars').getPublicUrl(data.avatar_path);
        var url = pub && pub.data && pub.data.publicUrl;
        if (!url) return;
        var img = el('img', { alt: '', src: url });
        img.addEventListener('error', function () { img.remove(); });
        face.textContent = '';
        face.appendChild(img);
      }).catch(function () {});
    });
    finish(people);
  }).catch(function () { finish([]); });
}

function problemPhotoNote(text) {
  var note = document.getElementById('problem-photo-status');
  if (note) note.textContent = text;
}

function attachProblemPhoto(problem, file) {
  if (!file) return;
  problemPhotoPreview[problem.id] = URL.createObjectURL(file);
  showClimbProblem(problem);
  var account = window.SummitAccount;
  if (!account || !account.user || !account.user() || !account.client) {
    problemPhotoNote('Sign in to keep this photo on your account.');
    return;
  }
  var user = account.user();
  var path = user.id + '/' + problem.id + '-' + Date.now() + '.jpg';
  account.client().storage.from('problem-photos').upload(path, file, { contentType: file.type || 'image/jpeg' }).then(function (upload) {
    if (upload.error) {
      problemPhotoNote('The photo is on this screen. Saving it needs the problem photo update.');
      return;
    }
    return account.client().from('problem_photos').insert({ user_id: user.id, problem_id: String(problem.id), path: path }).then(function (saved) {
      problemPhotoNote(saved.error ? 'The photo is on this screen. Saving it needs the problem photo update.' : 'Photo saved.');
    });
  }).catch(function () {
    problemPhotoNote('The photo is on this screen. Saving it needs the problem photo update.');
  });
}

function showClimbProblem(problem) {
  var box = document.getElementById('peak-detail');
  if (!box || !problem) return;
  var circuit = [problem.circuitColor, problem.circuitNumber].filter(Boolean).join(' ');
  var add = el('button', { class: 'primary', type: 'button', text: 'Add to plan' });
  var log = el('button', { class: 'secondary', type: 'button', text: 'Log it' });
  var partners = el('button', { class: 'secondary', type: 'button', text: 'Find partners' });
  var photoBtn = el('button', { class: 'secondary', type: 'button', text: 'Add a photo' });
  var photoInput = el('input', { type: 'file', id: 'problem-photo-input', accept: 'image/*', 'aria-label': 'Add a photo of this problem' });
  var photoStatus = el('p', { class: 'muted', id: 'problem-photo-status' });
  var people = el('div', { id: 'problem-people' });
  add.addEventListener('click', function () { saveBoulder(problem, 'planned'); });
  log.addEventListener('click', function () { saveBoulder(problem, 'done'); });
  partners.addEventListener('click', function () {
    saveBoulder(problem, 'planned');
    var item = null;
    plannedItems().forEach(function (entry) {
      if (entry.collectionId === 'boolder-' + problem.id) item = entry;
    });
    if (item) startPartnerFrom(item.id);
  });
  photoBtn.addEventListener('click', function () { photoInput.click(); });
  photoInput.addEventListener('change', function () {
    var file = photoInput.files && photoInput.files[0];
    attachProblemPhoto(problem, file);
  });
  var rows = [
    el('p', { class: 'field-label', text: 'Boolder' }),
    problem.grade ? el('p', { text: 'Font grade ' + problem.grade }) : null,
    problem.area ? el('p', { text: problem.area }) : null,
    circuit ? el('p', { text: 'Circuit ' + circuit }) : null,
    problem.steepness ? el('p', { text: problem.steepness }) : null
  ];
  var directions = el('a', {
    href: 'https://maps.google.com/maps?q=' + problem.lat + ',' + problem.lng,
    target: '_blank',
    rel: 'noopener noreferrer',
    text: 'Directions'
  });
  box.replaceChildren(
    el('button', { class: 'sheet-grab', type: 'button', 'aria-label': 'Drag down to close' }),
    sheetCloseButton(),
    problemHero(problem),
    el('div', { class: 'detail-copy' },
      el('h2', { class: 'summit-name', text: problem.name }),
      el('div', { class: 'problem-facts' }, rows),
      directions,
      el('div', { class: 'log-actions' }, add, log, partners),
      photoBtn,
      photoInput,
      photoStatus,
      people
    )
  );
  paintProblemPeople(problem, people);
  box.classList.remove('hidden');
  if (document.documentElement.classList.contains('explore-map')) openExplorePeak();
  else if (document.documentElement.classList.contains('map-expanded')) showMapSheet('peak');
}

function showTrekLine(trek) {
  if (!trek) return;
  var known = famousByName(trek.name);
  if (known) {
    showTrailSheet(known);
    return;
  }
  var box = document.getElementById('peak-detail');
  if (!box) return;
  var add = el('button', { class: 'primary', type: 'button', text: 'Add to plan' });
  add.addEventListener('click', function () {
    var entry = Lgc.createLog({
      kind: 'hike',
      name: trek.name,
      status: 'planned',
      notes: 'Famous trek'
    });
    if (!entry) return;
    items.push(entry);
    saveItems();
    renderMine();
    showToast('Added ' + trek.name);
  });
  box.replaceChildren(
    el('button', { class: 'sheet-grab', type: 'button', 'aria-label': 'Drag down to close' }),
    sheetCloseButton(),
    el('div', { class: 'detail-copy compact-card' },
      el('p', { class: 'field-label', text: 'Trek' }),
      el('h2', { class: 'summit-name', text: trek.name }),
      el('p', { class: 'muted', text: (trek.huts ? trek.huts.length : 0) ? 'Alpine huts are marked along the line.' : '' }),
      el('div', { class: 'log-actions' }, add)
    )
  );
  box.classList.remove('hidden');
  if (document.documentElement.classList.contains('explore-map')) openExplorePeak();
  else if (document.documentElement.classList.contains('map-expanded')) showMapSheet('peak');
}

function showAreaStop(area) {
  var box = document.getElementById('peak-detail');
  if (!box || !area) return;
  var add = el('button', { class: 'primary', type: 'button', text: 'Add to plan' });
  add.addEventListener('click', function () {
    var entry = Lgc.createLog({
      kind: 'route',
      name: area.name,
      lat: area.lat,
      lng: area.lng,
      status: 'planned',
      activity: 'bouldering',
      notes: area.graded ? '' : 'No grade data'
    });
    if (!entry) return;
    items.push(entry);
    saveItems();
    renderMine();
    showToast('Added ' + area.name);
  });
  box.replaceChildren(
    el('button', { class: 'sheet-grab', type: 'button', 'aria-label': 'Drag down to close' }),
    sheetCloseButton(),
    el('div', { class: 'detail-copy compact-card' },
      el('p', { class: 'field-label', text: 'Climbing area' }),
      el('h2', { class: 'summit-name', text: area.name }),
      el('p', { class: 'muted', text: area.graded ? '' : 'No grade data' }),
      el('div', { class: 'log-actions' }, add)
    )
  );
  box.classList.remove('hidden');
  if (document.documentElement.classList.contains('explore-map')) openExplorePeak();
  else if (document.documentElement.classList.contains('map-expanded')) showMapSheet('peak');
}

function showHutStop(hut, trek) {
  var box = document.getElementById('peak-detail');
  if (!box || !hut) return;
  var add = el('button', { class: 'primary', type: 'button', text: 'Add to plan' });
  add.addEventListener('click', function () {
    var entry = Lgc.createLog({
      kind: 'hike',
      name: hut.name,
      lat: hut.lat,
      lng: hut.lng,
      status: 'planned',
      notes: trek && trek.name ? 'Hut on ' + trek.name : 'Alpine hut'
    });
    if (!entry) return;
    items.push(entry);
    saveItems();
    renderMine();
    showToast('Added ' + hut.name);
  });
  box.replaceChildren(
    el('button', { class: 'sheet-grab', type: 'button', 'aria-label': 'Drag down to close' }),
    sheetCloseButton(),
    el('div', { class: 'detail-copy compact-card' },
      el('p', { class: 'field-label', text: 'Alpine hut' }),
      el('h2', { class: 'summit-name', text: hut.name }),
      trek && trek.name ? el('p', { text: trek.name }) : null,
      el('div', { class: 'log-actions' }, add)
    )
  );
  box.classList.remove('hidden');
  if (document.documentElement.classList.contains('explore-map')) openExplorePeak();
  else if (document.documentElement.classList.contains('map-expanded')) showMapSheet('peak');
}

function sheetCloseButton() {
  return el('button', { class: 'sheet-close', type: 'button', 'aria-label': 'Close', text: '×' });
}

function bindSheetDismiss() {
  var box = document.getElementById('peak-detail');
  if (!box || box.dataset.dismissBound) return;
  box.dataset.dismissBound = '1';
  var swipe = null;
  box.addEventListener('pointerdown', function (event) {
    var root = document.documentElement;
    if (!root.classList.contains('map-show-peak') && !root.classList.contains('explore-peak')) return;
    if (event.target.closest && event.target.closest('.sheet-close, a, input, textarea, select, button:not(.sheet-grab)')) return;
    var onGrab = event.target.closest && event.target.closest('.sheet-grab');
    if (!onGrab && box.scrollTop > 0) return;
    swipe = { id: event.pointerId, y: event.clientY, lastY: event.clientY, lastT: Date.now(), dy: 0, vy: 0, onGrab: !!onGrab };
    box.setPointerCapture(event.pointerId);
  });
  box.addEventListener('pointermove', function (event) {
    if (!swipe || event.pointerId !== swipe.id) return;
    var now = Date.now();
    swipe.vy = (event.clientY - swipe.lastY) / Math.max(1, now - swipe.lastT);
    swipe.lastY = event.clientY;
    swipe.lastT = now;
    swipe.dy = event.clientY - swipe.y;
    if (swipe.dy < 0) return;
    if (sheetMotionOff()) return;
    box.style.transition = 'none';
    box.style.transform = 'translateY(' + swipe.dy + 'px)';
  });
  function endSwipe(event) {
    if (!swipe || event.pointerId !== swipe.id) return;
    var drag = swipe;
    swipe = null;
    if (drag.dy > 88 || drag.vy > 0.55) {
      if (sheetMotionOff()) {
        requestCloseSheet();
        return;
      }
      box.style.transition = 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)';
      box.style.transform = 'translateY(120%)';
      var closed = false;
      function finish() {
        if (closed) return;
        closed = true;
        requestCloseSheet();
      }
      box.addEventListener('transitionend', function onEnd(ev) {
        if (ev.propertyName !== 'transform') return;
        box.removeEventListener('transitionend', onEnd);
        finish();
      });
      setTimeout(finish, 280);
      return;
    }
    if (drag.onGrab && Math.abs(drag.dy) < 10) {
      document.documentElement.classList.toggle('map-sheet-tall');
    } else if (drag.dy < -40) {
      document.documentElement.classList.add('map-sheet-tall');
    }
    if (!sheetMotionOff()) box.style.transition = 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)';
    box.style.transform = '';
  }
  box.addEventListener('pointerup', endSwipe);
  box.addEventListener('pointercancel', endSwipe);
  box.addEventListener('click', function (event) {
    var close = event.target.closest ? event.target.closest('.sheet-close') : null;
    if (!close || !box.contains(close)) return;
    requestCloseSheet();
  });
}

function summitHero(peak, compact) {
  var photo = photoRecord(peak);
  var frame = el('div', { class: 'summit-hero' });
  var src = safePhotoUrl(photo && photo.thumb);
  if (!src) {
    frame.appendChild(el('div', { class: 'summit-hero-fallback', role: 'img', 'aria-label': 'Illustrated placeholder' }));
    return frame;
  }
  var img = el('img', { alt: '', src: src });
  img.addEventListener('error', function () {
    img.replaceWith(el('div', { class: 'summit-hero-fallback', role: 'img', 'aria-label': 'Illustrated placeholder' }));
  });
  frame.appendChild(img);
  if (photo.page && !compact) {
    frame.appendChild(el('a', {
      class: 'photo-credit',
      href: photo.page,
      target: '_blank',
      rel: 'noopener noreferrer',
      title: photo.credit || photo.license || 'Photo',
      text: photo.license || 'Photo'
    }));
  }
  return frame;
}

function showTrailSheet(place) {
  var box = document.getElementById('peak-detail');
  if (!box || !place) return;
  document.documentElement.classList.remove('map-sheet-tall');
  var grab = el('button', { class: 'sheet-grab', type: 'button', 'aria-label': 'Drag down to close' });
  var add = el('button', { class: 'primary', type: 'button', text: alreadyPlanned(place.name) ? 'In your plan' : 'Add to plan' });
  add.addEventListener('click', function () {
    if (alreadyPlanned(place.name)) {
      showToast(place.name + ' is already in your plan', [{ label: 'View plan', run: function () { openPlanByName(place.name); } }]);
      return;
    }
    confirmPlan(place);
  });
  var photo = peakPhotos['place:' + place.name];
  var hero = el('div', { class: 'summit-hero' });
  var src = safePhotoUrl(photo && photo.thumb);
  if (src) {
    var img = el('img', { alt: '', src: src });
    img.addEventListener('error', function () {
      img.replaceWith(el('div', { class: 'summit-hero-fallback', role: 'img', 'aria-label': 'Illustrated placeholder' }));
    });
    hero.appendChild(img);
    if (photo.page) hero.appendChild(el('a', { class: 'photo-credit', href: photo.page, target: '_blank', rel: 'noopener noreferrer', text: photo.license || 'Photo' }));
  } else {
    hero.appendChild(el('div', { class: 'summit-hero-fallback', role: 'img', 'aria-label': 'Illustrated placeholder' }));
  }
  box.replaceChildren(
    grab,
    sheetCloseButton(),
    hero,
    el('div', { class: 'detail-copy' },
      el('h3', { class: 'summit-name', text: place.name }),
      el('p', { class: 'sheet-meta' },
        el('span', { text: place.area || 'Trail' }),
        el('span', { text: place.note || 'Stages vary' })
      ),
      el('div', { class: 'log-actions' }, add)
    )
  );
  box.classList.remove('hidden');
  if (document.documentElement.classList.contains('explore-map')) openExplorePeak();
  else if (document.documentElement.classList.contains('map-expanded')) showMapSheet('peak');
}

function collectionPopup(peak) {
  var details = el('button', { type: 'button', text: 'Details' });
  details.addEventListener('click', function () { showPeakDetail(peak); });
  var add = el('button', { type: 'button', text: 'Add to plan' });
  add.addEventListener('click', function () {
    addCatalogItem({
      name: peak.name,
      kind: 'peak',
      lat: peak.lat,
      lng: peak.lng,
      elevation: peak.elevation,
      note: '',
      collectionId: collectionData ? collectionData.id : ''
    });
  });
  var mark = el('button', { type: 'button', text: Col.isSummited(peak, doneItems()) ? 'Summited' : 'Mark summited' });
  mark.addEventListener('click', function () {
    if (Col.isSummited(peak, doneItems())) clearSummited(peak);
    else markSummited(peak);
  });
  return el('div', null,
    el('strong', { text: peak.name }),
    el('br'),
    document.createTextNode(peakLine(peak)),
    el('br'),
    details, document.createTextNode(' '), add, document.createTextNode(' '), mark
  );
}

function markSummited(peak) {
  var existing = Col.matchingLogPeaks(peak, doneItems())[0];
  if (existing) {
    if (existing.collectionId !== peak.id) {
      var updated = Lgc.updateLog(existing, { collectionId: peak.id, status: 'done' });
      var index = items.findIndex(function (item) { return item.id === existing.id; });
      if (index >= 0) items[index] = updated;
      saveItems();
    }
  } else {
    var planned = Col.matchingLogPeaks(peak, plannedItems())[0];
    if (planned) {
      items = Lgc.markDone(items, planned.id, { date: planned.date || Lgc.todayISO(), notes: planned.notes });
      var plannedIndex = items.findIndex(function (item) { return item.id === planned.id; });
      if (plannedIndex >= 0) items[plannedIndex] = Lgc.updateLog(items[plannedIndex], { collectionId: peak.id });
    } else {
      var created = Lgc.createLog({
        kind: 'peak',
        name: peak.name,
        elevation: peak.elevation,
        lat: peak.lat,
        lng: peak.lng,
        date: Lgc.todayISO(),
        collectionId: peak.id,
        status: 'done'
      });
      if (created) items.push(created);
    }
    saveItems();
  }
  renderMine();
}

function clearSummited(peak) {
  var matches = Col.matchingLogPeaks(peak, doneItems());
  if (!matches.length) return;
  if (!confirm('Remove ' + peak.name + ' from your done list?')) {
    renderCollections();
    return;
  }
  var ids = {};
  matches.forEach(function (item) { ids[item.id] = true; });
  items = items.filter(function (item) { return !ids[item.id]; });
  saveItems();
  renderMine();
  var box = document.getElementById('peak-detail');
  if (box && !box.classList.contains('hidden')) showPeakDetail(peak);
}

function fillLevelForm() {
  var grade = document.getElementById('level-grade');
  if (!grade) return;
  if (!grade.options.length) {
    var empty = document.createElement('option');
    empty.value = '';
    empty.textContent = 'Not set';
    grade.appendChild(empty);
    Col.GRADE_ORDER.forEach(function (value) {
      var option = document.createElement('option');
      option.value = value;
      option.textContent = value;
      grade.appendChild(option);
    });
  }
  var saved = Store.getLevel();
  var level = Col.estimateLevel(doneItems(), collectionData ? collectionData.peaks : [], saved);
  if (saved && saved.useManual) {
    grade.value = saved.grade || '';
    document.getElementById('level-elev').value = saved.elevation == null ? '' : String(saved.elevation);
    document.getElementById('level-glacier').value = saved.glacier === true ? 'yes' : saved.glacier === false ? 'no' : '';
  }
  document.getElementById('level-note').textContent = 'From your log: ' +
    (level.elevation != null ? level.elevation + ' m' : 'elevation unknown') + ', ' +
    (level.grade ? 'grade ' + level.grade : 'grade unknown') + ', ' +
    (level.glacier === true ? 'glacier experience noted' : 'glacier experience unknown') + '.';
}

document.getElementById('level-save').addEventListener('click', function () {
  var elevRaw = document.getElementById('level-elev').value.trim();
  var elevation = elevRaw === '' ? null : Number(elevRaw);
  if (elevRaw !== '' && !Number.isFinite(elevation)) {
    alert('Enter a summit elevation in metres, or leave it blank.');
    return;
  }
  var glacierValue = document.getElementById('level-glacier').value;
  Store.setLevel({
    useManual: true,
    grade: document.getElementById('level-grade').value || null,
    elevation: elevation,
    glacier: glacierValue === 'yes' ? true : glacierValue === 'no' ? false : null
  });
  fillLevelForm();
});

document.getElementById('level-auto').addEventListener('click', function () {
  Store.setLevel({ useManual: false });
  document.getElementById('level-grade').value = '';
  document.getElementById('level-elev').value = '';
  document.getElementById('level-glacier').value = '';
  fillLevelForm();
});

// ---- Install ----
window.addEventListener('beforeinstallprompt', function (event) {
  event.preventDefault();
  deferredInstall = event;
  var button = document.getElementById('install-btn');
  if (button) button.classList.remove('hidden');
});

document.getElementById('install-btn').addEventListener('click', function () {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  deferredInstall.userChoice.finally(function () {
    deferredInstall = null;
    document.getElementById('install-btn').classList.add('hidden');
  });
});

window.addEventListener('online', function () {
  updateOfflineBanner();
  redrawTiles();
});
window.addEventListener('offline', updateOfflineBanner);

function bookmarkIcon(filled) {
  var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  svg.setAttribute('aria-hidden', 'true');
  var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M6 3.5h12a1 1 0 0 1 1 1V21l-7-4.2L5 21V4.5a1 1 0 0 1 1-1z');
  path.setAttribute('fill', filled ? 'currentColor' : 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.8');
  path.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(path);
  return svg;
}

function downscaleFile(file) {
  return new Promise(function (resolve, reject) {
    if (!file || !/^image\//.test(file.type || '')) {
      reject(new Error('photo'));
      return;
    }
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      var max = 1400;
      var scale = Math.min(1, max / Math.max(img.width, img.height));
      var canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(function (blob) {
        if (blob) resolve(blob);
        else reject(new Error('photo'));
      }, 'image/jpeg', 0.82);
    };
    img.onerror = function () {
      URL.revokeObjectURL(url);
      reject(new Error('photo'));
    };
    img.src = url;
  });
}

function showPlanHome() {
  var home = document.getElementById('plan-home');
  if (!home) return;
  home.classList.remove('hidden');
  document.getElementById('plan-detail').classList.add('hidden');
  document.getElementById('partner-flow').classList.add('hidden');
  document.getElementById('done-prompt').classList.add('hidden');
  donePromptId = '';
}

function showPartnerFlow() {
  document.getElementById('plan-home').classList.add('hidden');
  document.getElementById('plan-detail').classList.add('hidden');
  document.getElementById('done-prompt').classList.add('hidden');
  document.getElementById('partner-flow').classList.remove('hidden');
}

function showLogbookHome() {
  var home = document.getElementById('logbook-home');
  if (!home) return;
  home.classList.remove('hidden');
  document.getElementById('logbook-detail').classList.add('hidden');
}

function patchItem(id, fields) {
  var index = items.findIndex(function (entry) { return entry.id === id; });
  if (index < 0) return null;
  var next = Lgc.updateLog(items[index], fields);
  if (!next) return null;
  items[index] = next;
  saveItems();
  renderMine();
  return next;
}

function openPlanByName(name) {
  var key = String(name || '').trim().toLowerCase();
  var item = null;
  plannedItems().forEach(function (entry) {
    if (entry.name.toLowerCase() === key) item = entry;
  });
  if (!item) return;
  selectTab('plan');
  showPlanDetail(item.id);
}

function checklistNode(item) {
  var list = el('ul', { class: 'check-list' });
  (item.checklist || []).forEach(function (step, index) {
    var input = el('input', { type: 'checkbox', 'aria-label': step.text });
    input.checked = step.done === true;
    input.addEventListener('change', function () {
      var next = (item.checklist || []).map(function (entry, i) {
        if (i !== index) return entry;
        return { id: entry.id, text: entry.text, done: input.checked };
      });
      var updated = patchItem(item.id, { checklist: next });
      if (updated) item.checklist = updated.checklist;
    });
    var remove = el('button', { class: 'secondary icon-btn', type: 'button', 'aria-label': 'Remove step', text: '×' });
    remove.addEventListener('click', function () {
      var next = (item.checklist || []).filter(function (entry) { return entry.id !== step.id; });
      patchItem(item.id, { checklist: next });
      showPlanDetail(item.id);
    });
    list.appendChild(el('li', null,
      el('label', { class: 'check-row' }, input, el('span', { text: step.text })),
      remove
    ));
  });
  var addInput = el('input', {
    type: 'text',
    id: 'check-new',
    maxlength: '200',
    placeholder: 'Add a preparation step',
    'aria-label': 'Preparation step'
  });
  var add = el('button', { class: 'secondary', type: 'button', text: 'Add' });
  function commit() {
    var text = addInput.value.trim();
    if (!text) return;
    var next = (item.checklist || []).concat([{ id: 'step-' + Date.now(), text: text, done: false }]);
    patchItem(item.id, { checklist: next });
    showPlanDetail(item.id);
  }
  add.addEventListener('click', commit);
  addInput.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    }
  });
  return el('div', null, list, el('div', { class: 'check-add' }, addInput, add));
}

function syncPlanQueue(item) {
  if (!item) return;
  rebuildObjectives();
  var objective = Partners.resolveObjective(objectiveCatalog, item);
  if (!objective) return;
  var existing = null;
  memberships.forEach(function (row) {
    if (row && (row.objectiveId === objective.id || Partners.fold(row.objectiveName) === Partners.fold(objective.name))) existing = row;
  });
  if (item.visibility === 'community' && item.lookingForPartner) {
    memberships = Store.saveMemberships(Partners.upsertMembership(memberships, {
      objectiveId: objective.id,
      objectiveName: objective.name,
      dates: item.fixedDate || item.timeframe || 'Flexible',
      note: item.shareNote || (existing && existing.note) || '',
      attachedIds: existing && existing.attachedIds || []
    }, { now: new Date().toISOString(), mint: Lgc.mintId }));
    if (window.SummitAccount && SummitAccount.user()) SummitAccount.publishItem(item);
    return;
  }
  if (existing) memberships = Store.saveMemberships(Partners.removeMembership(memberships, objective));
  if (window.SummitAccount && SummitAccount.user()) SummitAccount.publishItem(item);
}

function sharePreviewNode(item) {
  var view = Lgc.shareableView(item);
  if (!view) return el('p', { class: 'share-preview', text: 'Nothing is shared. Only you can see this plan.' });
  var lines = [
    view.name,
    kindLabel(view.kind),
    view.routeName || 'Route TBD',
    view.fixedDate ? prettyDate(view.fixedDate) : (view.timeframe || 'Date not set'),
    view.lookingForPartner ? 'Looking for a partner' : ''
  ].filter(Boolean);
  var heading = view.visibility === 'people' ? 'People you choose would see' : 'The community queue would see';
  return el('div', { class: 'share-preview' },
    el('p', { class: 'field-label', text: heading }),
    el('p', { text: lines.join(' · ') }),
    view.shareNote ? el('p', { text: view.shareNote }) : null,
    view.visibility === 'people' ? el('p', { class: 'muted', text: 'Sharing with specific people needs an account, which SummitLog does not have yet. Nothing is sent.' }) : null
  );
}

function planDetailNode(item) {
  var peak = collectionPeakByName(item);
  var back = el('button', { class: 'secondary', type: 'button', text: 'Back' });
  back.addEventListener('click', showPlanHome);
  var stage = el('select', { id: 'plan-stage', 'aria-label': 'Stage' });
  [['idea', 'Idea'], ['objective', 'Objective'], ['scheduled', 'Scheduled']].forEach(function (pair) {
    var option = document.createElement('option');
    option.value = pair[0];
    option.textContent = pair[1];
    stage.appendChild(option);
  });
  stage.value = Lgc.deriveStage(item);
  stage.addEventListener('change', function () {
    var fields = { stage: stage.value, stageManual: true };
    if (stage.value !== 'scheduled') fields.fixedDate = '';
    var updated = patchItem(item.id, fields);
    if (updated) showPlanDetail(updated.id);
  });
  var route = el('input', {
    type: 'text', id: 'plan-route', maxlength: '200', placeholder: 'Route, if you know it',
    'aria-label': 'Route', value: item.routeName || ''
  });
  route.addEventListener('change', function () {
    var known = peak && peak.normalRoute && Col.normName(peak.normalRoute) === Col.normName(route.value);
    var updated = patchItem(item.id, {
      routeName: route.value,
      stageManual: false,
      routeGrade: known ? (peak.grade || '') : '',
      routeSource: known ? (peak.sourceUrl || '') : ''
    });
    if (updated) showPlanDetail(updated.id);
  });
  var timeframe = el('input', {
    type: 'text', id: 'plan-timeframe', maxlength: '120', placeholder: 'Timeframe, such as July',
    'aria-label': 'Timeframe', value: item.timeframe || ''
  });
  timeframe.addEventListener('change', function () {
    var updated = patchItem(item.id, { timeframe: timeframe.value, planDates: timeframe.value, stageManual: false });
    if (updated) showPlanDetail(updated.id);
  });
  var fixed = el('input', { type: 'date', id: 'plan-fixed', 'aria-label': 'Fixed date', value: item.fixedDate || '' });
  fixed.addEventListener('change', function () {
    var updated = patchItem(item.id, { fixedDate: fixed.value, stageManual: false });
    if (updated) showPlanDetail(updated.id);
  });
  var visibility = el('select', { id: 'plan-visibility', 'aria-label': 'Who can see this' });
  [['private', 'Private'], ['people', 'Shared with people'], ['community', 'Community']].forEach(function (pair) {
    var option = document.createElement('option');
    option.value = pair[0];
    option.textContent = pair[1];
    visibility.appendChild(option);
  });
  visibility.value = item.visibility || 'private';
  var looking = el('input', { type: 'checkbox', id: 'plan-looking', 'aria-label': 'Looking for a partner' });
  looking.checked = item.lookingForPartner === true;
  var lookingRow = el('label', { class: 'check-row' }, looking, el('span', { text: 'Looking for a partner' }));
  if (visibility.value !== 'community') lookingRow.classList.add('hidden');
  function saveVisibility() {
    var vis = visibility.value;
    var look = vis === 'community' && looking.checked;
    var updated = patchItem(item.id, { visibility: vis, lookingForPartner: look, stageManual: false });
    if (updated) {
      syncPlanQueue(updated);
      showPlanDetail(updated.id);
    }
  }
  visibility.addEventListener('change', saveVisibility);
  looking.addEventListener('change', function () {
    if (looking.checked) visibility.value = 'community';
    saveVisibility();
  });
  var shareNote = el('textarea', { id: 'plan-share-note', rows: '2', maxlength: '500', placeholder: 'A note you are willing to share', 'aria-label': 'Note you would share' });
  shareNote.value = item.shareNote || '';
  var saveShare = el('button', { class: 'secondary', type: 'button', text: 'Save shared note' });
  saveShare.addEventListener('click', function () {
    var updated = patchItem(item.id, { shareNote: shareNote.value });
    if (updated) {
      syncPlanQueue(updated);
      showPlanDetail(updated.id);
    }
  });
  var season = el('select', { id: 'plan-season', 'aria-label': 'Season' });
  [['', 'Any time'], ['winter', 'Winter'], ['spring', 'Spring'], ['summer', 'Summer'], ['autumn', 'Autumn']].forEach(function (pair) {
    var option = document.createElement('option');
    option.value = pair[0];
    option.textContent = pair[1];
    season.appendChild(option);
  });
  season.value = item.season || '';
  season.addEventListener('change', function () { patchItem(item.id, { season: season.value }); });
  var notes = el('textarea', { id: 'plan-notes', rows: '4', maxlength: '4000', placeholder: 'Private preparation notes', 'aria-label': 'Private preparation notes' });
  notes.value = item.notes || '';
  var saveNotes = el('button', { class: 'secondary', type: 'button', text: 'Save notes' });
  saveNotes.addEventListener('click', function () {
    patchItem(item.id, { notes: notes.value });
    saveNotes.textContent = 'Saved';
  });
  var research = [el('h3', { text: 'Research' })];
  if (peak) {
    research.push(el('p', { class: 'reference-data', text: 'Reference: ' + peak.elevation + ' m · ' + peak.subrange + ' · ' + Col.countryLabel(peak) + '. Choosing the mountain does not choose a route.' }));
  }
  if (item.routeName) {
    research.push(el('p', { text: 'Your route: ' + item.routeName }));
  }
  if (item.routeGrade || item.routeSource) {
    var sourceBits = el('p', { class: 'reference-data' },
      el('span', { text: 'Grade ' + (item.routeGrade || 'not recorded') + ' belongs to the route you selected.' }),
      item.routeSource ? el('a', { href: item.routeSource, target: '_blank', rel: 'noopener noreferrer', text: ' Source' }) : null
    );
    research.push(sourceBits);
  }
  if (peak && peak.normalRoute) {
    var useRoute = el('button', { class: 'secondary', type: 'button', text: 'Use this route' });
    useRoute.addEventListener('click', function () { applyKnownRoute(item.id, peak); });
    research.push(el('div', { class: 'reference-data' },
      el('p', { class: 'field-label', text: 'Known route' }),
      el('p', { text: peak.normalRoute + (peak.grade ? ' · ' + peak.grade : '') }),
      el('p', { class: 'muted', text: 'This is the sourced normal route. It is not applied until you use it.' }),
      peak.sourceUrl ? el('a', { href: peak.sourceUrl, target: '_blank', rel: 'noopener noreferrer', text: peak.normalRoute ? 'Route source' : 'Source' }) : null,
      useRoute
    ));
  } else if (!item.routeName) {
    research.push(el('p', { class: 'muted', text: 'Route TBD. You can type one, or pick a known route when this mountain has one.' }));
  }
  var partners = el('button', { class: 'secondary', type: 'button', text: 'Find partners' });
  partners.addEventListener('click', function () {
    var updated = patchItem(item.id, { visibility: 'community', lookingForPartner: true, stageManual: false });
    if (updated) syncPlanQueue(updated);
    startPartnerFrom(item.id);
  });
  var partnerBlock = planPartnersNode(item, partners);
  var done = el('button', { class: 'primary plan-done', type: 'button', text: 'Mark as done' });
  done.addEventListener('click', function () { openDonePrompt(item.id); });
  var removePlanButton = el('button', { class: 'danger plan-delete-page', type: 'button', text: 'Delete plan' });
  removePlanButton.addEventListener('click', function () { deletePlan(item.id); });
  return el('div', { class: 'plan-sheet' },
    back,
    el('h2', { text: item.name }),
    el('p', { class: 'plan-status', text: planStatusLine(item) }),
    el('p', { class: 'entry-meta', text: [activityLabel(item), item.elevation ? item.elevation + ' m' : '', seasonLabel(item.season)].filter(Boolean).join(' · ') }),
    el('label', { class: 'field-label', for: 'plan-stage', text: 'Stage' }),
    stage,
    el('label', { class: 'field-label', for: 'plan-route', text: 'Route' }),
    route,
    el('label', { class: 'field-label', for: 'plan-timeframe', text: 'Timeframe' }),
    timeframe,
    el('label', { class: 'field-label', for: 'plan-fixed', text: 'Fixed date' }),
    fixed,
    el('label', { class: 'field-label', for: 'plan-season', text: 'Season' }),
    season,
    research[0],
    research[1],
    research[2] || false,
    el('h3', { text: 'Who can see this' }),
    el('p', { class: 'muted', text: 'Private is the default. Preparation stays on this device.' }),
    visibility,
    lookingRow,
    shareNote,
    saveShare,
    sharePreviewNode(item),
    el('h3', { text: 'Private preparation' }),
    el('p', { class: 'muted', text: 'These notes are not included when this plan is shared.' }),
    notes,
    saveNotes,
    checklistNode(item),
    partnerBlock,
    done,
    removePlanButton
  );
}

function planPartnersNode(item, findButton) {
  rebuildObjectives();
  var objective = Partners.resolveObjective(objectiveCatalog, item);
  var shared = item.visibility === 'community' && item.lookingForPartner;
  var nodes = [el('h3', { text: 'Partners' })];
  if (!shared) {
    nodes.push(el('p', { class: 'muted', text: 'This plan is not in the community queue. Private notes stay on this device.' }));
  nodes.push(findButton);
  var message = el('button', { class: 'secondary', type: 'button', text: 'Message' });
  message.addEventListener('click', function () {
    if (window.SummitChat) SummitChat.messageAbout(item.name);
  });
  nodes.push(message);
  return el('div', { class: 'plan-partners' }, nodes);
  }
  nodes.push(el('p', { class: 'muted', text: 'Same queue as the Partners tab. Sample people wear a Demo badge. Private notes are not included.' }));
  var people = queuePeopleFor(objective);
  if (!people.length) nodes.push(el('p', { class: 'muted', text: 'No one is in this queue yet.' }));
  else {
    var list = el('div', { class: 'plan-queue' });
    people.forEach(function (person) {
      list.appendChild(personRow(person, function () {
        if (!objective) return;
        activeObjective = objective;
        activePlanId = item.id;
        selectTab('partners');
        partnerReturn = 'plan';
        showPerson(person);
      }));
    });
    nodes.push(list);
  }
  var membership = objective ? Partners.membershipFor(objective, memberships) : null;
  var join = el('button', {
    class: 'secondary',
    type: 'button',
    text: membership ? 'Edit your place' : 'Post a partner request'
  });
  join.addEventListener('click', function () {
    if (!objective) return;
    activePlanId = item.id;
    selectTab('partners');
    partnerReturn = 'plan';
    showObjective(objective);
    joinFormOpen = !membership;
    renderObjective();
  });
  nodes.push(join);
  var messageShared = el('button', { class: 'secondary', type: 'button', text: 'Message' });
  messageShared.addEventListener('click', function () {
    if (window.SummitChat) SummitChat.messageAbout(item.name);
  });
  nodes.push(messageShared);
  return el('div', { class: 'plan-partners' }, nodes);
}

function showPlanDetail(id) {
  var item = items.find(function (entry) { return entry.id === id && entry.status === 'planned'; });
  if (!item) {
    showPlanHome();
    return;
  }
  activePlanId = id;
  donePromptId = '';
  document.getElementById('plan-home').classList.add('hidden');
  document.getElementById('partner-flow').classList.add('hidden');
  document.getElementById('done-prompt').classList.add('hidden');
  var box = document.getElementById('plan-detail');
  box.classList.remove('hidden');
  box.replaceChildren(planDetailNode(item));
  var mainEl = document.querySelector('#app main');
  if (mainEl) mainEl.scrollTop = 0;
}

function paintMemoryPhotos(itemId, box) {
  if (!Photos || !box) return;
  Photos.list(itemId).then(function (rows) {
    if (!box.isConnected) return;
    if (!rows.length) {
      box.replaceChildren(el('p', { class: 'muted', text: 'No photos yet.' }));
      return;
    }
    box.replaceChildren.apply(box, rows.map(function (row) {
      var img = el('img', { class: 'memory-photo', alt: 'Photo from this entry' });
      img.src = URL.createObjectURL(row.blob);
      return img;
    }));
  }).catch(function () {});
}

function showMemory(id) {
  var item = items.find(function (entry) { return entry.id === id && entry.status !== 'planned'; });
  if (!item) {
    showLogbookHome();
    return;
  }
  document.getElementById('logbook-home').classList.add('hidden');
  var box = document.getElementById('logbook-detail');
  box.classList.remove('hidden');
  var back = el('button', { class: 'secondary', type: 'button', text: 'Back' });
  back.addEventListener('click', showLogbookHome);
  var photos = el('div', { class: 'memory-photos' });
  var file = el('input', { type: 'file', accept: 'image/*', multiple: 'multiple', 'aria-label': 'Add photos' });
  file.addEventListener('change', function () {
    var files = Array.prototype.slice.call(file.files || []);
    Promise.all(files.map(function (one) {
      return downscaleFile(one).then(function (blob) { return Photos.add(item.id, blob); }).catch(function () { return null; });
    })).then(function () { showMemory(item.id); });
  });
  var progress = el('button', { class: 'secondary', type: 'button', text: 'Alpine 4000ers progress' });
  progress.addEventListener('click', function () {
    selectTab('explore');
    selectBrowseCollection('uiaa-alps-4000');
  });
  var plannedBits = [
    'Planned: ' + (item.routeName || 'Route TBD'),
    item.fixedDate ? prettyDate(item.fixedDate) : (item.timeframe || 'Date not set')
  ];
  var actualBits = [
    'Actual: ' + (item.routeTaken || 'Route not recorded'),
    item.date ? prettyDate(item.date) : 'Date not set'
  ];
  if (item.partnersWith) actualBits.push(item.partnersWith);
  if (item.duration) actualBits.push(item.duration);
  if (item.conditions && (item.conditions.weather || item.conditions.snow || item.conditions.temp)) {
    actualBits.push([item.conditions.weather, item.conditions.snow, item.conditions.temp].filter(Boolean).join(', '));
  }
  box.replaceChildren(el('div', { class: 'plan-sheet' },
    back,
    el('h2', { text: item.name }),
    el('p', { class: 'entry-meta', text: activityLabel(item) }),
    el('h3', { text: 'Planned vs actual' }),
    el('p', { text: plannedBits.join(' · ') }),
    el('p', { text: actualBits.join(' · ') }),
    item.stages && item.stages.length ? el('p', { class: 'entry-meta', text: 'Stages: ' + item.stages.map(function (stage) { return stage.name; }).join(', ') }) : null,
    item.notes ? el('p', { class: 'entry-notes', text: item.notes }) : el('p', { class: 'muted', text: 'No journal written yet.' }),
    el('h3', { text: 'Photos' }),
    photos,
    el('label', { class: 'field-label', text: 'Add a photo' }),
    file,
    progress
  ));
  paintMemoryPhotos(item.id, photos);
  var mainEl = document.querySelector('#app main');
  if (mainEl) mainEl.scrollTop = 0;
}

var logPhotoUrls = {};
var topoUrlCache = {};
var topoObserver = null;

function topoStore() {
  if (!window.caches) return Promise.resolve(null);
  return caches.open('summitlog-topo').catch(function () { return null; });
}

function observeTimelinePhotos() {
  var logbook = document.getElementById('logbook');
  if (!logbook || logbook.classList.contains('hidden')) return;
  var root = document.querySelector('#app main');
  if (!topoObserver) {
    topoObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var img = entry.target;
        var src = img.getAttribute('data-src');
        if (!src || img.getAttribute('src')) {
          topoObserver.unobserve(img);
          return;
        }
        if (topoUrlCache[src]) {
          img.src = topoUrlCache[src];
          topoObserver.unobserve(img);
          return;
        }
        topoStore().then(function (cache) {
          var cached = cache ? cache.match(src) : Promise.resolve(null);
          return cached.then(function (hit) {
            if (hit) return hit.blob().then(function (blob) { return URL.createObjectURL(blob); });
            if (cache) cache.add(src).catch(function () {});
            return src;
          });
        }).then(function (url) {
          topoUrlCache[src] = url;
          if (img.isConnected) img.src = url;
        }).catch(function () { if (img.isConnected) img.src = src; });
        topoObserver.unobserve(img);
      });
    }, { root: root, rootMargin: '240px 0px' });
  }
  document.querySelectorAll('#logbook-list .timeline-photo[data-src]').forEach(function (img) {
    if (!img.getAttribute('src')) topoObserver.observe(img);
  });
}

function paintLogPhotos(done) {
  if (!Photos) return;
  done.forEach(function (item) {
    var img = document.querySelector('#logbook-list [data-id="' + item.id + '"] .timeline-photo');
    if (!img) return;
    if (logPhotoUrls[item.id]) {
      img.src = logPhotoUrls[item.id];
      img.removeAttribute('data-src');
      return;
    }
    Photos.list(item.id).then(function (rows) {
      if (!rows.length) return;
      var url = URL.createObjectURL(rows[0].blob);
      logPhotoUrls[item.id] = url;
      var node = document.querySelector('#logbook-list [data-id="' + item.id + '"] .timeline-photo');
      if (!node) return;
      node.src = url;
      node.removeAttribute('data-src');
    }).catch(function () {});
  });
}

function loadPeakPhotos() {
  fetch('data/peak-photos.json').then(function (response) {
    if (!response.ok) throw new Error('photos');
    return response.json();
  }).then(function (doc) {
    peakPhotos = doc || {};
    renderMine();
  }).catch(function () { peakPhotos = peakPhotos || {}; });
}

function photoRecord(peak) {
  if (!peak || !peak.wikidata) return null;
  return peakPhotos[peak.wikidata] || null;
}

function photoNode(photo, name) {
  if (!photo || !photo.thumb) {
    return el('div', { class: 'peak-photo peak-photo-empty', role: 'img', 'aria-label': 'Illustrated placeholder for ' + name });
  }
  var img = el('img', { class: 'peak-photo', alt: '', loading: 'lazy', decoding: 'async', src: photo.thumb });
  img.addEventListener('error', function () {
    img.replaceWith(el('div', { class: 'peak-photo peak-photo-empty', role: 'img', 'aria-label': 'Illustrated placeholder for ' + name }));
  });
  var credit = el('a', {
    class: 'photo-credit',
    href: photo.page,
    target: '_blank',
    rel: 'noopener noreferrer',
    title: photo.credit || photo.license,
    text: photo.license || 'Photo'
  });
  credit.addEventListener('click', function (event) { event.stopPropagation(); });
  return el('div', { class: 'peak-photo-frame' }, img, credit);
}

function bookmarkButton(name, place) {
  var saved = alreadyPlanned(name);
  var button = el('button', {
    class: saved ? 'bookmark in-plan' : 'bookmark',
    type: 'button',
    'aria-label': saved ? name + ' is in your plan' : 'Add ' + name + ' to plan'
  }, bookmarkIcon(saved));
  button.addEventListener('click', function (event) {
    event.stopPropagation();
    if (alreadyPlanned(name)) {
      showToast(name + ' is already in your plan', [{ label: 'View plan', run: function () { openPlanByName(name); } }]);
    } else confirmPlan(place);
  });
  return button;
}

function peakCard(peak) {
  var place = {
    name: peak.name,
    kind: 'peak',
    lat: peak.lat,
    lng: peak.lng,
    elevation: peak.elevation,
    note: '',
    collectionId: collectionData ? collectionData.id : ''
  };
  var card = el('article', { class: 'peak-card' },
    el('div', { class: 'peak-photo-wrap' }, photoNode(photoRecord(peak), peak.name), bookmarkButton(peak.name, place)),
    el('div', { class: 'peak-card-body' },
      el('h3', { text: peak.name }),
      el('p', { class: 'peak-card-loc', text: (peak.subrange || 'Alps') + ' · ' + Col.countryLabel(peak) }),
      el('p', { class: 'peak-card-elev', text: peak.elevation + ' m' })
    )
  );
  card.addEventListener('click', function (event) {
    if (event.target.closest && event.target.closest('.bookmark, .photo-credit')) return;
    openPeakPage(peak, 'explore');
  });
  return card;
}

function showTrekDetail(place) {
  var box = document.getElementById('peak-detail');
  if (!box) return;
  var add = el('button', { class: 'primary', type: 'button', text: alreadyPlanned(place.name) ? 'In your plan' : 'Add to plan' });
  add.addEventListener('click', function () {
    if (alreadyPlanned(place.name)) openPlanByName(place.name);
    else {
      addCatalogItem(place);
      showTrekDetail(place);
    }
  });
  box.classList.remove('hidden');
  box.replaceChildren(
    el('h3', { text: place.name }),
    el('p', { text: place.note || '' }),
    el('p', { class: 'muted', text: place.area || '' }),
    add
  );
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function trekCard(place) {
  var card = el('article', { class: 'peak-card' },
    el('div', { class: 'peak-photo-wrap' }, photoNode(peakPhotos['place:' + place.name], place.name), bookmarkButton(place.name, place)),
    el('div', { class: 'peak-card-body' },
      el('h3', { text: place.name }),
      el('p', { class: 'peak-card-loc', text: place.area || '' }),
      el('p', { class: 'peak-card-elev', text: place.note || '' })
    )
  );
  card.addEventListener('click', function (event) {
    if (event.target.closest && event.target.closest('.bookmark, .photo-credit')) return;
    openTrekPage(place, 'explore');
  });
  return card;
}

function exploreRail(title, meta, cards, id) {
  var head = el('div', { class: 'rail-head' },
    el('h3', { text: title }),
    meta ? el('span', { class: 'progress-count', text: meta }) : null
  );
  if (title === 'Suggested training peaks') {
    var button = el('button', {
      class: 'secondary near-btn',
      type: 'button',
      text: userLocation ? 'Update location' : 'Near you'
    });
    button.addEventListener('click', requestNear);
    head.appendChild(button);
  }
  var section = el('section', { class: 'rail' }, head, el('div', { class: 'rail-scroll' }, cards));
  if (id) section.id = id;
  return section;
}

function kmBetween(from, peak) {
  var dLat = (peak.lat - from.lat) * Math.PI / 180;
  var dLng = (peak.lng - from.lng) * Math.PI / 180;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(from.lat * Math.PI / 180) * Math.cos(peak.lat * Math.PI / 180) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function requestNear() {
  if (!navigator.geolocation) {
    nearNote = 'This browser cannot share a location, so nearby peaks stay hidden.';
    renderExploreSheet();
    return;
  }
  navigator.geolocation.getCurrentPosition(function (pos) {
    userLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    nearNote = '';
    selectBrowseCollection('near-you');
  }, function () {
    nearNote = 'Location is off, so nearby peaks stay hidden.';
    renderExploreSheet();
  }, { maximumAge: 600000, timeout: 8000 });
}

function dedupedMapPeaks() {
  var seen = {};
  var list = [];
  function add(peak) {
    if (!peak || !Number.isFinite(peak.lat) || !Number.isFinite(peak.lng)) return;
    var key = peak.wikidata || Col.normName(peak.name);
    if (!key || seen[key]) return;
    seen[key] = true;
    list.push(peak);
  }
  if (collectionData) collectionData.peaks.forEach(add);
  sourcedLists.forEach(function (collection) {
    (collection.peaks || []).forEach(add);
  });
  return list;
}

function famousTreks() {
  return Lgc.FAMOUS.filter(function (place) { return place.kind === 'hike'; });
}

function progressHostFor(peak) {
  var active = activeCollectionRecord();
  if (active && active.peaks && active.peaks.some(function (item) { return item.id === peak.id; })) return active;
  if (collectionData && collectionData.peaks.some(function (item) { return item.id === peak.id || item.wikidata === peak.wikidata; })) return collectionData;
  var found = null;
  sourcedLists.forEach(function (collection) {
    if (found || !collection.peaks) return;
    if (collection.peaks.some(function (item) { return item.id === peak.id; })) found = collection;
  });
  return found;
}

function collectionProgressText(collection) {
  if (!collection) return '';
  if (collection.kind === 'treks') {
    var treks = famousTreks();
    var done = 0;
    treks.forEach(function (place) {
      if (doneItems().some(function (item) { return Col.normName(item.name) === Col.normName(place.name); })) done += 1;
    });
    return done + '/' + treks.length;
  }
  if (collection.kind === 'near') return nearNote || (userLocation ? 'Around you' : 'Uses your location');
  if (collection.kind === 'next') {
    var steps = nextStepPeaks();
    return steps.length ? steps.length + ' steps' : 'From your log';
  }
  var progress = Col.progress(collection.peaks || [], doneItems());
  return progress.done + '/' + progress.total;
}

function browseCollections() {
  var list = [];
  if (collectionData) list.push(collectionData);
  sourcedLists.forEach(function (collection) { list.push(collection); });
  list.push({ id: 'famous-treks', name: 'Famous treks', kind: 'treks', region: 'Trails' });
  list.push({ id: 'near-you', name: 'Peaks near you', kind: 'near', region: 'Location' });
  list.push({ id: 'next-steps', name: 'Next steps from your logbook', kind: 'next', region: 'Your log' });
  return list;
}

function activeCollectionRecord() {
  if (!activeCollectionId) return null;
  if (activeCollectionId === 'famous-treks') return { id: 'famous-treks', name: 'Famous treks', kind: 'treks', peaks: famousTreks() };
  if (activeCollectionId === 'near-you') return { id: 'near-you', name: 'Peaks near you', kind: 'near', peaks: nearPeaks() };
  if (activeCollectionId === 'next-steps') return { id: 'next-steps', name: 'Next steps from your logbook', kind: 'next', peaks: nextStepPeaks() };
  if (collectionData && collectionData.id === activeCollectionId) return collectionData;
  var found = null;
  sourcedLists.forEach(function (collection) {
    if (collection.id === activeCollectionId) found = collection;
  });
  return found;
}

function nearPeaks() {
  if (!userLocation) return [];
  var pool = dedupedMapPeaks().slice().sort(function (a, b) {
    return kmBetween(userLocation, a) - kmBetween(userLocation, b);
  });
  var close = pool.filter(function (peak) { return kmBetween(userLocation, peak) <= 250; });
  return close.length ? close : pool.slice(0, 8);
}

function nextStepPeaks() {
  if (!collectionData) return [];
  var level = Col.estimateLevel(doneItems(), collectionData.peaks, Store.getLevel());
  var pending = collectionData.peaks.filter(function (peak) { return !Col.isSummited(peak, doneItems()); });
  if (!pending.length) return [];
  pending.sort(function (a, b) {
    var rankA = Col.gradeRank(a.grade);
    var rankB = Col.gradeRank(b.grade);
    if (rankA != null && rankB != null && rankA !== rankB) return rankA - rankB;
    return a.elevation - b.elevation;
  });
  var target = pending[0];
  if (level && (level.grade || typeof level.elevation === 'number')) {
    var above = pending.filter(function (peak) {
      var higherGrade = level.grade && Col.gradeRank(peak.grade) != null && Col.gradeRank(peak.grade) > Col.gradeRank(level.grade);
      var higherElev = typeof level.elevation === 'number' && peak.elevation > level.elevation;
      return higherGrade || higherElev;
    });
    if (above.length) target = above[0];
  }
  var plan = Col.suggestBuildUp(target, collectionData.peaks, level);
  return plan.steps.length ? plan.steps : [target];
}

function snapHeights() {
  var frame = document.getElementById('map-frame');
  var height = frame ? frame.clientHeight : window.innerHeight;
  var peek = 88;
  var full = Math.max(peek + 80, height - 132);
  var half = Math.round(height * 0.46);
  if (half > full - 28) half = Math.round((peek + full) / 2);
  if (half < peek + 40) half = peek + 40;
  return { peek: peek, half: half, full: full };
}

function applySheetSnap(animate) {
  var sheet = document.getElementById('explore-sheet');
  if (!sheet) return;
  if (!exploreSheetOn()) {
    if (sheetMode !== 'peak') {
      document.documentElement.style.setProperty('--sheet-h', '0px');
      return;
    }
    requestAnimationFrame(function () {
      document.documentElement.style.setProperty('--sheet-h', sheet.offsetHeight + 'px');
    });
    return;
  }
  var limits = snapHeights();
  var height = limits[sheetSnap] || limits.peek;
  var motion = animate && !prefersReducedMotion();
  sheet.style.transition = motion ? 'height 280ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
  sheet.style.height = height + 'px';
  document.documentElement.style.setProperty('--sheet-h', height + 'px');
  sheet.classList.toggle('is-peek', sheetSnap === 'peek');
  sheet.classList.toggle('is-half', sheetSnap === 'half');
  sheet.classList.toggle('is-full', sheetSnap === 'full');
}

function fitFeatures(features) {
  if (!map || !features.length) return;
  var bounds = L.latLngBounds(features.map(function (feature) { return [feature.lat, feature.lng]; }));
  map.fitBounds(bounds.pad(0.3), { maxZoom: 8, animate: !prefersReducedMotion() });
}

function selectBrowseCollection(id) {
  if (!exploreSheetOn()) return;
  if (id === 'near-you' && !userLocation) {
    requestNear();
    return;
  }
  activeCollectionId = id;
  sheetMode = 'collection';
  sheetSnap = 'half';
  if (!exploreHist.collection) {
    try {
      history.pushState({ exploreCollection: id }, '');
      exploreHist.collection = true;
    } catch (err) {
      exploreHist.collection = false;
    }
  }
  renderExploreSheet();
  applySheetSnap(true);
  updateMapMarkers();
  var active = activeCollectionRecord();
  if (active && active.kind === 'treks') fitFeatures(famousTreks());
  else if (active && active.peaks) fitFeatures(active.peaks);
}

function clearCollection(fromPop) {
  activeCollectionId = '';
  nearNote = userLocation ? '' : nearNote;
  if (sheetMode !== 'peak') sheetMode = 'home';
  if (!fromPop && exploreHist.collection) {
    exploreHist.collection = false;
    try { history.back(); } catch (err) { exploreHist.collection = false; }
  } else {
    exploreHist.collection = false;
  }
  renderExploreSheet();
  updateMapMarkers();
}

function openExplorePeak() {
  sheetMode = 'peak';
  document.documentElement.classList.add('explore-peak');
  sheetSnap = 'full';
  if (!exploreHist.peak) {
    try {
      history.pushState({ exploreCollection: activeCollectionId || '', explorePeak: true }, '');
      exploreHist.peak = true;
    } catch (err) {
      exploreHist.peak = false;
    }
  }
  applySheetSnap(true);
}

function closeExplorePeak(fromPop) {
  sheetMode = activeCollectionId ? 'collection' : 'home';
  document.documentElement.classList.remove('explore-peak');
  var detail = document.getElementById('peak-detail');
  if (detail) {
    detail.classList.add('hidden');
    clearSheetMotion();
  }
  if (!fromPop && exploreHist.peak) {
    exploreHist.peak = false;
    try { history.back(); } catch (err) { exploreHist.peak = false; }
  } else {
    exploreHist.peak = false;
  }
  renderExploreSheet();
  applySheetSnap(true);
}

function collectionCard(collection) {
  var button = el('button', { class: 'collection-card', type: 'button' },
    el('strong', { text: collection.name }),
    el('span', { text: collectionProgressText(collection) })
  );
  button.addEventListener('click', function () { selectBrowseCollection(collection.id); });
  return button;
}

function renderCollectionPeaks(collection) {
  if (collection.kind === 'near' && nearNote && !collection.peaks.length) {
    return [el('p', { text: nearNote })];
  }
  if (collection.kind === 'next' && !collection.peaks.length) {
    return [el('p', { text: 'Log a summit and the next steps come from the peaks you have already done.' })];
  }
  if (collection.kind === 'treks') {
    return famousTreks().map(function (place) {
      var button = el('button', { class: 'peak-list-row', type: 'button' },
        el('strong', { text: place.name }),
        el('span', { text: place.area || 'Trek' })
      );
      button.addEventListener('click', function () { showTrailSheet(place); });
      return button;
    });
  }
  return (collection.peaks || []).map(function (peak) {
    var meta = peak.elevation + ' m';
    if (peak.grade) meta += ' · ' + peak.grade;
    if (Col.isSummited(peak, doneItems())) meta += ' · done';
    var button = el('button', { class: 'peak-list-row', type: 'button' },
      el('strong', { text: peak.name }),
      el('span', { text: meta })
    );
    button.addEventListener('click', function () { showPeakDetail(peak); });
    return button;
  });
}

function renderExploreSheet() {
  var head = document.getElementById('explore-sheet-head');
  var body = document.getElementById('explore-sheet-body');
  if (!head || !body || !exploreSheetOn()) return;
  if (sheetMode === 'peak') return;
  var active = activeCollectionRecord();
  if (active) {
    var back = el('button', { class: 'sheet-back', type: 'button', 'aria-label': 'All collections', text: '‹' });
    back.addEventListener('click', function () { clearCollection(false); });
    head.replaceChildren(back, el('p', { class: 'sheet-kicker' },
      document.createTextNode(active.name),
      el('small', { text: collectionProgressText(active) })
    ));
    var nodes = renderCollectionPeaks(active);
    body.replaceChildren.apply(body, nodes.length ? nodes : [el('p', { text: 'Nothing in this collection matches.' })]);
    return;
  }
  head.replaceChildren(el('p', { class: 'sheet-kicker', text: 'Discover nearby' }));
  body.replaceChildren.apply(body, discoverRows());
}

function bindExploreSheet() {
  var sheet = document.getElementById('explore-sheet');
  var grab = document.getElementById('explore-grab');
  var head = document.getElementById('explore-sheet-head');
  if (!sheet || !grab || sheet.dataset.bound) return;
  sheet.dataset.bound = '1';
  var drag = null;
  function canDrag(event) {
    if (event.target.closest && event.target.closest('a, input, textarea, select, .sheet-close, .sheet-back, .collection-card, .peak-list-row')) return false;
    return event.target === grab || (head && head.contains(event.target)) || event.target === sheet;
  }
  function start(event) {
    if (!exploreSheetOn()) return;
    if (!document.documentElement.classList.contains('explore-map') || !canDrag(event)) return;
    drag = {
      id: event.pointerId,
      y: event.clientY,
      lastY: event.clientY,
      lastT: Date.now(),
      vy: 0,
      h: sheet.getBoundingClientRect().height
    };
    sheet.setPointerCapture(event.pointerId);
  }
  grab.addEventListener('pointerdown', start);
  head.addEventListener('pointerdown', start);
  sheet.addEventListener('pointermove', function (event) {
    if (!drag || event.pointerId !== drag.id) return;
    var now = Date.now();
    drag.vy = (event.clientY - drag.lastY) / Math.max(1, now - drag.lastT);
    drag.lastY = event.clientY;
    drag.lastT = now;
    if (prefersReducedMotion()) return;
    var limits = snapHeights();
    var next = drag.h - (event.clientY - drag.y);
    next = Math.max(limits.peek - 16, Math.min(limits.full, next));
    sheet.style.transition = 'none';
    sheet.style.height = next + 'px';
    document.documentElement.style.setProperty('--sheet-h', next + 'px');
  });
  function end(event) {
    if (!drag || event.pointerId !== drag.id) return;
    var height = sheet.getBoundingClientRect().height;
    var vy = drag.vy;
    drag = null;
    var limits = snapHeights();
    var names = ['peek', 'half', 'full'];
    var projected = prefersReducedMotion() ? height : height - vy * 160;
    if (sheetMode === 'peak' && (vy > 0.75 || projected < limits.peek + 8)) {
      closeExplorePeak(false);
      return;
    }
    var best = 0;
    var bestDist = Infinity;
    names.forEach(function (name, index) {
      var dist = Math.abs(projected - limits[name]);
      if (dist < bestDist) {
        bestDist = dist;
        best = index;
      }
    });
    sheetSnap = names[best];
    renderExploreSheet();
    applySheetSnap(true);
  }
  sheet.addEventListener('pointerup', end);
  sheet.addEventListener('pointercancel', function (event) { end(event); });
}

function discoverRows() {
  if (window.SummitLayers && SummitLayers.emptyClimbKind && SummitLayers.emptyClimbKind()) {
    return [el('p', { class: 'muted', text: 'No areas here yet' })];
  }
  var rows = [];
  if (window.SummitLayers && SummitLayers.on && SummitLayers.on('mountaineering') && map) {
    featuresInView(mapFeatures().filter(function (feature) { return feature.type !== 'trek'; })).forEach(function (feature) {
      var meta = feature.peak && feature.peak.elevation ? feature.peak.elevation + ' m' : 'Peak';
      if (feature.done) meta += ' · completed';
      else if (feature.planned) meta += ' · planned';
      rows.push(discoverButton('Peak', feature.name, meta, function () { openFeature(feature); }));
    });
  }
  var extra = window.SummitLayers && SummitLayers.discover && map ? SummitLayers.discover(map) : [];
  extra.forEach(function (row) {
    var label = row.type === 'area' ? 'Climbing area' : row.type === 'problem' ? 'Boulder problem' : row.type === 'trek' ? 'Trek' : row.type === 'hut' ? 'Hut' : 'Climbing';
    rows.push(discoverButton(label, row.name, row.meta || '', function () { openDiscoverRow(row); }));
  });
  if (!rows.length) return [el('p', { class: 'muted', text: 'Nothing in this view.' })];
  return rows.slice(0, 40);
}

function discoverButton(label, name, meta, onClick) {
  var button = el('button', { class: 'peak-list-row', type: 'button' },
    el('span', { class: 'badge', text: label }),
    el('strong', { text: name }),
    meta ? el('span', { text: meta }) : null
  );
  button.addEventListener('click', onClick);
  return button;
}

function openDiscoverRow(row) {
  if (!row) return;
  if (row.type === 'problem' && row.problem) {
    if (map) map.setView([row.problem.lat, row.problem.lng], 16);
    showClimbProblem(row.problem);
    return;
  }
  if (row.type === 'area' && row.area && window.SummitLayers) {
    SummitLayers.flyTo({ type: 'area', area: row.area });
    return;
  }
  if (row.type === 'trek' && row.trek) {
    if (window.SummitLayers) SummitLayers.flyTo({ type: 'trek', trek: row.trek });
    showTrekLine(row.trek);
    return;
  }
  if (row.type === 'hut' && row.hut) {
    if (map) map.setView([row.hut.lat, row.hut.lng], Math.max(map.getZoom(), 13));
    showHutStop(row.hut, row.trek);
  }
}

function renderExplore() {
  renderExploreSheet();
}

function renderExploreSuggestions() {
  var input = document.getElementById('explore-query');
  var list = document.getElementById('explore-suggestions');
  if (!input || !list) return;
  var query = input.value.trim();
  var matches = query ? Partners.searchObjectives(objectiveCatalog, query, 8) : [];
  input.setAttribute('aria-expanded', matches.length ? 'true' : 'false');
  if (!matches.length) {
    list.replaceChildren();
    return;
  }
  list.replaceChildren.apply(list, matches.map(function (objective, index) {
    var button = el('button', {
      type: 'button',
      role: 'option',
      'data-explore': objective.id,
      'aria-selected': index === 0 ? 'true' : 'false'
    },
      el('span', { class: 'suggestion-name', text: objective.name }),
      el('span', { class: 'badge', text: Partners.kindLabel(objective.kind) })
    );
    return el('li', null, button);
  }));
}

function placeFromObjective(objective) {
  var peak = null;
  if (collectionData) {
    collectionData.peaks.forEach(function (item) {
      if (Col.normName(item.name) === Col.normName(objective.name)) peak = item;
    });
  }
  if (peak) {
    return {
      name: peak.name,
      kind: 'peak',
      lat: peak.lat,
      lng: peak.lng,
      elevation: peak.elevation,
      note: '',
      collectionId: collectionData.id
    };
  }
  var famous = famousByName(objective.name);
  if (famous) return famous;
  return { name: objective.name, kind: objective.kind || 'peak', elevation: objective.elevation, note: objective.note || '' };
}

var peakMini = null;

function dismissPeakPage() {
  peakPageStack = [];
  peakPagePeak = null;
  var page = document.getElementById('peak-page');
  if (page) page.classList.add('hidden');
  if (peakMini) {
    peakMini.remove();
    peakMini = null;
  }
}

function closePeakPage() {
  peakPageStack.pop();
  var top = peakPageStack[peakPageStack.length - 1];
  if (top && top.name) {
    if (top.kind === 'hike' && !top.elevation) renderTrekPage(top);
    else renderPeakPage(top);
    return;
  }
  dismissPeakPage();
}

function openPeakPage(peak, from) {
  if (!peak) return;
  if (from) peakPageStack = [{ from: from }];
  var last = peakPageStack[peakPageStack.length - 1];
  if (!last || last.id !== peak.id) peakPageStack.push(peak);
  renderPeakPage(peak);
}

function openTrekPage(place, from) {
  if (!place) return;
  if (from) peakPageStack = [{ from: from }];
  peakPageStack.push(place);
  renderTrekPage(place);
}

function openPlacePage(place, from) {
  if (!place) return;
  openTrekPage(place, from);
}

function mountMiniMap(peak) {
  var box = document.getElementById('peak-mini');
  if (peakMini) {
    peakMini.remove();
    peakMini = null;
  }
  if (!box || typeof L === 'undefined' || !Number.isFinite(peak.lat) || !Number.isFinite(peak.lng)) return;
  peakMini = L.map(box, {
    zoomControl: false,
    dragging: false,
    boxZoom: false,
    keyboard: false,
    attributionControl: true
  }).setView([peak.lat, peak.lng], 12);
  mutedTiles().addTo(peakMini);
  quietAttribution(peakMini);
  L.circleMarker([peak.lat, peak.lng], { radius: 7, color: '#1f6b45', fillColor: '#1f6b45', fillOpacity: 0.9 }).addTo(peakMini);
  setTimeout(function () { if (peakMini) peakMini.invalidateSize(); }, 60);
}

function peakStatusLine(peak) {
  if (Col.isSummited(peak, doneItems())) return 'Alpine 4000er · In your logbook';
  if (alreadyPlanned(peak.name)) return 'Alpine 4000er · In your plan';
  return 'Alpine 4000er · Not yet';
}

function renderPeakPage(peak) {
  var page = document.getElementById('peak-page');
  if (!page || !collectionData) return;
  peakPagePeak = peak;
  var planned = alreadyPlanned(peak.name);
  var logged = Col.isSummited(peak, doneItems());
  var level = Col.estimateLevel(doneItems(), collectionData.peaks, Store.getLevel());
  var build = Col.suggestBuildUp(peak, collectionData.peaks, level);
  var back = el('button', { class: 'secondary detail-back', type: 'button', text: 'Back' });
  back.addEventListener('click', closePeakPage);
  var add = el('button', {
    class: 'primary',
    type: 'button',
    text: planned ? 'In your plan' : logged ? 'Plan it again' : 'Add to plan'
  });
  add.addEventListener('click', function () {
    if (alreadyPlanned(peak.name)) {
      showToast(peak.name + ' is already in your plan', [{ label: 'View plan', run: function () { openPlanByName(peak.name); } }]);
      openPlanByName(peak.name);
      return;
    }
    openQuickPlan(placeForPeak(peak));
  });
  var steps = (build.steps || []).map(function (step) {
    var button = el('button', { class: 'linkish', type: 'button', text: step.name });
    button.addEventListener('click', function () { openPeakPage(step); });
    return el('div', { class: 'build-step' }, button, el('p', { class: 'entry-meta', text: peakLine(step) }));
  });
  page.replaceChildren(el('div', { class: 'peak-page-inner' },
    back,
    summitHero(peak),
    el('div', { class: 'detail-copy' },
      el('h2', { class: 'summit-name', text: peak.name }),
      el('p', { class: 'sheet-meta' },
        el('span', { text: peak.elevation + ' m' }),
        el('span', { text: peak.subrange || 'Alps' }),
        el('span', { text: Col.countryLabel(peak) })
      ),
      el('p', { text: peakStatusLine(peak) }),
      logged && !planned ? el('p', { class: 'muted', text: 'You have logged this peak. You can plan it again.' }) : null,
      el('div', { class: 'reference-data' },
        el('p', { class: 'field-label', text: 'Known route' }),
        el('p', null,
          el('span', { text: peak.normalRoute || 'No sourced normal route' }),
          peak.grade ? el('span', { class: 'grade-badge', text: peak.grade }) : null
        ),
        el('p', { class: 'muted', text: 'The grade belongs to this route, not to the mountain by itself.' }),
        peak.sourceUrl ? el('a', { href: peak.sourceUrl, target: '_blank', rel: 'noopener noreferrer', text: 'Route source' }) : null
      ),
      el('div', { id: 'peak-mini', class: 'peak-mini' }),
      el('h3', { text: 'Build up to this peak' }),
      el('p', { text: build.note }),
      steps,
      el('div', { class: 'log-actions' }, add)
    )
  ));
  page.classList.remove('hidden');
  page.scrollTop = 0;
  mountMiniMap(peak);
}

function renderTrekPage(place) {
  var page = document.getElementById('peak-page');
  if (!page) return;
  peakPagePeak = null;
  var planned = alreadyPlanned(place.name);
  var back = el('button', { class: 'secondary detail-back', type: 'button', text: 'Back' });
  back.addEventListener('click', closePeakPage);
  var add = el('button', { class: 'primary', type: 'button', text: planned ? 'In your plan' : 'Add to plan' });
  add.addEventListener('click', function () {
    if (alreadyPlanned(place.name)) {
      showToast(place.name + ' is already in your plan', [{ label: 'View plan', run: function () { openPlanByName(place.name); } }]);
      openPlanByName(place.name);
      return;
    }
    openQuickPlan(place);
  });
  var photo = peakPhotos['place:' + place.name];
  var hero = el('div', { class: 'summit-hero' });
  var src = safePhotoUrl(photo && photo.thumb);
  if (src) {
    var img = el('img', { alt: '', src: src });
    hero.appendChild(img);
    if (photo.page) hero.appendChild(el('a', { class: 'photo-credit', href: photo.page, target: '_blank', rel: 'noopener noreferrer', text: photo.license || 'Photo' }));
  } else {
    hero.appendChild(el('div', { class: 'summit-hero-fallback', role: 'img', 'aria-label': 'Illustrated placeholder' }));
  }
  page.replaceChildren(el('div', { class: 'peak-page-inner' },
    back,
    hero,
    el('div', { class: 'detail-copy' },
      el('h2', { class: 'summit-name', text: place.name }),
      el('p', { class: 'sheet-meta' },
        el('span', { text: place.area || 'Trail' }),
        el('span', { text: place.note || '' })
      ),
      el('div', { class: 'log-actions' }, add)
    )
  ));
  page.classList.remove('hidden');
  page.scrollTop = 0;
}

function addExploreObjective(id) {
  var found = null;
  objectiveCatalog.forEach(function (objective) {
    if (objective.id === id) found = objective;
  });
  if (!found) return;
  var peak = null;
  if (collectionData) {
    collectionData.peaks.forEach(function (item) {
      if (Col.normName(item.name) === Col.normName(found.name)) peak = item;
    });
  }
  if (peak) {
    openPeakPage(peak, 'search');
    return;
  }
  var famous = famousByName(found.name);
  if (famous) {
    openTrekPage(famous, 'search');
    return;
  }
  openPlacePage(placeFromObjective(found), 'search');
}

document.getElementById('plan-quick-add').addEventListener('click', function () { finishQuickPlan(true); });
document.getElementById('plan-quick-skip').addEventListener('click', function () { finishQuickPlan(false); });
function syncActivityPills() {
  var current = window.SummitLayers ? SummitLayers.activity() : 'mountaineering';
  var kind = window.SummitLayers ? SummitLayers.climbKind() : 'all';
  var chip = document.getElementById('search-chip');
  var label = document.getElementById('search-chip-open');
  if (chip && label) {
    var text = '';
    if (current === 'climbing') {
      var names = { all: 'Climbing', bouldering: 'Climbing · Bouldering', sport: 'Climbing · Sport', trad: 'Climbing · Trad', multipitch: 'Climbing · Multipitch' };
      text = names[kind] || 'Climbing';
    } else if (current === 'hiking') text = 'Hiking';
    else if (current === 'mountaineering') text = 'Mountaineering';
    label.textContent = text;
    chip.hidden = !text;
  }
  var scale = document.getElementById('grade-scale-label');
  if (scale) scale.textContent = kind === 'sport' || kind === 'trad' || kind === 'multipitch' ? 'French grades' : 'Font grades';
}

function fillGradeSelects() {
  var grades = window.SummitLayers && SummitLayers.grades ? SummitLayers.grades() : [];
  ['grade-min', 'grade-max'].forEach(function (id) {
    var select = document.getElementById(id);
    if (!select || select.dataset.ready) return;
    select.dataset.ready = '1';
    select.appendChild(el('option', { value: '', text: 'Any' }));
    grades.forEach(function (grade) { select.appendChild(el('option', { value: grade, text: grade })); });
  });
}

var filterBtn = document.getElementById('map-filter-btn');
if (filterBtn) {
  filterBtn.addEventListener('click', function () {
    fillGradeSelects();
    var menu = document.getElementById('map-filter-menu');
    if (!menu) return;
    var closed = menu.classList.toggle('hidden');
    filterBtn.setAttribute('aria-expanded', closed ? 'false' : 'true');
  });
}
var chipOpen = document.getElementById('search-chip-open');
if (chipOpen) {
  chipOpen.addEventListener('click', function () {
    if (window.SummitDiscover && SummitDiscover.openCategory) SummitDiscover.openCategory();
  });
}
var chipClear = document.getElementById('search-chip-clear');
if (chipClear) {
  chipClear.addEventListener('click', function (event) {
    event.stopPropagation();
    if (window.SummitLayers) {
      SummitLayers.setActivity('all');
      SummitLayers.setClimbKind('all');
    }
    syncActivityPills();
    if (typeof updateMapMarkers === 'function') updateMapMarkers();
  });
}
['grade-min', 'grade-max'].forEach(function (id) {
  var select = document.getElementById(id);
  if (!select) return;
  select.addEventListener('change', function () {
    if (!window.SummitLayers) return;
    SummitLayers.setGrade(document.getElementById('grade-min').value, document.getElementById('grade-max').value);
    updateMapMarkers();
    if (window.SummitDiscover && SummitDiscover.refresh) SummitDiscover.refresh();
  });
});
document.getElementById('grade-reset').addEventListener('click', function () {
  var min = document.getElementById('grade-min');
  var max = document.getElementById('grade-max');
  if (min) min.value = '';
  if (max) max.value = '';
  if (window.SummitLayers) SummitLayers.setGrade('', '');
  updateMapMarkers();
  if (window.SummitDiscover && SummitDiscover.refresh) SummitDiscover.refresh();
});
['filter-planned', 'filter-done'].forEach(function (id) {
  var box = document.getElementById(id);
  if (!box) return;
  box.addEventListener('change', function () {
    if (!window.SummitLayers) return;
    SummitLayers.setPersonal({
      planned: document.getElementById('filter-planned').checked,
      done: document.getElementById('filter-done').checked
    });
    updateMapMarkers();
  });
});
var mapHits = [];
function mapSearchResults(query, rangeHits) {
  var hits = [];
  if (!query || Partners.fold(query).length < 2) return hits;
  Partners.searchObjectives(objectiveCatalog, query, 12).forEach(function (objective) {
    var score = Partners.scoreObjective(query, objective);
    hits.push({
      type: objective.kind === 'hike' ? 'trek' : 'peak',
      name: objective.name,
      score: score,
      bucket: score >= 1000 ? 3 : score >= 700 ? 2 : 1,
      elevation: objective.elevation,
      subrange: objective.region || '',
      objective: objective
    });
  });
  if (rangeHits) rangeHits.forEach(function (hit) { hits.push(hit); });
  if (window.SummitLayers && SummitLayers.search) {
    SummitLayers.search(query).forEach(function (hit) { hits.push(hit); });
  }
  return hits;
}
function paintMapSuggestions(raw) {
  var input = document.getElementById('map-query');
  var list = document.getElementById('map-suggestions');
  if (!input || !list) return;
  raw = raw || [];
  if (mapFocus) {
    raw.forEach(function (hit) {
      if (hit && focusContains(hit.lat, hit.lng)) hit.score = (hit.score || 0) + 10000;
    });
  }
  var activity = window.SummitLayers ? SummitLayers.activity() : 'mountaineering';
  var rows = window.SummitRanges ? SummitRanges.group(raw, activity, mapQuery) : raw.map(function (hit) { return { kind: 'hit', hit: hit }; });
  mapHits = [];
  input.setAttribute('aria-expanded', rows.some(function (row) { return row.kind === 'hit'; }) ? 'true' : 'false');
  if (!rows.length) {
    list.replaceChildren();
    return;
  }
  var labels = { peak: 'Peak', route: 'Route', area: 'Climbing area', problem: 'Boulder problem', trek: 'Trek', hut: 'Hut', circuit: 'Circuit' };
  list.replaceChildren.apply(list, rows.map(function (row) {
    if (row.kind === 'label') return el('li', { class: 'suggestion-group', text: row.text });
    if (row.kind === 'more') {
      var more = el('button', { type: 'button', class: 'suggestion-more', text: row.count + ' more problems' });
      more.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        if (window.SummitRanges) SummitRanges.setProblemsOpen(true);
        renderMapSuggestions();
      });
      return el('li', null, more);
    }
    var hit = row.hit;
    var index = mapHits.length;
    mapHits.push(hit);
    var detail = '';
    if (hit.type === 'problem') detail = [hit.grade, hit.areaName].filter(Boolean).join(' · ');
    else if (hit.type === 'route') detail = [hit.grade, hit.subrange || hit.peakName].filter(Boolean).join(' · ');
    else if (hit.type === 'peak') detail = [hit.elevation ? hit.elevation + ' m' : '', hit.subrange || 'Alps'].filter(Boolean).join(' · ');
    else detail = hit.areaName || '';
    return el('li', null, el('button', {
      type: 'button',
      role: 'option',
      'data-map-hit': String(index),
      'aria-selected': index === 0 ? 'true' : 'false'
    },
      el('span', { class: 'badge', text: labels[hit.type] || 'Place' }),
      el('span', { class: 'suggestion-name', text: hit.name }),
      detail ? el('span', { class: 'suggestion-meta', text: detail }) : null
    ));
  }));
}

function renderMapSuggestions() {
  var query = mapQuery;
  if (!query) {
    paintMapSuggestions([]);
    return;
  }
  if (window.SummitRanges && SummitRanges.searchAsync) {
    SummitRanges.searchAsync(query, function (rangeHits) {
      if (mapQuery !== query) return;
      paintMapSuggestions(mapSearchResults(query, rangeHits));
    });
    return;
  }
  paintMapSuggestions(mapSearchResults(query, []));
}
var mapSuggestTimer = 0;
function setMapSearch(value, fit) {
  var input = document.getElementById('map-query');
  if (input && input.value !== value) input.value = value;
  mapQuery = String(value || '').trim();
  mapQueryFold = mapQuery ? Partners.fold(mapQuery) : '';
  var clear = document.getElementById('map-query-clear');
  if (clear) clear.classList.toggle('hidden', !mapQuery);
  clearTimeout(mapSuggestTimer);
  mapSuggestTimer = setTimeout(renderMapSuggestions, 40);
  updateMapMarkers();
}

function chooseMapSuggestion(id) {
  var found = null;
  objectiveCatalog.forEach(function (objective) {
    if (objective.id === id) found = objective;
  });
  if (!found) return;
  var list = document.getElementById('map-suggestions');
  if (list) list.replaceChildren();
  var peak = null;
  if (collectionData) {
    collectionData.peaks.forEach(function (item) {
      if (Col.normName(item.name) === Col.normName(found.name)) peak = item;
    });
  }
  dedupedMapPeaks().forEach(function (item) {
    if (!peak && Col.normName(item.name) === Col.normName(found.name)) peak = item;
  });
  setMapSearch('', false);
  var input = document.getElementById('map-query');
  if (input) input.value = '';
  if (peak) {
    showPeakDetail(peak);
    return;
  }
  var famous = famousByName(found.name);
  if (famous && famous.kind === 'hike') showTrailSheet(famous);
  else if (famous) showPeakDetail(famous);
}

document.getElementById('map-query').addEventListener('focus', function () {
  if (window.SummitRanges && SummitRanges.warm) SummitRanges.warm();
});
document.getElementById('map-query').addEventListener('input', function () {
  setMapSearch(document.getElementById('map-query').value, true);
});
document.getElementById('map-query-clear').addEventListener('click', function () {
  setMapSearch('', false);
  document.getElementById('map-query').focus();
});
function openMapHit(hit) {
  if (!hit) return;
  var list = document.getElementById('map-suggestions');
  if (list) list.replaceChildren();
  var input = document.getElementById('map-query');
  if (input) input.value = '';
  mapQuery = '';
  var layer = hit.type === 'problem' || hit.type === 'area' || hit.type === 'circuit' ? 'climbing' : hit.type === 'trek' || hit.type === 'hut' ? 'hiking' : 'mountaineering';
  if (window.SummitLayers) {
    SummitLayers.setActivity(layer);
    if (layer === 'climbing') SummitLayers.setClimbKind('bouldering');
    syncActivityPills();
    SummitLayers.flyTo(hit.objective ? null : hit);
  }
  if ((hit.type === 'peak' || hit.type === 'route') && !hit.objective && window.SummitRanges) {
    var ranged = SummitRanges.materialize(hit);
    if (ranged && ranged.name) {
      showPeakDetail(ranged);
      return;
    }
  }
  if (hit.objective) {
    chooseMapSuggestion(hit.objective.id);
    return;
  }
  if (hit.type === 'problem') {
    showClimbProblem({
      id: hit.id, name: hit.name, grade: hit.grade, lat: hit.lat, lng: hit.lng, area: hit.areaName || ''
    });
    return;
  }
  if (hit.type === 'trek' && hit.trek) showTrekLine(hit.trek);
  if (hit.type === 'hut' && hit.hut) showHutStop(hit.hut, hit.trek);
  if (hit.type === 'area' && hit.area) showAreaStop(hit.area);
  updateMapMarkers();
}
document.getElementById('map-suggestions').addEventListener('click', function (event) {
  var button = event.target.closest ? event.target.closest('[data-map-hit]') : null;
  if (!button) return;
  openMapHit(mapHits[Number(button.getAttribute('data-map-hit'))]);
});
document.getElementById('map-search-form').addEventListener('submit', function (event) {
  event.preventDefault();
  var hit = mapFeatures()[0];
  if (!hit || !map) return;
  map.setView([hit.lat, hit.lng], Math.max(map.getZoom(), 10));
  openFeature(hit);
});

document.getElementById('collection-progress').addEventListener('click', function () {
  selectTab('explore');
  selectBrowseCollection(collectionData ? collectionData.id : 'uiaa-alps-4000');
});

function refreshLogbookView(done) {
  if (logbookView === 'collage') renderCollage(done);
  if (logbookView === 'calendar') renderCalendar(done);
  if (logbookView === 'stats') renderPersonalStats(done);
}

function setLogbookView(name) {
  logbookView = name === 'collage' || name === 'calendar' || name === 'stats' ? name : 'timeline';
  if (logbookView === 'calendar' && !calendarTouched) {
    var dates = Lgc.doneOrder(items).map(function (item) { return item.date; }).filter(Boolean).sort();
    if (dates.length) calendarCursor = new Date(dates[dates.length - 1] + 'T12:00:00');
  }
  if (logbookView !== 'collage') dismissCollage();
  ['timeline', 'collage', 'calendar', 'stats'].forEach(function (view) {
    var pane = document.getElementById('logbook-' + view);
    if (pane) pane.classList.toggle('hidden', view !== logbookView);
    var button = document.querySelector('#logbook-views [data-view="' + view + '"]');
    if (!button) return;
    button.classList.toggle('active', view === logbookView);
    button.setAttribute('aria-selected', view === logbookView ? 'true' : 'false');
  });
  refreshLogbookView(Lgc.doneOrder(items).filter(matchesLogbook));
}

function collageDate(iso) {
  var months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  var parts = String(iso || '').slice(0, 10).split('-');
  var month = months[Number(parts[1]) - 1];
  if (!month || parts.length < 3) return '';
  return month + ' ' + Number(parts[2]);
}

// Colour blocks stand in for prints. A later photo URL can fill the same shot.
function collagePhotoUrl() {
  return '';
}

function paintCollageShot(shot, item) {
  var url = collagePhotoUrl(item);
  if (!url) return;
  shot.style.backgroundImage = 'url("' + String(url).replace(/"/g, '') + '")';
  shot.style.backgroundSize = 'cover';
  shot.style.backgroundPosition = 'center';
}

function collageNoteLine(item) {
  var line = String(item && item.notes || '').split('\n')[0].trim();
  if (line.length > 88) return line.slice(0, 86) + '…';
  return line;
}

function collageMetrics(item) {
  var bits = [];
  if (item.kind !== 'route' && Number(item.elevation) > 0) bits.push(item.elevation + ' m');
  if (item.grade) bits.push(item.grade);
  if (Number(item.distance) > 0) bits.push(item.distance + ' km');
  if (Number(item.elevationGain) > 0) bits.push(item.elevationGain + ' m gain');
  if (item.partnersWith) bits.push(item.partnersWith);
  if (item.duration) bits.push(item.duration);
  return bits.join(' · ');
}

function collageCardNode(id) {
  var nodes = document.querySelectorAll('#logbook-collage .collage-card');
  var i;
  for (i = 0; i < nodes.length; i++) {
    if (nodes[i].getAttribute('data-id') === id) return nodes[i];
  }
  return null;
}

function collageLayoutFor(id) {
  var i;
  for (i = 0; i < collageLayouts.length; i++) {
    if (collageLayouts[i].id === id) return collageLayouts[i];
  }
  return null;
}

function paintCollageCards(done) {
  var stage = document.querySelector('#logbook-collage .collage-stage');
  if (!stage || !collageLayouts.length) return;
  var byId = {};
  done.forEach(function (item) { byId[item.id] = item; });
  var rect = stage.getBoundingClientRect();
  var start = -rect.top - 560;
  var end = -rect.top + window.innerHeight + 560;
  var want = [];
  collageLayouts.forEach(function (card) {
    if (card.y + card.h < start || card.y > end) return;
    if (byId[card.id]) want.push(card);
  });
  var key = want.map(function (card) { return card.id; }).join('\n');
  if (key === collageWindow && stage.childNodes.length === want.length) return;
  collageWindow = key;
  stage.replaceChildren.apply(stage, want.map(function (card) {
    var item = byId[card.id];
    var button = el('button', {
      class: 'collage-card tint-' + timelineTint(item) + (card.caption ? ' has-caption' : ''),
      type: 'button',
      'data-id': item.id,
      'aria-label': item.name
    });
    button.style.left = card.x + 'px';
    button.style.top = card.y + 'px';
    button.style.width = card.w + 'px';
    button.style.height = card.h + 'px';
    button.style.zIndex = String(card.z);
    button.style.setProperty('--rot', card.rot + 'deg');
    button.style.setProperty('--angle', card.angle + 'deg');
    var shot = el('span', { class: 'collage-shot', 'data-photo': item.id });
    paintCollageShot(shot, item);
    var bits = [shot];
    if (card.caption) {
      var line = collageNoteLine(item);
      bits.push(el('span', { class: 'collage-copy' },
        el('strong', { class: 'collage-name', text: item.name }),
        el('span', { class: 'collage-date', text: collageDate(item.date || item.createdAt) }),
        line ? el('span', { class: 'collage-line', text: line }) : null
      ));
    }
    bits.forEach(function (node) { if (node) button.appendChild(node); });
    return button;
  }));
}

function bindCollageScroll() {
  if (collageScrollBound) return;
  var main = document.querySelector('#app main');
  if (!main) return;
  collageScrollBound = true;
  var ticking = false;
  main.addEventListener('scroll', function () {
    if (logbookView !== 'collage' || ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      if (logbookView !== 'collage') return;
      paintCollageCards(Lgc.doneOrder(items).filter(matchesLogbook));
    });
  }, { passive: true });
}

function renderCollage(done) {
  var box = document.getElementById('logbook-collage');
  if (!box) return;
  bindCollageScroll();
  if (!collageResize && window.ResizeObserver) {
    collageResize = new ResizeObserver(function () {
      if (logbookView !== 'collage' || collageOpen) return;
      var next = box.clientWidth;
      if (!next || Math.abs(next - collageWidth) < 2) return;
      collageWidth = next;
      renderCollage(Lgc.doneOrder(items).filter(matchesLogbook));
    });
    collageResize.observe(box);
  }
  if (!done.length) {
    collageLayouts = [];
    collageWindow = '';
    collageWidth = box.clientWidth || collageWidth;
    var search = document.getElementById('logbook-search');
    var narrowed = !!((search && search.value.trim()) || Object.keys(mineKinds).some(function (kind) { return mineKinds[kind]; }));
    box.replaceChildren(narrowed
      ? el('p', { class: 'collage-empty-note', text: 'Nothing matches.' })
      : el('div', { class: 'collage-empty' },
        el('p', { class: 'timeline-empty-kicker', text: 'collage' }),
        el('h3', { text: 'No prints yet.' }),
        el('p', { text: 'Log a summit, a route, or a walk. Each one becomes a card in this pile.' })
      ));
    return;
  }
  var width = box.clientWidth || collageWidth || 360;
  collageWidth = width;
  var layout = Lgc.collageLayout(done, width);
  collageLayouts = layout.cards;
  collageWindow = '';
  var stage = el('div', { class: 'collage-stage' });
  stage.style.height = layout.height + 'px';
  box.replaceChildren(stage);
  paintCollageCards(done);
}

function collageCenter(id) {
  var card = collageLayoutFor(id);
  var node = collageCardNode(id);
  if (node) {
    var box = node.getBoundingClientRect();
    return {
      x: box.left + box.width / 2,
      y: box.top + box.height / 2,
      w: card ? card.w : box.width,
      h: card ? card.h : box.height,
      rot: card ? card.rot : 0
    };
  }
  var stage = document.querySelector('#logbook-collage .collage-stage');
  if (!card || !stage) return null;
  var rect = stage.getBoundingClientRect();
  return {
    x: rect.left + card.x + card.w / 2,
    y: rect.top + card.y + card.h / 2,
    w: card.w,
    h: card.h,
    rot: card.rot
  };
}

function collageInvert(detail, from) {
  var last = detail.getBoundingClientRect();
  var sx = from.w / Math.max(1, last.width);
  var sy = from.h / Math.max(1, last.height);
  var tx = from.x - (last.left + last.width / 2);
  var ty = from.y - (last.top + last.height / 2);
  return 'translate(' + tx + 'px, ' + ty + 'px) rotate(' + from.rot + 'deg) scale(' + sx + ', ' + sy + ')';
}

function collageDetail(item) {
  var when = collageDate(item.date || item.createdAt);
  var metrics = collageMetrics(item);
  var detail = el('article', {
    class: 'collage-detail tint-' + timelineTint(item),
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': item.name
  });
  detail.style.setProperty('--angle', ((collageLayoutFor(item.id) || {}).angle || 150) + 'deg');
  var close = el('button', { class: 'collage-close', type: 'button', 'aria-label': 'Close', text: '×' });
  close.addEventListener('click', requestCollageClose);
  var shot = el('span', { class: 'collage-shot is-large', 'data-photo': item.id });
  paintCollageShot(shot, item);
  var copy = el('div', { class: 'collage-detail-copy' },
    el('h2', { text: item.name }),
    when ? el('p', { class: 'collage-date', text: when }) : null,
    metrics ? el('p', { class: 'collage-metrics', text: metrics }) : null,
    item.notes ? el('p', { class: 'collage-note', text: item.notes }) : el('p', { class: 'collage-note is-quiet', text: 'No note yet.' })
  );
  detail.appendChild(close);
  detail.appendChild(shot);
  detail.appendChild(copy);
  return detail;
}

function openCollage(id) {
  if (collageOpen) return;
  var item = null;
  items.forEach(function (entry) {
    if (entry && entry.id === id && entry.status !== 'planned') item = entry;
  });
  var from = collageCenter(id);
  if (!item || !from) return;
  var reduced = prefersReducedMotion();
  var overlay = el('div', { class: 'collage-overlay' + (reduced ? ' is-quiet' : '') });
  var dim = el('button', { class: 'collage-dim', type: 'button', 'aria-label': 'Close entry' });
  dim.addEventListener('click', requestCollageClose);
  var detail = collageDetail(item);
  overlay.appendChild(dim);
  overlay.appendChild(detail);
  document.body.appendChild(overlay);
  var stage = document.querySelector('#logbook-collage .collage-stage');
  if (stage) stage.classList.add('is-dim');
  collageOpen = { id: id, overlay: overlay, detail: detail, history: false };
  if (!reduced) {
    detail.style.visibility = 'hidden';
    detail.style.transform = collageInvert(detail, from);
    detail.style.visibility = 'visible';
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        if (!collageOpen || collageOpen.detail !== detail) return;
        detail.style.transition = 'transform 420ms cubic-bezier(0.22, 1.24, 0.36, 1), opacity 420ms ease';
        detail.classList.add('is-open');
        detail.style.transform = 'none';
      });
    });
  } else {
    detail.style.opacity = '0';
    requestAnimationFrame(function () {
      detail.style.transition = 'opacity 280ms linear';
      detail.style.opacity = '1';
      detail.classList.add('is-open');
    });
  }
  try {
    history.pushState({ collage: id }, '');
    collageOpen.history = true;
  } catch (err) { /* the close button still returns to the pile */ }
  var closeBtn = detail.querySelector('.collage-close');
  if (closeBtn) closeBtn.focus();
  bindCollageSwipe(detail);
}

function bindCollageSwipe(detail) {
  var swipe = null;
  detail.addEventListener('pointerdown', function (event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    var handle = event.target.closest ? event.target.closest('.collage-shot, .collage-close') : null;
    if (!handle || !detail.contains(handle)) return;
    swipe = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  detail.addEventListener('pointerup', function (event) {
    if (!swipe || event.pointerId !== swipe.id) return;
    var dy = event.clientY - swipe.y;
    var dx = Math.abs(event.clientX - swipe.x);
    swipe = null;
    if (dy > 72 && dx < 56) requestCollageClose();
  });
  detail.addEventListener('pointercancel', function () { swipe = null; });
}

function requestCollageClose() {
  if (!collageOpen) return;
  if (collageOpen.history) {
    collageOpen.history = false;
    history.back();
    return;
  }
  animateCollageClose();
}

function animateCollageClose() {
  var open = collageOpen;
  if (!open) return;
  collageOpen = null;
  var detail = open.detail;
  var reduced = prefersReducedMotion();
  var from = collageCenter(open.id);
  detail.classList.remove('is-open');
  if (!reduced && from) {
    detail.style.transition = 'transform 420ms cubic-bezier(0.22, 1.24, 0.36, 1), opacity 360ms ease';
    detail.style.transform = collageInvert(detail, from);
    detail.style.opacity = '0.15';
  } else {
    detail.style.transition = 'opacity 240ms linear';
    detail.style.opacity = '0';
  }
  var dim = open.overlay.querySelector('.collage-dim');
  if (dim) {
    dim.style.transition = 'opacity 280ms ease';
    dim.style.opacity = '0';
  }
  var finished = false;
  function finish() {
    if (finished) return;
    finished = true;
    var stage = document.querySelector('#logbook-collage .collage-stage');
    if (stage) stage.classList.remove('is-dim');
    if (open.overlay.parentNode) open.overlay.parentNode.removeChild(open.overlay);
    var card = collageCardNode(open.id);
    if (card) card.focus();
  }
  detail.addEventListener('transitionend', function (event) {
    if (event.target !== detail) return;
    finish();
  });
  setTimeout(finish, 520);
}

function dismissCollage() {
  if (!collageOpen) return;
  var open = collageOpen;
  collageOpen = null;
  if (open.history) {
    open.history = false;
    history.back();
  }
  var stage = document.querySelector('#logbook-collage .collage-stage');
  if (stage) stage.classList.remove('is-dim');
  if (open.overlay.parentNode) open.overlay.parentNode.removeChild(open.overlay);
}

document.getElementById('logbook-collage').addEventListener('click', function (event) {
  var card = event.target.closest ? event.target.closest('.collage-card') : null;
  if (!card || !event.currentTarget.contains(card)) return;
  openCollage(card.getAttribute('data-id'));
});

window.addEventListener('popstate', function () {
  if (!collageOpen) return;
  collageOpen.history = false;
  animateCollageClose();
});

function renderCalendar(done) {
  var box = document.getElementById('logbook-calendar');
  if (!box) return;
  var year = calendarCursor.getFullYear();
  var month = calendarCursor.getMonth();
  var first = new Date(year, month, 1);
  var start = (first.getDay() + 6) % 7;
  var days = new Date(year, month + 1, 0).getDate();
  var byDay = {};
  done.forEach(function (item) {
    if (!item.date || item.date.slice(0, 7) !== year + '-' + String(month + 1).padStart(2, '0')) return;
    var day = Number(item.date.slice(8, 10));
    if (!byDay[day]) byDay[day] = [];
    byDay[day].push(item.name);
  });
  var months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var prev = el('button', { class: 'secondary', type: 'button', text: 'Previous' });
  var next = el('button', { class: 'secondary', type: 'button', text: 'Next' });
  prev.addEventListener('click', function () {
    calendarTouched = true;
    calendarCursor = new Date(year, month - 1, 1);
    renderCalendar(done);
  });
  next.addEventListener('click', function () {
    calendarTouched = true;
    calendarCursor = new Date(year, month + 1, 1);
    renderCalendar(done);
  });
  var grid = el('div', { class: 'calendar-grid' });
  ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].forEach(function (label) {
    grid.appendChild(el('span', { class: 'calendar-dow', text: label }));
  });
  for (var i = 0; i < start; i++) grid.appendChild(el('span', { class: 'calendar-empty' }));
  for (var day = 1; day <= days; day++) {
    var cell = el('span', { class: byDay[day] ? 'calendar-day has' : 'calendar-day', text: String(day) });
    if (byDay[day]) cell.title = byDay[day].join(', ');
    grid.appendChild(cell);
  }
  var listed = el('ul', { class: 'resume-list' });
  Object.keys(byDay).sort(function (a, b) { return Number(a) - Number(b); }).forEach(function (day) {
    listed.appendChild(el('li', { text: day + ' · ' + byDay[day].join(', ') }));
  });
  box.replaceChildren(
    el('div', { class: 'calendar-nav' }, prev, el('strong', { text: months[month] + ' ' + year }), next),
    grid,
    listed.childNodes.length ? listed : el('p', { class: 'muted', text: 'Nothing logged in this month.' })
  );
}

function renderPersonalStats(done) {
  var box = document.getElementById('logbook-stats');
  if (!box) return;
  var summits = done.filter(function (item) { return item.activityType === 'mountaineering'; });
  var summitElevation = summits.reduce(function (sum, item) { return sum + (item.elevation || 0); }, 0);
  var distance = done.reduce(function (sum, item) { return sum + (item.distance || 0); }, 0);
  var gain = done.reduce(function (sum, item) {
    return sum + (item.elevationGain || 0) + (item.activityType === 'hiking' ? (item.elevation || 0) : 0);
  }, 0);
  var rock = done.filter(function (item) { return item.activityType === 'rock'; }).length;
  var hikes = done.filter(function (item) { return item.activityType === 'hiking'; }).length;
  var order = (Col && Col.GRADE_ORDER) || [];
  var recorded = [];
  done.forEach(function (item) {
    if (item.grade && recorded.indexOf(item.grade) < 0) recorded.push(item.grade);
  });
  var known = recorded.filter(function (grade) { return order.indexOf(grade) >= 0; }).sort(function (a, b) {
    return order.indexOf(a) - order.indexOf(b);
  });
  var other = recorded.filter(function (grade) { return order.indexOf(grade) < 0; });
  var lines = [
    el('p', { class: 'muted', text: 'These numbers are only yours. Nothing here is a comparison.' }),
    el('div', { class: 'stats' },
      el('div', { class: 'stat' }, el('strong', { text: String(summits.length) }), el('span', { text: 'Summits' })),
      el('div', { class: 'stat' }, el('strong', { text: String(rock) }), el('span', { text: 'Rock routes' })),
      el('div', { class: 'stat' }, el('strong', { text: String(hikes) }), el('span', { text: 'Treks' }))
    ),
    el('p', { text: 'Summit elevation in your log: ' + summitElevation + ' m.' }),
    el('p', { text: 'Distance you recorded: ' + Math.round(distance * 10) / 10 + ' km.' }),
    el('p', { text: 'Elevation gain you recorded: ' + gain + ' m.' })
  ];
  if (known.length) lines.push(el('p', { text: 'Alpine grades in your log, easier to harder: ' + known.join(', ') + '.' }));
  if (other.length) lines.push(el('p', { text: 'Other grades you recorded: ' + other.join(', ') + '.' }));
  if (!recorded.length) lines.push(el('p', { class: 'muted', text: 'No grade recorded yet.' }));
  if (known.length) lines.push(el('p', { text: 'The hardest alpine grade in your log is ' + known[known.length - 1] + '.' }));
  box.replaceChildren.apply(box, lines);
}

document.getElementById('logbook-views').addEventListener('click', function (event) {
  var button = event.target.closest ? event.target.closest('[data-view]') : null;
  if (!button) return;
  setLogbookView(button.getAttribute('data-view'));
});

function placeChatAboveKeyboard() {
  var screen = document.getElementById('chat-screen');
  if (!screen || screen.classList.contains('hidden') || !window.visualViewport) return;
  var active = document.activeElement;
  var inComposer = active && active.closest && active.closest('.composer');
  if (!inComposer) {
    screen.style.height = '';
    return;
  }
  screen.style.height = Math.max(220, Math.round(window.visualViewport.height)) + 'px';
}

function focusFieldIntoView(target) {
  if (!target || !target.matches || !target.matches('input, textarea, select')) return;
  if (target.closest && target.closest('#map-chrome, .map-search, #map-search-form')) return;
  if (target.closest && target.closest('.composer')) {
    placeChatAboveKeyboard();
    return;
  }
  window.setTimeout(function () {
    if (!target.isConnected) return;
    target.scrollIntoView({
      block: 'center',
      inline: 'nearest',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth'
    });
  }, 280);
}

document.addEventListener('focusin', function (event) {
  focusFieldIntoView(event.target);
});
document.addEventListener('focusout', function (event) {
  var target = event.target;
  if (!target || !target.closest || !target.closest('.composer')) return;
  window.setTimeout(function () {
    var active = document.activeElement;
    if (!active || !active.closest || !active.closest('.composer')) placeChatAboveKeyboard();
  }, 60);
});
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', function () {
    var active = document.activeElement;
    if (active && active.closest && active.closest('.composer')) placeChatAboveKeyboard();
    else focusFieldIntoView(active);
  });
}
window.addEventListener('resize', function () {
  var active = document.activeElement;
  if (!active) return;
  if (active.closest && active.closest('.composer')) placeChatAboveKeyboard();
  else focusFieldIntoView(active);
});

// ---- Init ----
bindViewport();
sizeFullMap();
registerServiceWorker();

if (window.SummitChat) {
  SummitChat.bind({
    selectPartners: function () {
      var section = document.getElementById('partners');
      if (section && !section.classList.contains('hidden')) return;
      selectTab('partners');
    },
    getPlanByName: function (name) {
      var found = null;
      items.forEach(function (item) {
        if (item && Partners.fold(item.name) === Partners.fold(name || '')) found = item;
      });
      return found;
    },
    signIn: function () { showLogin(); },
    adoptTrip: adoptSharedTrip,
    openRequest: function (name) {
      var item = null;
      items.forEach(function (entry) {
        if (entry && entry.status === 'planned' && Partners.fold(entry.name) === Partners.fold(name || '')) item = entry;
      });
      if (item) startPartnerFrom(item.id);
      else selectTab('partners');
    }
  });
}

if (window.SummitProfile) {
  SummitProfile.bind({
    getItems: function () { return items; },
    peaks: function () { return collectionData && collectionData.peaks ? collectionData.peaks : []; },
    photoFor: function (item) {
      var peak = collectionPeakByName(item);
      return peak ? photoRecord(peak) : null;
    },
    openStats: function () { selectTab('logbook'); setLogbookView('stats'); },
    openLogbook: function () { selectTab('logbook'); },
    openMemory: function (id) { selectTab('logbook'); showMemory(id); },
    signIn: function () { showLogin(); }
  });
}

document.getElementById('push-enable') && document.getElementById('push-enable').addEventListener('click', function () {
  if (window.SummitChat && SummitChat.enablePush) SummitChat.enablePush();
  else showLogin();
});

var params = new URLSearchParams(window.location.search);
var openChat = params.get('chat');
if (openChat && window.SummitChat) {
  window.addEventListener('load', function () {
    setTimeout(function () { SummitChat.openConversation(openChat); }, 600);
  });
}
if (navigator.serviceWorker) {
  navigator.serviceWorker.addEventListener('message', function (event) {
    var data = event.data || {};
    if (data.type === 'open-chat' && data.conversationId && window.SummitChat) {
      SummitChat.openConversation(data.conversationId);
    }
  });
}

function startSummitLog() {
  if (startSummitLog.started) return;
  startSummitLog.started = true;
  if (window.SummitAccount) SummitAccount.prepareScreen();
  bindAccountWatcher();
  if (!window.SummitAccount || !SummitAccount.configured()) {
    if (Store.isIntroDismissed()) showApp();
    else showIntro(false);
    return;
  }
  SummitAccount.boot(accountSnapshot).then(function (sessionUser) {
    var choice = SummitAccount.entryChoice({
      configured: true,
      online: navigator.onLine,
      session: !!sessionUser,
      cached: SummitAccount.hasCachedSession()
    });
    if (choice === 'offline') {
      paintAuthMode('offline');
      return;
    }
    if (choice === 'explore') {
      showApp();
      if (sessionUser && sessionUser.recovery) paintAuthMode('recovery');
      else if (sessionUser && sessionUser.needsName) showNameGate(sessionUser);
      return;
    }
    if (!authChosen) paintAuthMode('register');
  }).catch(function () {
    if (!authChosen) paintAuthMode('register');
  });
}
// Deferred scripts on a service-worker response can run after DOMContentLoaded
// in WebKit, which left boot-hold on the splash forever. Start either way.
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startSummitLog);
else startSummitLog();
window.addEventListener('online', function () {
  if (!window.SummitAccount || !SummitAccount.configured()) return;
  if (!document.getElementById('auth-offline') || document.getElementById('auth-offline').classList.contains('hidden')) return;
  paintAuthMode('register');
});
