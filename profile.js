// Profile screen: own page, someone else's page, and credential chips.
// Verified is never written from here. A pending chip means a proof was offered.
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SummitProfile = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  var CATALOG = [
    { code: 'ifmga', label: 'IFMGA/UIAGM Mountain guide', detail: 'A professional mountain guide qualification. It is a credential, not a ranking.', group: 'Guides' },
    { code: 'uimla', label: 'UIMLA Mountain leader', detail: 'An international mountain leader qualification for trekking, not glacier guiding.', group: 'Guides' },
    { code: 'aspirant', label: 'Aspirant guide', detail: 'Training toward a guide qualification. Not a finished licence.', group: 'Guides' },
    { code: 'kvb1', label: 'KVB1', detail: 'A club rock course, often the first course before leading.', group: 'Club courses' },
    { code: 'kvb2', label: 'KVB2 lead', detail: 'A club course on leading single-pitch rock climbs.', group: 'Club courses' },
    { code: 'kvb3', label: 'KVB3 multipitch', detail: 'A club course on multipitch rock climbs.', group: 'Club courses' },
    { code: 'c1', label: 'C1 glacier course', detail: 'An introductory course in glacier travel.', group: 'Club courses' },
    { code: 'first_aid', label: 'First aid', detail: 'A current first-aid certificate.', group: 'Care' },
    { code: 'wfr', label: 'Wilderness First Responder', detail: 'A wilderness medicine qualification.', group: 'Care' },
    { code: 'avy', label: 'Avalanche course', detail: 'An avalanche awareness or rescue course.', group: 'Care' }
  ];

  var hooks = {
    getItems: function () { return []; },
    peaks: function () { return []; },
    photoFor: function () { return null; },
    openStats: function () {},
    openLogbook: function () {},
    openMemory: function () {},
    signIn: function () {},
    requestTogether: function () {}
  };
  var screenMode = 'own';
  var previewing = false;
  var editing = false;
  var other = null;
  var pendingPhoto = null;
  var proofFiles = {};
  var serverVerified = [];

  function byCode(code) {
    var found = null;
    CATALOG.forEach(function (row) { if (row.code === code) found = row; });
    return found;
  }

  function fold(value) {
    return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function el(tag, props) {
    var node = document.createElement(tag);
    var children = Array.prototype.slice.call(arguments, 2);
    if (props) {
      Object.keys(props).forEach(function (key) {
        if (key === 'text') node.textContent = props[key] == null ? '' : String(props[key]);
        else if (key === 'class') node.className = props[key];
        else node.setAttribute(key, props[key]);
      });
    }
    children.forEach(function (child) {
      if (child == null || child === false) return;
      if (Array.isArray(child)) {
        child.forEach(function (nested) { if (nested) node.appendChild(nested); });
        return;
      }
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return node;
  }

  function svgIcon(path) {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    var p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', path);
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', '1.8');
    p.setAttribute('stroke-linecap', 'round');
    p.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(p);
    return svg;
  }

  function store() { return root.SummitLogStorage; }
  function account() { return root.SummitAccount; }
  function signedIn() {
    var api = account();
    return !!(api && api.user && api.user() && api.client && api.client());
  }

  function initials(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'You';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }

  function doneItems() {
    return (hooks.getItems() || []).filter(function (item) { return item && item.status !== 'planned'; });
  }

  function counts(items, peaks) {
    var summits = 0;
    var gain = 0;
    var haveGain = false;
    var names = {};
    (peaks || []).forEach(function (peak) {
      if (peak && peak.name) names[fold(peak.name)] = true;
    });
    var four = 0;
    (items || []).forEach(function (item) {
      if (!item || item.status === 'planned') return;
      if (item.kind === 'peak') {
        summits += 1;
        if (names[fold(item.name)]) four += 1;
      }
      if (typeof item.elevationGain === 'number') {
        gain += item.elevationGain;
        haveGain = true;
      }
    });
    return { summits: summits, gain: haveGain ? Math.round(gain) : null, four: four };
  }

  function publicCredentials(rows) {
    return (rows || []).filter(function (row) {
      return row && (row.status === 'self_declared' || row.status === 'verified') && !row.proofPath && !row.path;
    }).map(function (row) {
      return { code: row.code, status: row.status, reviewedAt: row.reviewedAt || row.reviewed_at || '' };
    });
  }

  function assignCredential(existing, code, status) {
    if (!byCode(code)) return { ok: false, reason: 'unknown' };
    if (status === 'verified') return { ok: false, reason: 'verified' };
    var nextStatus = status === 'pending' ? 'pending' : 'self_declared';
    var list = (existing || []).filter(function (row) { return row.code !== code; });
    list.push({ code: code, status: nextStatus, declaredAt: new Date().toISOString() });
    return { ok: true, items: list };
  }

  function factChips(stats) {
    var chips = [];
    if (stats && stats.four > 0) {
      chips.push({
        code: 'fact-4000',
        label: '4000er summits: ' + stats.four,
        detail: 'Counted from your own log. A personal fact, not a qualification and not a ranking.',
        status: 'fact'
      });
    }
    return chips;
  }

  function paintAvatarButtons(name) {
    var userId = signedIn() ? account().user().id : '';
    var dock = document.getElementById('dock-avatar');
    if (!dock || !userId) return;
    if (root.SummitChat && SummitChat.paintAvatar) SummitChat.paintAvatar(dock, userId, name);
  }

  function publicAvatar(path) {
    if (!path) return '';
    if (String(path).indexOf('http') === 0) return path;
    var client = account() && account().client && account().client();
    if (!client || !client.storage) return '';
    var got = client.storage.from('avatars').getPublicUrl(path);
    return (got && got.data && got.data.publicUrl) || '';
  }

  function ownAvatarUrl() {
    if (pendingPhoto) return pendingPhoto;
    var api = account();
    var id = api && api.user && api.user() ? api.user().id : '';
    if (!id || !root.SummitChat || !SummitChat.cachedAvatar) return '';
    return SummitChat.cachedAvatar(id) || '';
  }

  function photoNode(name, url) {
    if (url) {
      var img = el('img', { class: 'profile-photo', alt: '' });
      img.addEventListener('error', function () {
        img.replaceWith(el('span', { class: 'profile-photo profile-initials', text: initials(name) }));
      }, { once: true });
      img.src = url;
      return img;
    }
    return el('span', { class: 'profile-photo profile-initials', text: initials(name) });
  }

  function changePhotoControl() {
    var file = el('input', { type: 'file', accept: 'image/*', class: 'visually-hidden', id: 'profile-change-photo', 'aria-label': 'Change photo' });
    var button = el('button', { class: 'secondary', type: 'button', text: 'Change photo' });
    var status = el('p', { class: 'muted small', id: 'profile-photo-status', role: 'status' });
    button.addEventListener('click', function () { file.click(); });
    file.addEventListener('change', function () {
      var chosen = file.files && file.files[0];
      file.value = '';
      if (!chosen) return;
      status.textContent = '';
      cropSquare(chosen).then(function (blob) {
        pendingPhotoBlob = blob;
        pendingPhoto = URL.createObjectURL(blob);
        var stored = root.SummitPhotos && SummitPhotos.setAvatar ? SummitPhotos.setAvatar(blob) : Promise.resolve();
        return stored.then(function () {
          var dock = document.getElementById('dock-avatar');
          if (dock) {
            dock.removeAttribute('data-avatar');
            dock.removeAttribute('data-avatar-local');
            dock.removeAttribute('data-local-url');
          }
          if (!signedIn()) {
            paint();
            paintAvatarButtons(localProfile().name);
            return;
          }
          var id = account().user().id;
          if (root.SummitChat && SummitChat.forgetAvatar) SummitChat.forgetAvatar(id);
          return uploadAvatar(id, blob).then(function (saved) {
            if (saved && saved.ok === false) status.textContent = saved.message || 'The photo could not be saved.';
            paint();
            paintAvatarButtons(localProfile().name);
          });
        });
      }).catch(function () {
        status.textContent = 'That photo could not be used.';
      });
    });
    return el('div', { class: 'profile-photo-change' }, button, file, status);
  }

  function chipButton(row) {
    var type = byCode(row.code) || { label: row.label || row.code, detail: row.detail || '' };
    var status = row.status || 'self_declared';
    var button = el('button', {
      type: 'button',
      class: 'cred-chip is-' + status,
      'data-chip': row.code,
      text: type.label || row.label
    });
    if (status === 'verified') button.appendChild(svgIcon('M5 12.5l4.2 4.2L19 7.2'));
    button.addEventListener('click', function () { showChipDetail(type, row); });
    return button;
  }

  function showChipDetail(type, row) {
    var host = document.getElementById('profile-screen');
    if (!host) return;
    var when = row.reviewedAt || row.reviewed_at || '';
    var meaning = type.detail || row.detail || '';
    var how = 'You added this yourself. It has not been checked.';
    if (row.status === 'verified') how = 'Checked by SummitLog review' + (when ? ' on ' + new Date(when).toLocaleDateString() : '') + '. You cannot mark your own chip verified.';
    if (row.status === 'pending') how = 'A certificate is waiting for review. Until then this stays pending, not verified.';
    if (row.status === 'fact') how = 'This comes from your log. It is not a qualification.';
    var card = el('div', { class: 'card chip-detail', id: 'chip-detail' },
      el('h3', { text: type.label || row.label }),
      el('p', { text: meaning }),
      el('p', { class: 'muted', text: how }),
      (function () {
        var back = el('button', { class: 'secondary', type: 'button', text: 'Close' });
        back.addEventListener('click', function () { card.remove(); });
        return back;
      })()
    );
    var old = document.getElementById('chip-detail');
    if (old) old.remove();
    host.appendChild(card);
  }

  function statTile(value, label, onClick) {
    var button = el('button', { type: 'button', class: 'stat-tile' },
      el('strong', { text: value }),
      el('span', { text: label })
    );
    button.addEventListener('click', onClick);
    return button;
  }

  function activityCard(item, favourite) {
    var photo = hooks.photoFor(item);
    var card = el('article', { class: 'activity-card' });
    if (photo && photo.thumb) {
      card.style.backgroundImage = 'linear-gradient(180deg, rgba(11,17,32,0.15), rgba(11,17,32,0.82)), url("' + String(photo.thumb).replace(/"/g, '') + '")';
    }
    var bits = [];
    if (typeof item.distance === 'number') bits.push(['M4 15h16M7 15l2-6 3 3 3-5 2 8', item.distance + ' km']);
    if (item.duration) bits.push(['M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', item.duration]);
    if (typeof item.elevationGain === 'number') bits.push(['M4 18l6-8 4 4 6-8', item.elevationGain + ' m']);
    var metrics = el('p', { class: 'activity-metrics' });
    bits.forEach(function (pair) {
      var span = el('span', null, svgIcon(pair[0]), document.createTextNode(pair[1]));
      metrics.appendChild(span);
    });
    var pin = el('button', {
      type: 'button',
      class: 'fav-pin',
      'aria-label': favourite ? 'Unpin favourite' : 'Pin favourite',
      'aria-pressed': favourite ? 'true' : 'false',
      text: favourite ? 'Pinned' : 'Pin'
    });
    pin.addEventListener('click', function (event) {
      event.stopPropagation();
      toggleFavourite(item.id);
    });
    var title = el('h3', { text: item.name });
    card.appendChild(el('div', { class: 'activity-copy' },
      item.visibility === 'private' ? el('span', { class: 'lock-mark', text: 'Private' }) : null,
      el('p', { class: 'activity-date', text: item.date || 'Date not set' }),
      title,
      metrics,
      pin
    ));
    card.addEventListener('click', function () { hooks.openMemory(item.id); });
    return card;
  }

  function toggleFavourite(id) {
    var repo = store();
    if (!repo || !repo.loadFavourites) return;
    var ids = repo.loadFavourites();
    var next = ids.indexOf(id) >= 0 ? ids.filter(function (row) { return row !== id; }) : ids.concat([id]);
    repo.saveFavourites(next);
    paint();
  }

  function localProfile() {
    var repo = store();
    var profile = repo && repo.loadProfile ? repo.loadProfile() : { bio: '', homeBase: '', isPrivate: false };
    var accountUser = signedIn() ? account().user() : null;
    var first = accountUser && accountUser.firstName ? accountUser.firstName : '';
    var last = accountUser && accountUser.lastName ? accountUser.lastName : '';
    var name = first && last ? (first + ' ' + last) : '';
    if (!name && repo && repo.getDisplayName) name = repo.getDisplayName();
    if (!name && accountUser) name = accountUser.displayName || '';
    return {
      name: name || 'You',
      firstName: first,
      lastName: last,
      email: accountUser && accountUser.email ? accountUser.email : '',
      bio: profile.bio,
      homeBase: profile.homeBase,
      isPrivate: profile.isPrivate,
      credentials: repo && repo.loadCredentials ? repo.loadCredentials() : []
    };
  }

  function settingsBox(show) {
    var box = document.getElementById('profile-settings');
    if (box) box.classList.toggle('hidden', !show);
  }

  function paint() {
    var host = document.getElementById('profile-screen');
    if (!host) return;
    settingsBox(screenMode === 'own' && !previewing);
    if (screenMode === 'other' && other) paintOther(host);
    else if (editing) paintEdit(host);
    else paintOwn(host);
  }

  var journeyCatalog = { treks: null, areas: null };
  var journeyOpen = '';

  function reduceMotion() {
    return !!(root.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function journeySeen() {
    try { return JSON.parse(root.localStorage.getItem('summitlog_journey_seen') || '{}'); }
    catch (err) { return {}; }
  }

  function rememberJourney(kind, id) {
    var state = journeySeen();
    state[kind] = state[kind] || {};
    state[kind][id] = true;
    try { root.localStorage.setItem('summitlog_journey_seen', JSON.stringify(state)); }
    catch (err) { /* a private window can still show the moment once */ }
  }

  function journeyCollections(peaks, treks, areas) {
    var list = [];
    if (peaks && peaks.length) {
      list.push({
        id: 'uiaa-4000',
        name: 'alpine 4000ers',
        items: peaks.map(function (peak) {
          return { id: peak.id, name: peak.name, lat: peak.lat, lng: peak.lng, photo: hooks.photoFor(peak) };
        })
      });
    }
    (treks || []).forEach(function (trek) {
      if (!trek || trek.kind === 'day' || trek.collection === false) return;
      var first = trek.lines && trek.lines[0] && trek.lines[0][0];
      var items = [{
        id: 'line-' + trek.id,
        name: trek.name,
        lat: trek.lat != null ? trek.lat : (first ? first[1] : null),
        lng: trek.lng != null ? trek.lng : (first ? first[0] : null)
      }];
      (trek.huts || []).forEach(function (hut) {
        items.push({ id: String(hut.id), name: hut.name, lat: hut.lat, lng: hut.lng });
      });
      list.push({ id: 'trek-' + trek.id, name: trek.name, items: items });
    });
    var places = (areas || []).filter(function (area) { return area && area.count > 0; });
    if (places.length) {
      list.push({
        id: 'fontainebleau',
        name: 'fontainebleau',
        items: places.map(function (area) {
          return { id: String(area.id), name: area.name, lat: area.lat, lng: area.lng };
        })
      });
    }
    return list;
  }

  function showJourneyOnMap(items) {
    var points = (items || []).filter(function (item) {
      return typeof item.lat === 'number' && typeof item.lng === 'number';
    }).map(function (item) { return [item.lat, item.lng]; });
    if (!points.length || !root.map || !root.L || typeof root.selectTab !== 'function') return;
    root.selectTab('explore');
    root.map.fitBounds(root.L.latLngBounds(points).pad(0.2), { maxZoom: 10 });
  }

  function paintJourney(slot, entries) {
    if (!slot || !root.SummitJourney) return;
    var peaks = hooks.peaks() || [];
    var result = SummitJourney.evaluate(entries, { peaks: peaks, treks: journeyCatalog.treks || [] });
    var seen = journeySeen();
    var nowLabel = result.title ? result.title.name : 'not yet';
    var ladder = el('div', { class: 'journey-ladder', role: 'list' });
    var detail = el('p', { class: 'journey-detail', hidden: 'hidden' });
    var heights = [58, 74, 66, 86, 96];
    result.titles.forEach(function (title, index) {
      var fresh = title.earned && !(seen.titles && seen.titles[title.id]);
      var classes = 'journey-bar';
      if (title.earned) classes += ' is-earned';
      if (title.current) classes += ' is-now';
      if (!title.earned) classes += ' is-ahead';
      if (fresh && !reduceMotion()) classes += ' is-rising';
      var button = el('button', {
        class: classes,
        type: 'button',
        role: 'listitem',
        style: '--h:' + heights[index] + '%',
        'aria-label': title.num + ' ' + title.name
      },
        el('span', { class: 'journey-fill', 'aria-hidden': 'true' }),
        el('span', { class: 'journey-num', text: title.num })
      );
      button.addEventListener('click', function () {
        detail.hidden = false;
        detail.textContent = title.name + '. ' + title.about + ' ' + title.earns;
      });
      ladder.appendChild(button);
      if (fresh) rememberJourney('titles', title.id);
    });
    var memory = SummitJourney.onThisDay(entries, new Date());
    var memoryCard = memory ? el('article', { class: 'journey-memory' },
      el('p', { class: 'journey-kicker', text: 'on this day' }),
      el('p', { class: 'journey-memory-name', text: memory.name }),
      el('p', { class: 'muted', text: memory.year })
    ) : null;
    var grid = el('div', { class: 'journey-grid' });
    var openBox = el('div', { class: 'journey-open' });
    function drawCollections(collections) {
      grid.replaceChildren.apply(grid, collections.map(function (collection) {
        var filled = SummitJourney.filledIds(entries, collection.items);
        var complete = collection.items.length && filled.length === collection.items.length;
        var fresh = complete && !(seen.collections && seen.collections[collection.id]);
        var pct = collection.items.length ? Math.round(filled.length / collection.items.length * 100) : 0;
        var button = el('button', {
          class: 'journey-collection' + (fresh && !reduceMotion() ? ' is-rising' : ''),
          type: 'button'
        },
          el('span', { class: 'journey-ring', style: '--p:' + pct, 'aria-hidden': 'true' }),
          el('span', { class: 'journey-collection-name', text: collection.name }),
          el('span', { class: 'muted', text: filled.length + ' of ' + collection.items.length })
        );
        button.addEventListener('click', function () {
          journeyOpen = collection.id;
          drawOpen(collection);
        });
        if (fresh) rememberJourney('collections', collection.id);
        return button;
      }));
      if (journeyOpen) {
        collections.forEach(function (collection) {
          if (collection.id === journeyOpen) drawOpen(collection);
        });
      }
    }
    function drawOpen(collection) {
      var filled = {};
      SummitJourney.filledIds(entries, collection.items).forEach(function (id) { filled[id] = true; });
      var tiles = collection.items.map(function (item) {
        var on = !!filled[item.id];
        var photo = on && item.photo && item.photo.thumb ? el('img', { alt: '', src: item.photo.thumb }) : null;
        return el('div', { class: 'journey-tile' + (on ? ' is-logged' : '') },
          photo,
          el('span', { text: item.name })
        );
      });
      var mapButton = el('button', { class: 'secondary', type: 'button', text: 'Show on map' });
      mapButton.addEventListener('click', function () { showJourneyOnMap(collection.items); });
      var close = el('button', { class: 'secondary', type: 'button', text: 'Close' });
      close.addEventListener('click', function () {
        journeyOpen = '';
        openBox.replaceChildren();
      });
      openBox.replaceChildren(
        el('div', { class: 'journey-open-bar' },
          el('h3', { text: collection.name }),
          close
        ),
        el('div', { class: 'journey-tiles' }, tiles),
        mapButton
      );
    }
    slot.replaceChildren(
      el('section', { class: 'journey', id: 'journey' },
        el('p', { class: 'journey-kicker', text: 'your path' }),
        el('h3', { class: 'screen-title', text: 'journey' }),
        memoryCard,
        el('p', { class: 'journey-now' },
          el('span', { text: result.title ? 'you are' : 'next' }),
          el('strong', { text: result.title ? nowLabel : (result.next ? result.next.name : '') })
        ),
        result.hint ? el('p', { class: 'journey-hint', text: result.hint }) : null,
        ladder,
        detail,
        el('h3', { class: 'journey-sub', text: 'collections' }),
        grid,
        openBox
      )
    );
    var collections = journeyCollections(peaks, journeyCatalog.treks || [], journeyCatalog.areas || []);
    drawCollections(collections);
    if (!peaks.length) {
      root.setTimeout(function () {
        if (!slot.isConnected) return;
        var later = hooks.peaks() || [];
        if (!later.length) return;
        drawCollections(journeyCollections(later, journeyCatalog.treks || [], journeyCatalog.areas || []));
      }, 700);
    }
    if (journeyCatalog.treks && journeyCatalog.areas) return;
    Promise.all([
      journeyCatalog.treks ? Promise.resolve({ treks: journeyCatalog.treks }) : fetch('data/hikes/catalog.json').then(function (response) { return response.json(); }),
      journeyCatalog.areas ? Promise.resolve(journeyCatalog.areas) : fetch('data/climbing/index.json').then(function (response) { return response.json(); }).then(function (doc) { return doc.areas || []; })
    ]).then(function (docs) {
      journeyCatalog.treks = docs[0].treks || journeyCatalog.treks || [];
      journeyCatalog.areas = docs[1] || [];
      if (!slot.isConnected) return;
      drawCollections(journeyCollections(peaks, journeyCatalog.treks, journeyCatalog.areas));
    }).catch(function () {});
  }

  function paintOwn(host) {
    var me = localProfile();
    var items = doneItems();
    var visible = previewing ? items.filter(function (item) { return item.visibility !== 'private'; }) : items;
    var creds = (previewing ? publicCredentials(me.credentials.concat(serverVerified)) : me.credentials.concat(serverVerified));
    var stats = counts(visible, hooks.peaks());
    var favs = store() && store().loadFavourites ? store().loadFavourites() : [];
    paintAvatarButtons(me.name);
    var chips = creds.map(function (row) {
      var type = byCode(row.code);
      return chipButton({ code: row.code, status: row.status, label: type ? type.label : row.code, detail: type ? type.detail : '', reviewedAt: row.reviewedAt });
    }).concat(factChips(stats).map(chipButton));
    var gallery = el('div', { class: 'gallery-row', id: 'profile-gallery' });
    var activities = visible.slice(0, 12).map(function (item) {
      return activityCard(item, favs.indexOf(item.id) >= 0);
    });
    var edit = el('button', { class: 'primary', type: 'button', id: 'edit-profile', text: previewing ? 'Back to your view' : 'Edit profile' });
    edit.addEventListener('click', function () {
      if (previewing) { previewing = false; paint(); return; }
      editing = true;
      paint();
    });
    var preview = el('button', { class: 'secondary', type: 'button', text: 'Preview as others see it' });
    preview.addEventListener('click', function () { previewing = true; paint(); });
    var sign = null;
    if (!signedIn()) {
      sign = el('button', { class: 'primary btn-block', type: 'button', id: 'profile-sign-in', text: 'Sign in to sync & find partners' });
      sign.addEventListener('click', function () { hooks.signIn(); });
    }
    var pieces = [
      sign ? el('div', { class: 'card sign-in-prompt' },
        el('p', { text: 'This profile is on this device. Sign in when you want the same log and partner requests on your account.' }),
        sign
      ) : null,
      previewing ? el('p', { class: 'preview-banner', text: 'This is what other people can see. Private plans, notes, and certificates stay hidden.' }) : null,
      el('article', { class: 'card profile-head-card profile-head-center' },
        photoNode(me.name, ownAvatarUrl()),
        previewing ? null : changePhotoControl(),
        el('h2', { class: 'profile-name', text: me.name }),
        !previewing && me.email ? el('p', { class: 'profile-email', text: me.email }) : null,
        me.bio && !(previewing && me.isPrivate) ? el('p', { text: me.bio }) : null,
        me.homeBase && !(previewing && me.isPrivate) ? el('p', { class: 'profile-home', text: me.homeBase }) : null,
        me.isPrivate ? el('p', { class: 'lock-mark', text: 'Private profile' }) : null,
        el('div', { class: 'profile-actions' }, edit, previewing ? null : preview)
      ),
      (function () {
        var slot = el('div', { id: 'journey-slot' });
        slot._entries = visible;
        return slot;
      })(),
      el('section', { class: 'card' },
        el('h3', { text: 'Credentials' }),
        el('p', { class: 'muted small', text: 'An outline chip is self-declared. A green chip was checked by review. You cannot verify your own.' }),
        el('div', { class: 'chip-row' }, chips.length ? chips : [el('p', { class: 'muted', text: 'No credentials yet.' })])
      ),
      el('div', { class: 'stat-row' },
        statTile(String(stats.summits), 'Summits', hooks.openStats),
        statTile(stats.gain == null ? '—' : String(stats.gain), 'Elevation gained', hooks.openStats),
        statTile(stats.four + '/82', '4000ers', hooks.openStats)
      ),
      el('section', { class: 'card' },
        el('div', { class: 'section-head' },
          el('h3', { text: 'Gallery' }),
          (function () {
            var all = el('button', { class: 'secondary', type: 'button', text: 'View all' });
            all.addEventListener('click', hooks.openLogbook);
            return all;
          })()
        ),
        gallery
      ),
      el('section', null,
        el('h3', { class: 'profile-section-title', text: 'Activity' }),
        activities.length ? activities : [el('p', { class: 'muted', text: 'No logged activity yet.' })]
      ),
      signedIn() && account().user().admin && !previewing ? adminSlot() : null
    ];
    host.replaceChildren.apply(host, pieces.filter(Boolean));
    var journeySlot = host.querySelector('#journey-slot');
    if (journeySlot) paintJourney(journeySlot, visible);
    fillGallery(visible);
    loadAvatarInto(host.querySelector('.profile-photo'));
  }

  function adminSlot() {
    var box = el('section', { class: 'card', id: 'admin-review' },
      el('h3', { text: 'Review credentials' }),
      el('p', { class: 'muted small', text: 'Only an admin can mark a chip verified. Proof files are not public.' }),
      el('div', { id: 'admin-list' }, el('p', { class: 'muted', text: 'Loading requests…' }))
    );
    loadAdmin(box.querySelector('#admin-list'));
    return box;
  }

  function loadAdmin(list) {
    var db = account().client();
    db.from('profile_credentials').select('id, profile_id, code, status').eq('status', 'pending').then(function (result) {
      if (!list.isConnected) return;
      if (result.error || !result.data || !result.data.length) {
        list.replaceChildren(el('p', { class: 'muted', text: result.error ? 'Review is not available yet.' : 'Nothing waiting.' }));
        return;
      }
      list.replaceChildren.apply(list, result.data.map(function (row) {
        var type = byCode(row.code);
        var yes = el('button', { class: 'primary', type: 'button', text: 'Mark verified' });
        var no = el('button', { class: 'secondary', type: 'button', text: 'Decline' });
        yes.addEventListener('click', function () { decide(row.id, 'verified', list); });
        no.addEventListener('click', function () { decide(row.id, 'rejected', list); });
        return el('div', { class: 'admin-row' },
          el('p', { text: (type ? type.label : row.code) }),
          el('div', { class: 'partner-actions' }, yes, no)
        );
      }));
    }).catch(function () {
      if (list.isConnected) list.replaceChildren(el('p', { class: 'muted', text: 'Review is not available yet.' }));
    });
  }

  function decide(id, decision, list) {
    account().client().rpc('review_credential', { credential_id: id, decision: decision }).then(function (result) {
      if (result.error) return;
      loadAdmin(list);
    });
  }

  function fillGallery(items) {
    var row = document.getElementById('profile-gallery');
    var photos = root.SummitPhotos;
    if (!row || !photos || !photos.list) return;
    var jobs = items.slice(0, 12).map(function (item) { return photos.list(item.id); });
    Promise.all(jobs).then(function (groups) {
      if (!row.isConnected) return;
      var thumbs = [];
      groups.forEach(function (list) {
        if (list && list[0] && list[0].blob && thumbs.length < 8) thumbs.push(list[0].blob);
      });
      if (!thumbs.length) {
        row.replaceChildren(el('p', { class: 'muted', text: 'Photos from the logbook show up here.' }));
        return;
      }
      row.replaceChildren.apply(row, thumbs.map(function (blob) {
        var img = el('img', { class: 'gallery-shot', alt: 'Logbook photo' });
        img.src = URL.createObjectURL(blob);
        return img;
      }));
    }).catch(function () {});
  }

  function loadAvatarInto(node) {
    var photos = root.SummitPhotos;
    if (!node || !photos || !photos.getAvatar || node.tagName === 'IMG') return;
    photos.getAvatar().then(function (row) {
      if (!row || !row.blob || !node.isConnected) return;
      var img = el('img', { class: 'profile-photo', alt: '' });
      img.src = URL.createObjectURL(row.blob);
      node.replaceWith(img);
    }).catch(function () {});
  }

  function paintEdit(host) {
    var me = localProfile();
    var stored = me.name === 'You' ? '' : me.name;
    var parts = String(stored || '').trim().split(/\s+/).filter(Boolean);
    var nameFirst = el('input', { id: 'profile-first', type: 'text', maxlength: '40', 'aria-label': 'First name', required: 'required' });
    var nameLast = el('input', { id: 'profile-last', type: 'text', maxlength: '40', 'aria-label': 'Last name', required: 'required' });
    nameFirst.value = me.firstName || (parts[0] || '');
    nameLast.value = me.lastName || (parts.length > 1 ? parts.slice(1).join(' ') : '');
    var bio = el('textarea', { id: 'profile-bio', rows: '3', maxlength: '280', 'aria-label': 'Short bio' });
    bio.value = me.bio;
    var home = el('input', { id: 'profile-home', type: 'text', maxlength: '80', 'aria-label': 'Home base' });
    home.value = me.homeBase;
    var priv = el('input', { id: 'profile-private', type: 'checkbox' });
    priv.checked = me.isPrivate;
    var file = el('input', { id: 'profile-photo', type: 'file', accept: 'image/*', 'aria-label': 'Profile photo' });
    var preview = photoNode(me.name, null);
    file.addEventListener('change', function () {
      var chosen = file.files && file.files[0];
      if (!chosen) return;
      cropSquare(chosen).then(function (blob) {
        pendingPhoto = URL.createObjectURL(blob);
        pendingPhotoBlob = blob;
        var img = el('img', { class: 'profile-photo', alt: '' });
        img.src = pendingPhoto;
        var current = host.querySelector('.profile-photo');
        if (current) current.replaceWith(img);
      }).catch(function () {});
    });
    var save = el('button', { class: 'primary', type: 'button', id: 'profile-save', text: 'Save profile' });
    var cancel = el('button', { class: 'secondary', type: 'button', text: 'Cancel' });
    save.addEventListener('click', saveEdit);
    cancel.addEventListener('click', function () { editing = false; pendingPhoto = null; paint(); });
    var credEditors = CATALOG.map(function (type) {
      var current = null;
      me.credentials.forEach(function (row) { if (row.code === type.code) current = row; });
      var box = el('input', { type: 'checkbox', 'data-cred': type.code });
      box.checked = !!current && current.status !== 'rejected';
      var proof = el('input', { type: 'file', accept: 'image/*,.pdf', 'aria-label': 'Proof for ' + type.label, 'data-proof': type.code });
      proof.addEventListener('change', function () {
        if (proof.files && proof.files[0]) proofFiles[type.code] = proof.files[0];
      });
      return el('div', { class: 'cred-edit' },
        el('label', { class: 'check-row' }, box, el('span', { text: type.label })),
        el('p', { class: 'muted small', text: current && current.status === 'pending' ? 'Pending review' : 'Self-declared until a reviewer checks a certificate.' }),
        proof
      );
    });
    host.replaceChildren(el('article', { class: 'card profile-head-card' },
      preview,
      el('h2', { class: 'profile-name', text: 'Edit profile' }),
      el('label', { class: 'field-label', for: 'profile-first', text: 'First name' }),
      nameFirst,
      el('label', { class: 'field-label', for: 'profile-last', text: 'Last name' }),
      nameLast,
      el('p', { id: 'profile-edit-status', class: 'muted small', text: 'Both names are required. Other people see the name, not your email.' }),
      el('label', { class: 'field-label', for: 'profile-bio', text: 'Short bio' }),
      bio,
      el('label', { class: 'field-label', for: 'profile-home', text: 'Home base' }),
      home,
      el('p', { class: 'muted small', text: 'A place name only, such as Chamonix. Exact location is never stored.' }),
      el('label', { class: 'field-label', text: 'Photo' }),
      file,
      el('p', { class: 'muted small', text: 'The center of the photo is kept as a square.' }),
      el('label', { class: 'check-row' }, priv, el('span', { text: 'Private profile' })),
      el('h3', { text: 'Credentials' }),
      credEditors,
      el('div', { class: 'profile-actions' }, save, cancel)
    ));
    loadAvatarInto(preview);
  }

  var pendingPhotoBlob = null;

  function cropSquare(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var side = Math.min(img.width, img.height);
        var canvas = document.createElement('canvas');
        var size = Math.min(512, side);
        canvas.width = size;
        canvas.height = size;
        canvas.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
        URL.revokeObjectURL(url);
        canvas.toBlob(function (blob) { blob ? resolve(blob) : reject(new Error('photo')); }, 'image/jpeg', 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('photo')); };
      img.src = url;
    });
  }

  function saveEdit() {
    var repo = store();
    var first = document.getElementById('profile-first').value.trim().slice(0, 40);
    var last = document.getElementById('profile-last').value.trim().slice(0, 40);
    var editStatus = document.getElementById('profile-edit-status');
    if (!first || !last) {
      if (editStatus) editStatus.textContent = 'Enter both your first name and your last name.';
      return;
    }
    var name = (first + ' ' + last).slice(0, 80);
    var bio = document.getElementById('profile-bio').value.trim().slice(0, 280);
    var home = document.getElementById('profile-home').value.trim().slice(0, 80);
    var isPrivate = document.getElementById('profile-private').checked;
    if (name && repo.setDisplayName) repo.setDisplayName(name);
    if (repo.saveProfile) repo.saveProfile({ bio: bio, homeBase: home, isPrivate: isPrivate });
    var next = [];
    CATALOG.forEach(function (type) {
      var box = document.querySelector('[data-cred="' + type.code + '"]');
      if (!box || !box.checked) return;
      var status = proofFiles[type.code] ? 'pending' : 'self_declared';
      var assigned = assignCredential(next, type.code, status);
      if (assigned.ok) next = assigned.items;
    });
    if (repo.saveCredentials) repo.saveCredentials(next);
    var photoDone = pendingPhotoBlob && root.SummitPhotos && root.SummitPhotos.setAvatar
      ? root.SummitPhotos.setAvatar(pendingPhotoBlob) : Promise.resolve();
    var namesSaved = signedIn() && account().saveNames ? account().saveNames(first, last) : Promise.resolve({ ok: true });
    photoDone.then(function () { return namesSaved; }).then(function () { return pushRemote(first, last, bio, home, isPrivate, next); }).then(function (remote) {
      if (remote && remote.ok === false) {
        if (editStatus) editStatus.textContent = remote.message || 'The photo could not be saved.';
        paint();
        return;
      }
      editing = false;
      pendingPhotoBlob = null;
      proofFiles = {};
      if (signedIn() && root.SummitChat && SummitChat.forgetAvatar) SummitChat.forgetAvatar(account().user().id);
      paint();
      paintAvatarButtons(name || 'You');
    }).catch(function (err) {
      if (editStatus) editStatus.textContent = (err && err.message) || 'The profile could not be saved.';
      paint();
    });
  }

  function pushRemote(first, last, bio, home, isPrivate, creds) {
    if (!signedIn()) return Promise.resolve();
    var db = account().client();
    var id = account().user().id;
    var detail = db.from('profile_details').upsert({
      profile_id: id,
      bio: bio,
      home_base: home,
      is_private: isPrivate,
      updated_at: new Date().toISOString()
    }, { onConflict: 'profile_id' });
    var area = isPrivate ? '' : home;
    var display = (String(first || '').trim() + ' ' + String(last || '').trim()).slice(0, 80);
    var named = db.from('profiles').update({
      first_name: first,
      last_name: last,
      display_name: display || account().user().displayName || '',
      region_label: area,
      updated_at: new Date().toISOString()
    }).eq('id', id).then(function (result) {
      if (!result.error) return result;
      return db.from('profiles').update({
        display_name: display || account().user().displayName || '',
        region_label: area,
        updated_at: new Date().toISOString()
      }).eq('id', id);
    });
    return Promise.all([detail, named]).then(function () {
      return Promise.all(creds.map(function (row) {
        return db.from('profile_credentials').upsert({
          profile_id: id,
          code: row.code,
          status: row.status === 'pending' ? 'pending' : 'self_declared'
        }, { onConflict: 'profile_id,code' }).then(function (result) {
          var file = proofFiles[row.code];
          if (!file || result.error) return null;
          var path = id + '/' + row.code;
          return db.storage.from('credential-proofs').upload(path, file, { upsert: true }).then(function (upload) {
            if (upload.error) return null;
            return db.from('profile_credentials').select('id').eq('profile_id', id).eq('code', row.code).maybeSingle().then(function (found) {
              if (!found.data) return null;
              return db.from('credential_proofs').upsert({
                credential_id: found.data.id,
                owner_id: id,
                path: path
              }, { onConflict: 'credential_id' });
            });
          });
        });
      }));
    }).then(function () {
      if (!pendingPhotoBlob) return { ok: true };
      return uploadAvatar(id, pendingPhotoBlob);
    }).catch(function (err) {
      return { ok: false, message: (err && err.message) || 'The profile could not be saved.' };
    });
  }

  function saveAvatarPath(db, id, path) {
    function write() {
      return db.from('profiles').update({
        avatar_path: path,
        updated_at: new Date().toISOString()
      }).eq('id', id);
    }
    return write().then(function (saved) {
      if (!saved.error) return { ok: true, path: path };
      return write().then(function (again) {
        if (!again.error) return { ok: true, path: path };
        return { ok: false, message: again.error.message || 'The photo uploaded, but the profile did not save it.' };
      });
    });
  }

  function uploadAvatar(id, blob) {
    var db = account().client();
    var path = id + '/avatar-' + Date.now() + '.jpg';
    return db.storage.from('avatars').upload(path, blob, { upsert: false, contentType: 'image/jpeg' }).then(function (upload) {
      if (upload.error) return { ok: false, message: upload.error.message || 'The photo could not be uploaded.' };
      return saveAvatarPath(db, id, path).then(function (saved) {
        if (saved.ok && root.SummitChat && SummitChat.rememberAvatar) SummitChat.rememberAvatar(id, path);
        return saved;
      });
    }, function (err) {
      return { ok: false, message: (err && err.message) || 'The photo could not be uploaded.' };
    });
  }

  function paintOther(host) {
    var person = other || { name: 'Climber', bio: '', homeBase: '', credentials: [], plans: [], together: [] };
    var back = el('button', { class: 'secondary', type: 'button', text: 'Back' });
    back.addEventListener('click', function () {
      var returnToMessages = other && other.fromMessages;
      screenMode = 'own';
      other = null;
      if (returnToMessages && root.SummitChat && root.SummitChat.openInbox) {
        root.SummitChat.openInbox();
        return;
      }
      paint();
    });
    var partnerState = root.SummitConnections && person.id ? root.SummitConnections.stateFor(person.id) : 'none';
    var climb = el('button', { class: 'primary', type: 'button', text: 'Request a climb' });
    var message = el('button', { class: 'secondary', type: 'button', text: 'Message' });
    var addLabel = partnerState === 'accepted' ? 'Remove partner' : partnerState === 'requested' ? 'Requested' : 'Add partner';
    var addPartner = el('button', { class: partnerState === 'none' ? 'primary' : 'secondary', type: 'button', text: addLabel });
    if (partnerState === 'requested') addPartner.disabled = true;
    message.addEventListener('click', function () {
      if (!root.SummitChat || !person.id) { hooks.signIn(); return; }
      var open = root.SummitChat.openOrCreateWith || root.SummitChat.openWithUser;
      open.call(root.SummitChat, person.id).then(function (opened) {
        if (opened || partnerState !== 'accepted') return;
      });
    });
    addPartner.addEventListener('click', function () {
      if (!root.SummitConnections || !person.id) { hooks.signIn(); return; }
      if (partnerState === 'accepted') {
        root.SummitConnections.remove(person.id).then(function () { paint(); });
        return;
      }
      if (partnerState !== 'none') return;
      root.SummitConnections.request({ id: person.id, name: person.name }).then(function () { paint(); });
    });
    climb.addEventListener('click', function () {
      if (!root.SummitChat || !root.SummitChat.openClimbSheet) return;
      root.SummitChat.openClimbSheet({ id: person.id, userId: person.id, name: person.name });
    });
    var chips = publicCredentials(person.credentials).map(function (row) {
      var type = byCode(row.code);
      return chipButton({ code: row.code, status: row.status, label: type ? type.label : row.code, detail: type ? type.detail : '', reviewedAt: row.reviewedAt });
    });
    host.replaceChildren(
      back,
      el('article', { class: 'card profile-head-card profile-head-center' },
        photoNode(person.name, person.avatarUrl || ''),
        el('h2', { class: 'profile-name', text: person.name }),
        el('p', { class: 'journey-chip-row', id: 'other-journey' }),
        person.privateProfile ? el('p', { class: 'lock-mark', text: 'Private profile' }) : null,
        !person.privateProfile && person.bio ? el('p', { text: person.bio }) : null,
        !person.privateProfile && person.homeBase ? el('p', { class: 'profile-home', text: person.homeBase }) : null,
        el('div', { class: 'profile-actions' }, message, climb, addPartner)
      ),
      el('section', { class: 'card' },
        el('h3', { text: 'Credentials' }),
        el('div', { class: 'chip-row' }, chips.length ? chips : el('p', { class: 'muted', text: 'No shared credentials.' }))
      ),
      el('section', { class: 'card' },
        el('h3', { text: 'Climbed together' }),
        person.together && person.together.length
          ? person.together.map(function (trip) { return el('p', { text: trip }); })
          : el('p', { class: 'muted', text: 'No shared trips in your log.' })
      ),
      el('section', { class: 'card' },
        el('h3', { text: 'Upcoming' }),
        person.plans && person.plans.length
          ? person.plans.map(function (plan) { return el('p', { text: plan }); })
          : el('p', { class: 'muted', text: 'No shared objectives.' })
      )
    );
  }

  function reload() {
    pendingPhoto = null;
    pendingPhotoBlob = null;
    editing = false;
    if (screenMode === 'own') paint();
  }

  function openOwn() {
    screenMode = 'own';
    editing = false;
    previewing = false;
    other = null;
    paint();
    if (signedIn()) pullOwn();
  }

  function pullOwn() {
    var db = account().client();
    var id = account().user().id;
    db.from('profiles').select('avatar_path').eq('id', id).maybeSingle().then(function (result) {
      if (result.error || !result.data) return;
      var path = result.data.avatar_path || '';
      if (path) {
        if (root.SummitChat && SummitChat.rememberAvatar) SummitChat.rememberAvatar(id, path);
        if (screenMode === 'own' && !editing) paint();
        paintAvatarButtons(localProfile().name);
        return;
      }
      var photos = root.SummitPhotos;
      if (!photos || !photos.getAvatar) return;
      photos.getAvatar().then(function (row) {
        if (!row || !row.blob) return;
        return uploadAvatar(id, row.blob);
      }).then(function (saved) {
        if (saved && saved.ok === false) return;
        if (screenMode === 'own' && !editing) paint();
        paintAvatarButtons(localProfile().name);
      }).catch(function () {});
    }).catch(function () {});
    db.from('profile_details').select('bio, home_base, is_private').eq('profile_id', id).maybeSingle().then(function (result) {
      if (result.error || !result.data || !store()) return;
      store().saveProfile({
        bio: result.data.bio || '',
        homeBase: result.data.home_base || '',
        isPrivate: result.data.is_private === true
      });
      if (screenMode === 'own' && !editing) paint();
    }).catch(function () {});
    db.from('profile_credentials').select('code, status, reviewed_at').eq('profile_id', id).then(function (result) {
      if (result.error || !result.data || !store()) return;
      serverVerified = result.data.filter(function (row) { return row.status === 'verified'; }).map(function (row) {
        return { code: row.code, status: 'verified', reviewedAt: row.reviewed_at };
      });
      store().saveCredentials(result.data.filter(function (row) { return row.status !== 'verified'; }).map(function (row) {
        return { code: row.code, status: row.status, declaredAt: '' };
      }));
      if (screenMode === 'own' && !editing) paint();
    }).catch(function () {});
  }

  function openOther(person) {
    screenMode = 'other';
    editing = false;
    other = {
      id: person.userId,
      name: person.name || 'Climber',
      avatarUrl: person.avatarUrl || '',
      fromMessages: person.fromMessages === true,
      bio: '',
      homeBase: person.level && person.level.indexOf('Near ') === 0 ? person.level.slice(5) : '',
      credentials: [],
      plans: [],
      together: togetherWith(person.name),
      privateProfile: false
    };
    paint();
    if (!signedIn() || !person.userId) return;
    var db = account().client();
    db.from('profiles').select('display_name, first_name, last_name, avatar_path').eq('id', person.userId).maybeSingle().then(function (result) {
      if (result.error) {
        return db.from('profiles').select('display_name, first_name, last_name').eq('id', person.userId).maybeSingle();
      }
      return result;
    }).then(function (result) {
      if (!other || other.id !== person.userId || !result || !result.data) return;
      var row = result.data;
      var full = (row.first_name && row.last_name) ? (row.first_name + ' ' + row.last_name) : (row.display_name || '');
      if (full) other.name = full;
      if (row.avatar_path) other.avatarUrl = publicAvatar(row.avatar_path);
      paint();
    }).catch(function () {});
    db.from('profile_details').select('bio, home_base, is_private').eq('profile_id', person.userId).maybeSingle().then(function (result) {
      if (!other || other.id !== person.userId) return;
      if (result.data) {
        other.bio = result.data.bio || '';
        other.homeBase = result.data.home_base || other.homeBase;
        other.privateProfile = result.data.is_private === true;
        if (other.privateProfile) {
          other.bio = '';
          other.homeBase = '';
        }
      }
      paint();
    }).catch(function () {});
    db.from('profile_credentials').select('code, status, reviewed_at').eq('profile_id', person.userId).then(function (result) {
      if (!other || result.error) return;
      other.credentials = (result.data || []).filter(function (row) {
        return row.status === 'self_declared' || row.status === 'verified';
      });
      paint();
    }).catch(function () {});
    db.from('plan_shares').select('name, kind, elevation, route_grade, status, visibility').eq('owner_id', person.userId).eq('visibility', 'community').then(function (result) {
      var row = document.getElementById('other-journey');
      if (!row || !other || other.id !== person.userId || !root.SummitJourney) return;
      if (result.error || !result.data) return;
      var evaluated = SummitJourney.evaluate(SummitJourney.fromShared(result.data), {
        peaks: hooks.peaks(),
        treks: journeyCatalog.treks || []
      });
      row.replaceChildren();
      if (evaluated.title) row.appendChild(el('span', { class: 'journey-chip', text: evaluated.title.name }));
    }).catch(function () {});
    db.from('plan_shares').select('id, name, route_name, timeframe, fixed_date, stage, visibility').eq('owner_id', person.userId).eq('status', 'planned').then(function (result) {
      if (!other || result.error) return;
      other.planRows = (result.data || []).filter(function (row) {
        return row.visibility === 'community' || row.visibility === 'people';
      });
      other.plans = other.planRows.map(function (row) {
        return [row.name, row.route_name, row.fixed_date || row.timeframe, row.stage].filter(Boolean).join(' · ');
      });
      paint();
    }).catch(function () {});
  }

  function togetherWith(name) {
    var key = fold(name);
    if (!key) return [];
    return doneItems().filter(function (item) {
      return fold(item.partnersWith).indexOf(key) >= 0;
    }).map(function (item) { return item.name + (item.date ? ' · ' + item.date : ''); });
  }

  function bind(next) { hooks = Object.assign(hooks, next || {}); }

  function openFromAvatar() {
    if (root.selectTab) root.selectTab('profile');
    else openOwn();
  }

  return {
    CATALOG: CATALOG,
    counts: counts,
    publicCredentials: publicCredentials,
    assignCredential: assignCredential,
    factChips: factChips,
    bind: bind,
    openOwn: openOwn,
    reload: reload,
    openOther: openOther,
    openFromAvatar: openFromAvatar
  };
});
