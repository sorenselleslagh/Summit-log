// Floating Discover guide. The fixed bottom sheet stays off.
(function (root) {
  'use strict';

  var pos = { edge: 'right', y: 0.58 };
  var drag = null;
  var moved = false;
  var path = ['intent'];
  var choice = { intent: '', region: '', style: '', areaId: 0, trekId: 0 };
  var catalog = null;
  var hikes = null;
  var routes = null;
  var panelDrag = null;

  function byId(id) { return document.getElementById(id); }
  function fold(value) {
    return root.SummitPartners ? SummitPartners.fold(value) : String(value || '').toLowerCase();
  }

  function loadPos() {
    var saved = root.SummitLogStorage && SummitLogStorage.loadDiscover && SummitLogStorage.loadDiscover();
    if (saved) pos = saved;
  }

  function savePos() {
    if (root.SummitLogStorage && SummitLogStorage.saveDiscover) SummitLogStorage.saveDiscover(pos);
  }

  function limits() {
    var frame = byId('map-frame');
    if (!frame) return null;
    var rect = frame.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 40) return null;
    var pills = document.querySelector('.map-pills');
    var top = 148;
    if (pills) top = Math.max(120, pills.getBoundingClientRect().bottom - rect.top + 10);
    var bottomGap = 196;
    return { rect: rect, top: top, bottom: rect.height - bottomGap - 56, size: 56, pad: 12 };
  }

  function place() {
    var bubble = byId('discover-bubble');
    var box = limits();
    if (!bubble || !box) return;
    var y = box.top + pos.y * Math.max(1, box.bottom - box.top);
    y = Math.max(box.top, Math.min(box.bottom, y));
    var x = pos.edge === 'left' ? box.pad : box.rect.width - box.size - box.pad;
    bubble.style.left = x + 'px';
    bubble.style.top = y + 'px';
    placeHint();
  }

  function hintSeen() {
    var store = root.SummitLogStorage;
    return !!(store && store.discoverHintSeen && store.discoverHintSeen());
  }

  function dismissHint() {
    var store = root.SummitLogStorage;
    if (store && store.dismissDiscoverHint) store.dismissDiscoverHint();
    var bubble = byId('discover-bubble');
    var nudge = byId('discover-nudge');
    if (bubble) bubble.classList.remove('needs-hint');
    if (nudge) nudge.hidden = true;
  }

  function placeHint() {
    var nudge = byId('discover-nudge');
    var bubble = byId('discover-bubble');
    var frame = byId('map-frame');
    if (!nudge || !bubble || !frame) return;
    if (hintSeen()) {
      nudge.hidden = true;
      if (bubble) bubble.classList.remove('needs-hint');
      return;
    }
    var box = bubble.getBoundingClientRect();
    var host = frame.getBoundingClientRect();
    var left = pos.edge === 'left' ? (box.right - host.left + 10) : (box.left - host.left - 178);
    nudge.hidden = false;
    nudge.style.left = Math.max(8, Math.min(host.width - 190, left)) + 'px';
    nudge.style.top = (box.top - host.top + 6) + 'px';
  }

  function snap(clientX, clientY) {
    var box = limits();
    if (!box) return;
    var frame = byId('map-frame').getBoundingClientRect();
    var localX = clientX - frame.left;
    var localY = clientY - frame.top - box.size / 2;
    pos.edge = localX < frame.width / 2 ? 'left' : 'right';
    var span = Math.max(1, box.bottom - box.top);
    pos.y = Math.max(0, Math.min(1, (localY - box.top) / span));
    var bubble = byId('discover-bubble');
    if (bubble) bubble.classList.add('is-snapping');
    place();
    savePos();
    root.setTimeout(function () { if (bubble) bubble.classList.remove('is-snapping'); }, 200);
  }

  var focusStep = '';

  function step() { return focusStep || path[path.length - 1]; }

  function push(name) { focusStep = ''; path.push(name); render(); }

  function goBack() {
    if (focusStep) {
      focusStep = '';
      render();
      return;
    }
    if (path.length > 1) path.pop();
    render();
  }

  function reset() {
    focusStep = '';
    path = ['intent'];
    choice = { intent: '', region: '', style: '', areaId: 0, trekId: 0, day: '', experience: '', when: 0, near: false, nearNote: '', here: null };
    if (root.SummitLayers) {
      SummitLayers.setActivity('all');
      SummitLayers.setClimbKind('all');
      SummitLayers.setGrade('', '');
    }
    var min = byId('grade-min');
    var max = byId('grade-max');
    if (min) min.value = '';
    if (max) max.value = '';
    if (typeof root.syncActivityPills === 'function') root.syncActivityPills();
    if (typeof root.setMapSearch === 'function') root.setMapSearch('', false);
    else {
      var query = byId('map-query');
      if (query) query.value = '';
      var list = byId('map-suggestions');
      if (list) list.replaceChildren();
    }
    root.discoverPeakIds = null;
    if (typeof root.updateMapMarkers === 'function') root.updateMapMarkers();
    render();
  }

  function aimAtBubble(panel) {
    var bubble = byId('discover-bubble');
    if (!panel || !bubble) return;
    panel.style.transform = 'none';
    var panelBox = panel.getBoundingClientRect();
    panel.style.transform = '';
    var bubbleBox = bubble.getBoundingClientRect();
    if (!panelBox.width || !bubbleBox.width) return;
    var ox = bubbleBox.left + bubbleBox.width / 2 - panelBox.left;
    var oy = bubbleBox.top + bubbleBox.height / 2 - panelBox.top;
    panel.style.transformOrigin = ox + 'px ' + oy + 'px';
  }

  function closePanel() {
    var panel = byId('discover-panel');
    var bubble = byId('discover-bubble');
    focusStep = '';
    if (bubble) bubble.classList.remove('is-open');
    if (!panel || panel.hidden) return;
    aimAtBubble(panel);
    panel.classList.remove('is-open');
    var token = {};
    panel._closeToken = token;
    root.setTimeout(function () {
      if (panel._closeToken !== token) return;
      panel.hidden = true;
    }, prefersReduced() ? 0 : 230);
  }

  function openPanel() {
    var panel = byId('discover-panel');
    var bubble = byId('discover-bubble');
    if (!panel) return;
    dismissHint();
    panel._closeToken = {};
    panel.hidden = false;
    if (bubble) bubble.classList.add('is-open');
    render();
    aimAtBubble(panel);
    if (prefersReduced() || panel.classList.contains('is-open')) {
      panel.classList.add('is-open');
      return;
    }
    root.requestAnimationFrame(function () {
      root.requestAnimationFrame(function () {
        if (panel.hidden) return;
        panel.classList.add('is-open');
      });
    });
  }

  function prefersReduced() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function ensureData(done) {
    var pending = 0;
    function finish() { pending -= 1; if (!pending) done(); }
    if (!catalog) {
      pending += 1;
      var load = root.SummitLayers && SummitLayers.loadSearch ? SummitLayers.loadSearch() : fetch('data/map-search.json').then(function (r) { return r.json(); });
      load.then(function (data) {
        catalog = data;
        finish();
      }).catch(finish);
    }
    if (!hikes) {
      pending += 1;
      fetch('data/hikes/catalog.json').then(function (r) { return r.json(); }).then(function (data) {
        hikes = data;
        finish();
      }).catch(finish);
    }
    if (!routes) {
      pending += 1;
      fetch('data/camptocamp/routes.json').then(function (r) { return r.json(); }).then(function (data) {
        routes = data;
        root.SummitC2C = data;
        finish();
      }).catch(finish);
    }
    if (!pending) done();
  }

  function rank(grade) {
    var order = root.SummitLayers && SummitLayers.grades ? SummitLayers.grades() : [];
    var text = String(grade || '').toLowerCase();
    var index = order.indexOf(text);
    return index < 0 ? null : index;
  }

  function areaInGrade(area) {
    var grade = root.SummitLayers ? SummitLayers.grade() : { min: '', max: '' };
    if (!grade.min && !grade.max) return true;
    if (!area.graded) return true;
    var lo = rank(area.min);
    var hi = rank(area.max);
    var min = grade.min ? rank(grade.min) : 0;
    var max = grade.max ? rank(grade.max) : 99;
    if (lo == null || hi == null) return true;
    return hi >= min && lo <= max;
  }

  function row(title, detail, onClick, tone) {
    var button = root.el('button', { class: 'discover-row', type: 'button' },
      tone ? root.el('span', { class: 'discover-tone is-' + tone, 'aria-hidden': 'true' }) : null,
      root.el('span', { class: 'discover-row-copy' },
        root.el('strong', { text: title }),
        detail ? root.el('span', { text: detail }) : null
      ),
      root.el('span', { class: 'discover-chevron', 'aria-hidden': 'true', text: '›' })
    );
    button.addEventListener('click', onClick);
    return button;
  }

  function regionLabel(name) {
    return String(name || '')
      .replace(/\s*\([^)]*\d[^)]*\)/g, '')
      .replace(/\s+\d{3,5}\s*m\b/ig, '')
      .trim();
  }

  function regions() {
    var peaks = root.collectionData && collectionData.peaks ? collectionData.peaks : [];
    var names = [];
    peaks.forEach(function (peak) {
      var name = peak.subrange || 'Alps';
      if (names.indexOf(name) < 0) names.push(name);
    });
    names.sort();
    return names;
  }

  function peaksIn(region) {
    var peaks = root.collectionData && collectionData.peaks ? collectionData.peaks.slice() : [];
    var seen = {};
    peaks.forEach(function (peak) { seen[peak.id] = true; if (peak.wikidata) seen[peak.wikidata] = true; });
    var extra = root.SummitRanges && SummitRanges.peaks ? SummitRanges.peaks() : [];
    extra.forEach(function (peak) {
      if ((peak.subrange || '') !== region) return;
      if (seen[peak.id] || (peak.wikidata && seen[peak.wikidata])) return;
      seen[peak.id] = true;
      peaks.push(peak);
    });
    return peaks.filter(function (peak) { return (peak.subrange || 'Alps') === region; });
  }

  function fly(bounds, maxZoom) {
    if (!root.map || !root.L || !bounds || !bounds.length) return;
    map.fitBounds(root.L.latLngBounds(bounds), { padding: [28, 88], maxZoom: maxZoom || 12, animate: !prefersReduced() });
  }

  function useActivity(name) {
    if (!root.SummitLayers) return;
    SummitLayers.setActivity(name);
    if (typeof root.syncActivityPills === 'function') root.syncActivityPills();
    if (typeof root.updateMapMarkers === 'function') root.updateMapMarkers();
  }

  function applyGrade(min, max) {
    if (!root.SummitLayers) return;
    SummitLayers.setGrade(min, max);
    var from = byId('grade-min');
    var to = byId('grade-max');
    if (typeof root.fillGradeSelects === 'function') root.fillGradeSelects();
    if (from) from.value = min || '';
    if (to) to.value = max || '';
    if (typeof root.updateMapMarkers === 'function') root.updateMapMarkers();
  }

  function chooseIntent(intent) {
    choice.intent = intent;
    focusStep = '';
    if (intent === 'mountains') {
      useActivity('mountaineering');
      push('where');
    } else if (intent === 'climbing') {
      useActivity('climbing');
      push('kind');
    } else {
      useActivity('hiking');
      push('treks');
    }
  }

  function chooseKind(kind) {
    choice.style = kind;
    if (root.SummitLayers) SummitLayers.setClimbKind(kind);
    if (typeof root.syncActivityPills === 'function') root.syncActivityPills();
    if (typeof root.updateMapMarkers === 'function') root.updateMapMarkers();
    if (kind === 'sport' || kind === 'trad' || kind === 'multipitch') push('empty');
    else push('places');
  }

  function chooseRegion(name) {
    choice.region = name;
    choice.near = false;
    var pts = peaksIn(name).map(function (peak) { return [peak.lat, peak.lng]; });
    if (typeof root.setMapFocus === 'function') root.setMapFocus({ name: regionLabel(name), points: pts });
    fly(pts, 9);
    applyMountain();
    push('day');
  }

  function chooseNear() {
    if (!navigator.geolocation) {
      choice.nearNote = 'Location is off. Pick a region instead.';
      render();
      return;
    }
    navigator.geolocation.getCurrentPosition(function (pos) {
      choice.near = true;
      choice.region = '';
      choice.here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      if (root.map) map.setView([choice.here.lat, choice.here.lng], 10);
      applyMountain();
      push('day');
    }, function () {
      choice.nearNote = 'Location is off. Pick a region instead.';
      render();
    }, { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 });
  }

  function choosePeak(peak) {
    if (typeof root.showPeakDetail === 'function') root.showPeakDetail(peak);
    closePanel();
  }

  function chooseBleau() {
    var areas = catalog && catalog.areas ? catalog.areas : [];
    fly(areas.map(function (area) { return [area.lat, area.lng]; }), 11);
    push('grade');
  }

  function chooseStyle(style) {
    choice.style = style;
    if (root.SummitLayers) SummitLayers.setClimbKind(style === 'all' ? 'all' : style);
    if (typeof root.syncActivityPills === 'function') root.syncActivityPills();
    if (typeof root.updateMapMarkers === 'function') root.updateMapMarkers();
    if (style === 'sport' || style === 'trad' || style === 'multipitch') push('empty');
    else push('grade');
  }

  function chooseArea(area) {
    choice.areaId = area.id;
    fly([[area.s, area.w], [area.n, area.e]], 16);
    push('circuits');
  }

  function chooseCircuit(circuit) {
    if (root.map) map.setView([circuit[3], circuit[4]], 16);
    closePanel();
  }

  function chooseTrek(trek) {
    choice.trekId = trek.id;
    if (root.SummitLayers && SummitLayers.flyTo) SummitLayers.flyTo({ type: 'trek', trek: trek });
    if (typeof root.showTrekLine === 'function') root.showTrekLine(trek);
    push('huts');
  }

  function chooseHut(hut, trek) {
    if (root.map) map.setView([hut.lat, hut.lng], 14);
    if (typeof root.showHutStop === 'function') root.showHutStop(hut, trek);
    closePanel();
  }

  function hint(text) {
    var body = byId('discover-body');
    if (!body) return;
    body.insertBefore(root.el('p', { class: 'discover-hint', text: text }), body.firstChild);
  }

  function skip(which) {
    var button = root.el('button', { class: 'discover-skip', type: 'button', text: "I'm not sure" });
    button.addEventListener('click', function () {
      if (which === 'where') { choice.region = ''; choice.near = false; applyMountain(); push('day'); }
      if (which === 'day') chooseDay('');
      if (which === 'experience') chooseExperience('');
      if (which === 'when') chooseWhen(0);
    });
    return button;
  }

  function savedExperience() {
    var store = root.SummitLogStorage;
    return store && store.loadExperience ? store.loadExperience() : '';
  }

  function chooseDay(day) {
    choice.day = day || '';
    applyMountain();
    var saved = savedExperience();
    if (saved) {
      choice.experience = saved;
      path.push('experience');
      path.push('when');
      render();
      return;
    }
    push('experience');
  }

  function chooseExperience(level) {
    choice.experience = level || '';
    if (root.SummitLogStorage && SummitLogStorage.saveExperience) SummitLogStorage.saveExperience(choice.experience);
    applyMountain();
    push('when');
  }

  function chooseWhen(month) {
    choice.when = month || 0;
    applyMountain();
    push('results');
  }

  function c2c(id) {
    return routes && routes.peaks ? routes.peaks[id] : null;
  }

  function gradeRank(grade) {
    var order = ['F', 'F+', 'PD-', 'PD', 'PD+', 'AD-', 'AD', 'AD+', 'D-', 'D', 'D+', 'TD-', 'TD', 'TD+', 'ED-', 'ED', 'ED+'];
    var index = order.indexOf(grade);
    return index < 0 ? null : index;
  }

  function matchesDay(info) {
    if (!choice.day) return true;
    if (!info) return false;
    if (choice.day === 'hike') return info.activity === 'hiking' && info.glacier === false;
    if (choice.day === 'glacier') return info.glacier === true;
    if (choice.day === 'alpine') {
      var hard = gradeRank(info.grade);
      if (info.activity === 'rock') return true;
      return info.activity === 'snow-ice-mixed' && hard != null && hard >= gradeRank('AD-');
    }
    return true;
  }

  function nearEnough(peak) {
    if (!choice.near || !choice.here) return true;
    var x = (peak.lng - choice.here.lng) * Math.cos(((peak.lat + choice.here.lat) / 2) * Math.PI / 180);
    var y = peak.lat - choice.here.lat;
    return Math.sqrt(x * x + y * y) * 111 <= 50;
  }

  function matchingPeaks() {
    var pool = choice.region ? peaksIn(choice.region) : (root.collectionData && collectionData.peaks ? collectionData.peaks.slice() : []);
    if (!choice.region && root.SummitRanges && SummitRanges.peaks) {
      var seen = {};
      pool.forEach(function (peak) { seen[peak.id] = true; });
      SummitRanges.peaks().forEach(function (peak) {
        if (!seen[peak.id]) pool.push(peak);
      });
    }
    return pool.filter(function (peak) {
      if (!nearEnough(peak)) return false;
      if (!choice.day) return true;
      if (matchesDay(c2c(peak.id))) return true;
      return (peak.routes || []).some(function (route) { return matchesDay(route); });
    }).sort(function (a, b) {
      var ai = root.focusContains && root.focusContains(a.lat, a.lng) ? 1 : 0;
      var bi = root.focusContains && root.focusContains(b.lat, b.lng) ? 1 : 0;
      if (ai !== bi) return bi - ai;
      return (b.elevation || 0) - (a.elevation || 0);
    });
  }

  function applyMountain() {
    var matches = matchingPeaks();
    if (choice.intent === 'mountains' && (choice.region || choice.near || choice.day)) {
      var ids = {};
      matches.forEach(function (peak) { ids[peak.id] = true; });
      root.discoverPeakIds = ids;
    } else root.discoverPeakIds = null;
    if (typeof root.updateMapMarkers === 'function') root.updateMapMarkers();
  }

  function dayLabel(day) {
    if (day === 'hike') return 'Summit hike';
    if (day === 'glacier') return 'Glacier tour';
    if (day === 'alpine') return 'Alpine climb';
    return 'Any day';
  }
  function experienceLabel(level) {
    if (level === 'beginner') return 'Beginner';
    if (level === 'guide') return 'With a guide';
    if (level === 'glacier') return 'Glacier skills';
    return 'Experience';
  }
  function whenLabel(month) {
    var names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return month ? names[month - 1] : 'Any time';
  }

  function fitNote(info) {
    if (!info || !info.grade) return 'Grade unknown';
    var hard = gradeRank(info.grade);
    if (choice.experience === 'beginner' && info.glacier === true) return 'Glacier skills needed';
    if (choice.experience === 'beginner' && hard != null && hard >= gradeRank('AD-')) return info.grade + ' — alpine climbing experience';
    if (choice.experience === 'guide' && hard != null && hard >= gradeRank('D-')) return info.grade + ' — alpine climbing experience';
    if (choice.experience === 'glacier' && hard != null && hard >= gradeRank('TD-')) return info.grade + ' — alpine climbing experience';
    return dayLabel(choice.day);
  }

  function resultCards(matches) {
    return root.el('div', { class: 'discover-results' }, matches.slice(0, 12).map(function (peak) {
      var info = c2c(peak.id) || ((peak.routes || [])[0]) || {};
      var photo = typeof root.photoRecord === 'function' ? root.photoRecord(peak) : null;
      var src = photo && typeof root.safePhotoUrl === 'function' ? root.safePhotoUrl(photo.thumb) : '';
      var add = root.el('button', { class: 'primary', type: 'button', text: 'Add to plan' });
      add.addEventListener('click', function (event) {
        event.stopPropagation();
        if (typeof root.placeForPeak === 'function' && typeof root.confirmPlan === 'function') root.confirmPlan(root.placeForPeak(peak));
      });
      var card = root.el('article', { class: 'discover-card' },
        src ? root.el('img', { alt: '', src: src }) : root.el('div', { class: 'peak-photo-empty', role: 'img', 'aria-label': 'Illustrated placeholder' }),
        root.el('div', {},
          root.el('strong', { text: peak.name }),
          root.el('span', { text: peak.elevation ? peak.elevation + ' m' : '' }),
          root.el('span', { text: info.name ? (info.name + ' · ' + (info.grade || 'Grade unknown')) : 'No sourced route' }),
          root.el('span', { text: fitNote(info) }),
          add
        )
      );
      card.addEventListener('click', function () { choosePeak(peak); });
      return card;
    }));
  }

  function crumbLabel(name) {
    if (name === 'intent') {
      if (choice.intent === 'mountains') return 'Mountain objectives';
      if (choice.intent === 'climbing') return 'Climbing areas';
      if (choice.intent === 'hiking') return 'Hiking and trekking';
      return 'Start';
    }
    if (name === 'where') return choice.near ? 'Near me' : (regionLabel(choice.region) || 'Where');
    if (name === 'day') return dayLabel(choice.day);
    if (name === 'experience') return experienceLabel(choice.experience);
    if (name === 'when') return whenLabel(choice.when);
    if (name === 'places' || name === 'treks') {
      if (choice.intent === 'climbing') return 'Climbing areas';
      return 'Hiking and trekking';
    }
    if (name === 'kind') return choice.style ? (choice.style.charAt(0).toUpperCase() + choice.style.slice(1)) : 'Style';
    if (name === 'style') return 'Fontainebleau';
    if (name === 'grade') return choice.style === 'bouldering' ? 'Bouldering' : 'Style';
    if (name === 'areas') return 'Grade';
    if (name === 'circuits') return 'Area';
    if (name === 'huts') return 'Trek';
    return name;
  }

  function renderCrumbs() {
    var host = byId('discover-crumbs');
    if (!host) return;
    if (path.length < 2) {
      host.replaceChildren();
      return;
    }
    host.replaceChildren.apply(host, path.slice(0, -1).map(function (name, index) {
      var button = root.el('button', { class: 'discover-crumb', type: 'button', text: crumbLabel(name) });
      button.addEventListener('click', function () {
        path = path.slice(0, index + 1);
        render();
      });
      return button;
    }));
  }

  function answered() {
    return !!(choice.intent || choice.region || choice.day || choice.experience || choice.when || choice.near || choice.style || choice.areaId || choice.trekId);
  }

  function matchSummary() {
    if (choice.intent === 'hiking') {
      var treks = hikes && hikes.treks ? hikes.treks : [];
      var count = choice.trekId ? 1 : treks.length;
      return { n: count, noun: count === 1 ? 'trek' : 'treks' };
    }
    if (choice.intent === 'climbing') {
      var areas = (catalog && catalog.areas ? catalog.areas : []).filter(areaInGrade);
      var areasN = choice.areaId ? 1 : areas.length;
      return { n: areasN, noun: areasN === 1 ? 'area' : 'areas' };
    }
    var peaks = matchingPeaks();
    return { n: peaks.length, noun: peaks.length === 1 ? 'peak' : 'peaks' };
  }

  function paintChrome() {
    var back = byId('discover-back');
    var reset = byId('discover-reset');
    var show = byId('discover-show');
    var quick = byId('discover-quick');
    if (back) back.hidden = !focusStep && path.length < 2;
    if (reset) reset.hidden = !answered();
    if (quick) quick.hidden = step() !== 'intent';
    var out = byId('discover-quick-out');
    if (out && step() !== 'intent') out.replaceChildren();
    var drafting = !!(out && out.querySelector('.discover-draft, .discover-choices'));
    var actions = show && show.parentElement;
    if (actions && actions.classList.contains('discover-actions')) actions.hidden = drafting;
    if (!show) return;
    show.hidden = drafting;
    var summary = matchSummary();
    show.disabled = !summary.n;
    show.textContent = summary.n ? ('Show ' + summary.n + ' ' + summary.noun) : 'No matches, try changing an answer';
  }

  function dismissQuick() {
    var out = byId('discover-quick-out');
    var input = byId('discover-quick-input');
    if (out) out.replaceChildren();
    if (input) input.value = '';
    paintChrome();
  }

  function dismissButton(label) {
    var button = root.el('button', { class: 'discover-draft-x', type: 'button', text: '×', 'aria-label': label });
    button.addEventListener('click', dismissQuick);
    return button;
  }

  function viewerSignedIn() {
    var api = root.SummitAccount;
    if (!api || !api.configured || !api.configured()) return true;
    return !!(api.user && api.user());
  }

  function planCatalog() {
    var list = [];
    var seen = {};
    function add(item) {
      if (!item || !item.name) return;
      var key = fold(item.name);
      if (seen[key]) return;
      seen[key] = true;
      list.push(item);
    }
    var peaks = root.collectionData && root.collectionData.peaks ? root.collectionData.peaks : [];
    peaks.forEach(function (peak) {
      add({
        id: peak.id, name: peak.name, aliases: peak.aliases || [], kind: 'peak',
        elevation: peak.elevation, lat: peak.lat, lng: peak.lng, region: peak.subrange || ''
      });
    });
    (hikes && hikes.treks ? hikes.treks : []).forEach(function (trek) {
      var first = trek.lines && trek.lines[0] && trek.lines[0][0];
      add({
        id: trek.id, name: trek.name, aliases: trek.aliases || [], kind: 'hike',
        lat: trek.lat != null ? trek.lat : (first ? first[1] : null),
        lng: trek.lng != null ? trek.lng : (first ? first[0] : null),
        region: trek.region || 'Trek', distance: trek.distance || null
      });
    });
    if (root.SummitLogLogic && SummitLogLogic.FAMOUS) {
      SummitLogLogic.FAMOUS.forEach(function (place) {
        add({
          id: place.name, name: place.name, aliases: [], kind: place.kind || 'peak',
          elevation: place.elevation, lat: place.lat, lng: place.lng, region: place.area || ''
        });
      });
    }
    return list;
  }

  function placeFromItem(item) {
    var kind = item.kind === 'hike' || item.kind === 'trek' ? 'hike' : 'peak';
    return {
      name: item.name,
      kind: kind,
      lat: item.lat,
      lng: item.lng,
      elevation: item.elevation,
      note: '',
      collectionId: kind === 'peak' && typeof root.peakInCollection === 'function' && root.peakInCollection(item) && root.collectionData ? root.collectionData.id : ''
    };
  }

  function activityFor(prepared, item) {
    if (prepared.activity && prepared.activity.explicit) return prepared.activity;
    return root.SummitPlanParse.defaultActivity(item);
  }

  function planExtra(prepared, item) {
    var activity = activityFor(prepared, item);
    var extra = { activityType: activity.activityType };
    if (prepared.date && prepared.date.kind === 'day') {
      extra.fixedDate = prepared.date.iso;
      extra.timeframe = prepared.date.label;
      extra.planDates = prepared.date.label;
      extra.stage = 'scheduled';
      extra.stageManual = true;
    } else if (prepared.date && prepared.date.kind === 'month') {
      extra.timeframe = prepared.date.label;
      extra.planDates = prepared.date.label;
    }
    return extra;
  }

  function renderQuick(prepared, ranked) {
    var host = byId('discover-quick-out');
    if (!host || !root.SummitPlanParse) return;
    var outcome = SummitPlanParse.interpret(prepared, ranked);
    if (outcome.mode === 'none') {
      host.replaceChildren(root.el('p', { class: 'discover-quick-hint', text: 'I couldn’t match that to a peak or trek in the log. Try “climb Mont Blanc on 5 Jan”.' }));
      return;
    }
    if (outcome.mode === 'choices') {
      host.replaceChildren(
        root.el('div', { class: 'discover-choices' },
          root.el('div', { class: 'discover-draft-top' },
            root.el('p', { class: 'discover-quick-hint', text: 'Which one do you mean?' }),
            dismissButton('Dismiss')
          ),
          root.el('div', { class: 'discover-choice-row' }, outcome.matches.map(function (row) {
            var button = root.el('button', { class: 'discover-choice', type: 'button', text: row.item.name });
            button.addEventListener('click', function () { renderDraft(prepared, row); });
            return button;
          }))
        )
      );
      paintChrome();
      return;
    }
    renderDraft(prepared, outcome.match);
  }

  function renderDraft(prepared, row) {
    var host = byId('discover-quick-out');
    if (!host) return;
    var item = row.item;
    var activity = activityFor(prepared, item);
    var facts = [activity.label];
    if (item.elevation) facts.push(item.elevation + ' m');
    if (item.distance) facts.push(item.distance + ' km');
    if (item.region) facts.push(item.region);
    if (prepared.date) facts.push(prepared.date.label);
    var add = root.el('button', {
      class: 'primary',
      type: 'button',
      text: viewerSignedIn() ? 'Add to plan' : 'Sign in to save this plan'
    });
    var edit = root.el('button', { class: 'secondary', type: 'button', text: prepared.date ? 'Edit' : 'Pick a date' });
    var place = placeFromItem(item);
    var extra = planExtra(prepared, item);
    add.addEventListener('click', function () {
      if (!viewerSignedIn()) {
        if (typeof root.paintAuthMode === 'function') root.paintAuthMode('signin');
        return;
      }
      if (typeof root.confirmPlan === 'function') root.confirmPlan(place, { extra: extra });
      dismissQuick();
    });
    edit.addEventListener('click', function () {
      if (typeof root.openQuickPlan === 'function') root.openQuickPlan(place, extra);
    });
    host.replaceChildren(root.el('article', { class: 'discover-draft' },
      root.el('div', { class: 'discover-draft-top' },
        root.el('p', { class: 'discover-draft-kicker', text: 'Draft' }),
        dismissButton('Dismiss draft')
      ),
      root.el('h3', { text: item.name }),
      root.el('p', { text: facts.filter(Boolean).join(' · ') }),
      prepared.date ? null : root.el('p', { class: 'muted', text: 'Pick a date' }),
      root.el('div', { class: 'discover-draft-actions' }, add, edit)
    ));
    paintChrome();
  }

  function runQuick(text) {
    if (!root.SummitPlanParse) return;
    var prepared = SummitPlanParse.prepare(text, new Date());
    var local = SummitPlanParse.matchPlaces(prepared.query, planCatalog());
    function finish(remote) {
      var seen = {};
      var merged = [];
      local.concat(remote || []).forEach(function (row) {
        var key = fold(row.item.name);
        if (seen[key] && seen[key].score >= row.score) return;
        seen[key] = row;
      });
      Object.keys(seen).forEach(function (key) { merged.push(seen[key]); });
      merged.sort(function (a, b) {
        if (b.score !== a.score) return b.score - a.score;
        var length = a.item.name.length - b.item.name.length;
        if (length) return length;
        return (b.item.elevation || 0) - (a.item.elevation || 0);
      });
      renderQuick(prepared, merged);
    }
    if (prepared.query && root.SummitRanges && SummitRanges.searchAsync) {
      SummitRanges.searchAsync(prepared.query, function (hits) {
        finish((hits || []).map(function (hit) {
          var name = hit.type === 'peak' ? hit.name : (hit.peakName || hit.name);
          return {
            score: hit.score || 0,
            item: {
              id: hit.id || hit.peakId || name,
              name: name,
              aliases: [],
              kind: hit.type === 'route' ? 'peak' : 'peak',
              elevation: hit.elevation,
              lat: hit.lat,
              lng: hit.lng,
              region: hit.subrange || ''
            }
          };
        }).filter(function (row) { return row.item.name && row.score >= 700; }));
      });
      return;
    }
    finish([]);
  }

  function bindQuick() {
    var form = byId('discover-quick');
    var input = byId('discover-quick-input');
    var mic = byId('discover-mic');
    if (!form || form.dataset.bound) return;
    form.dataset.bound = '1';
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      runQuick(input.value);
    });
    input.addEventListener('input', function () {
      if (input.value.trim()) return;
      var out = byId('discover-quick-out');
      if (out && out.childNodes.length) out.replaceChildren();
      paintChrome();
    });
    var Speech = root.SpeechRecognition || root.webkitSpeechRecognition;
    if (!Speech || !mic) return;
    mic.hidden = false;
    mic.addEventListener('click', function () {
      var rec = new Speech();
      var lang = (navigator.language || 'en').toLowerCase();
      rec.lang = lang.indexOf('nl') === 0 ? 'nl-BE' : (navigator.language || 'en-US');
      rec.onresult = function (event) {
        var said = event.results && event.results[0] && event.results[0][0] ? event.results[0][0].transcript : '';
        if (!said) return;
        input.value = said;
        runQuick(said);
      };
      try { rec.start(); } catch (err) { mic.hidden = true; }
    });
  }

  function render() {
    var title = byId('discover-title');
    var body = byId('discover-body');
    if (!title || !body) return;
    paintChrome();
    renderCrumbs();
    var name = step();
    if (name === 'intent') {
      title.textContent = 'What are you looking for?';
      body.replaceChildren(
        row('Mountain objectives', 'Summits and alpine routes', function () { chooseIntent('mountains'); }, 'alpine'),
        row('Climbing areas', 'Crags, boulders and routes', function () { chooseIntent('climbing'); }, 'climb'),
        row('Hiking and trekking', 'Trails and long-distance routes', function () { chooseIntent('hiking'); }, 'hike')
      );
      return;
    }
    if (name === 'where') {
      title.textContent = 'Where do you want to go?';
      var list = regions();
      var nodes = list.map(function (region) {
        return row(regionLabel(region), '', function () { chooseRegion(region); });
      });
      nodes.push(row('Near me', 'Uses this device’s location', chooseNear));
      nodes.push(skip('where'));
      if (choice.nearNote) nodes.push(root.el('p', { class: 'muted', text: choice.nearNote }));
      body.replaceChildren.apply(body, nodes);
      hint('Pick a region, or where you are now.');
      return;
    }
    if (name === 'day') {
      title.textContent = 'What kind of day?';
      body.replaceChildren(
        row('Summit hike', 'A walk to a summit, no glacier', function () { chooseDay('hike'); }),
        row('Glacier tour', 'A glacier is part of the normal route', function () { chooseDay('glacier'); }),
        row('Alpine climb', 'Snow, ice, mixed or rock', function () { chooseDay('alpine'); }),
        skip('day')
      );
      hint('This uses the normal route recorded on Camptocamp. Unknown routes are left out.');
      return;
    }
    if (name === 'experience') {
      title.textContent = 'Your experience?';
      body.replaceChildren(
        row('Beginner', 'New to alpine days', function () { chooseExperience('beginner'); }),
        row('With a guide', 'Going with someone who leads', function () { chooseExperience('guide'); }),
        row('Independent with glacier skills', 'You travel on glaciers yourself', function () { chooseExperience('glacier'); }),
        skip('experience')
      );
      hint('Nothing is hidden. A short note appears when a route asks for more experience.');
      return;
    }
    if (name === 'when') {
      title.textContent = 'When?';
      var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      body.replaceChildren.apply(body, months.map(function (month, index) {
        return row(month, '', function () { chooseWhen(index + 1); });
      }).concat([skip('when')]));
      hint('Best months are used only when Camptocamp recorded them.');
      return;
    }
    if (name === 'results') {
      title.textContent = 'Your matches';
      applyMountain();
      var matches = matchingPeaks();
      var surprise = root.el('button', { class: 'primary', type: 'button', text: 'Surprise me' });
      surprise.addEventListener('click', function () {
        if (!matches.length) return;
        choosePeak(matches[Math.floor(Math.random() * matches.length)]);
      });
      body.replaceChildren.apply(body, matches.length
        ? [resultCards(matches), surprise]
        : [root.el('p', { class: 'muted', text: 'Nothing recorded for this combination.' })]
      );
      return;
    }
    if (name === 'kind') {
      title.textContent = 'Which style?';
      body.replaceChildren(
        row('Bouldering', 'Fontainebleau problems', function () { chooseKind('bouldering'); }),
        row('Sport', 'No areas yet', function () { chooseKind('sport'); }),
        row('Trad', 'No areas yet', function () { chooseKind('trad'); }),
        row('Multipitch', 'No areas yet', function () { chooseKind('multipitch'); })
      );
      return;
    }
    if (name === 'places') {
      title.textContent = 'Climbing areas';
      body.replaceChildren(
        row('Fontainebleau', 'Boulder areas, circuits and problems', chooseBleau),
        root.el('p', { class: 'muted', text: 'Sport, trad and multipitch areas are not in this map yet.' })
      );
      return;
    }
    if (name === 'style') {
      title.textContent = 'Which style?';
      body.replaceChildren(
        row('Bouldering', 'Fontainebleau problems', function () { chooseStyle('bouldering'); }),
        row('Sport', 'No areas yet', function () { chooseStyle('sport'); }),
        row('Trad', 'No areas yet', function () { chooseStyle('trad'); }),
        row('Multipitch', 'No areas yet', function () { chooseStyle('multipitch'); })
      );
      return;
    }
    if (name === 'empty') {
      title.textContent = 'No areas here yet';
      body.replaceChildren(root.el('p', { text: 'No areas here yet' }));
      return;
    }
    if (name === 'grade') {
      title.textContent = 'Grade range';
      var grades = root.SummitLayers && SummitLayers.grades ? SummitLayers.grades() : [];
      var current = root.SummitLayers ? SummitLayers.grade() : { min: '', max: '' };
      function select(id, value) {
        var node = root.el('select', { id: id, 'aria-label': id === 'discover-grade-min' ? 'Minimum grade' : 'Maximum grade' });
        node.appendChild(root.el('option', { value: '', text: 'Any' }));
        grades.forEach(function (grade) { node.appendChild(root.el('option', { value: grade, text: grade })); });
        node.value = value || '';
        node.addEventListener('change', function () {
          applyGrade(byId('discover-grade-min').value, byId('discover-grade-max').value);
        });
        return node;
      }
      var next = root.el('button', { class: 'primary', type: 'button', text: 'Choose an area' });
      next.addEventListener('click', function () { push('areas'); });
      body.replaceChildren(
        root.el('p', { class: 'field-label', text: 'Font grades' }),
        root.el('label', { class: 'field-label', text: 'From' }),
        select('discover-grade-min', current.min),
        root.el('label', { class: 'field-label', text: 'To' }),
        select('discover-grade-max', current.max),
        next
      );
      return;
    }
    if (name === 'areas') {
      title.textContent = 'Fontainebleau';
      var areas = (catalog && catalog.areas ? catalog.areas : []).filter(areaInGrade);
      body.replaceChildren.apply(body, areas.length
        ? areas.map(function (area) {
          var detail = area.graded ? '' : 'No grade data';
          return row(area.name, detail, function () { chooseArea(area); });
        })
        : [root.el('p', { class: 'muted', text: 'Nothing in this grade range.' })]);
      return;
    }
    if (name === 'circuits') {
      title.textContent = 'Circuits';
      var circuits = (catalog && catalog.circuits ? catalog.circuits : []).filter(function (item) { return item[1] === choice.areaId; });
      body.replaceChildren.apply(body, circuits.length
        ? circuits.map(function (item) {
          var label = (item[2] || 'Circuit');
          return row(label.charAt(0).toUpperCase() + label.slice(1) + ' circuit', '', function () { chooseCircuit(item); });
        })
        : [root.el('p', { class: 'muted', text: 'No circuit line for this area.' })]);
      return;
    }
    if (name === 'treks') {
      title.textContent = 'Treks';
      var list = hikes && hikes.treks ? hikes.treks : [];
      body.replaceChildren.apply(body, list.map(function (trek) {
        var detail = trek.kind === 'day' ? 'Day hike' : 'Trek';
        if (trek.distance) detail += ' · ' + trek.distance + ' km';
        if (trek.region) detail += ' · ' + trek.region;
        return row(trek.name, detail, function () { chooseTrek(trek); });
      }));
      return;
    }
    if (name === 'huts') {
      title.textContent = 'Huts';
      var trek = null;
      (hikes && hikes.treks ? hikes.treks : []).forEach(function (item) { if (item.id === choice.trekId) trek = item; });
      var huts = trek && trek.huts ? trek.huts : [];
      body.replaceChildren.apply(body, huts.length
        ? huts.map(function (hut) { return row(hut.name, 'Alpine hut', function () { chooseHut(hut, trek); }); })
        : [root.el('p', { class: 'muted', text: 'No alpine huts were stored along this line.' })]);
    }
  }

  function bindBubble() {
    var bubble = byId('discover-bubble');
    if (!bubble || bubble.dataset.bound) return;
    bubble.dataset.bound = '1';
    bubble.addEventListener('pointerdown', function (event) {
      if (event.button != null && event.button !== 0) return;
      var box = bubble.getBoundingClientRect();
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: box.left, top: box.top };
      moved = false;
      bubble.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    bubble.addEventListener('pointermove', function (event) {
      if (!drag || event.pointerId !== drag.id) return;
      var dx = event.clientX - drag.x;
      var dy = event.clientY - drag.y;
      if (dx * dx + dy * dy > 36) moved = true;
      if (!moved) return;
      var frame = byId('map-frame').getBoundingClientRect();
      bubble.classList.remove('is-snapping');
      bubble.style.left = (drag.left - frame.left + dx) + 'px';
      bubble.style.top = (drag.top - frame.top + dy) + 'px';
    });
    function end(event) {
      if (!drag || event.pointerId !== drag.id) return;
      drag = null;
      if (moved) snap(event.clientX, event.clientY);
      else openPanel();
    }
    bubble.addEventListener('click', function () {
      if (moved) { moved = false; return; }
      openPanel();
    });
    bubble.addEventListener('pointerup', end);
    bubble.addEventListener('pointercancel', end);
  }

  function bindPanel() {
    var panel = byId('discover-panel');
    var grab = byId('discover-grab');
    if (!panel || !grab || panel.dataset.bound) return;
    panel.dataset.bound = '1';
    grab.addEventListener('pointerdown', function (event) {
      var box = panel.getBoundingClientRect();
      var frame = byId('map-frame').getBoundingClientRect();
      panelDrag = { id: event.pointerId, y: event.clientY, top: box.top - frame.top };
      grab.setPointerCapture(event.pointerId);
    });
    grab.addEventListener('pointermove', function (event) {
      if (!panelDrag || event.pointerId !== panelDrag.id) return;
      var frame = byId('map-frame').getBoundingClientRect();
      var next = panelDrag.top + (event.clientY - panelDrag.y);
      next = Math.max(120, Math.min(frame.height - 160, next));
      panel.style.top = next + 'px';
      panel.style.bottom = 'auto';
    });
    grab.addEventListener('pointerup', function () { panelDrag = null; });
    byId('discover-back').addEventListener('click', goBack);
    byId('discover-show').addEventListener('click', function () {
      if (byId('discover-show').disabled) return;
      applyMountain();
      closePanel();
    });
    byId('discover-reset').addEventListener('click', reset);
    bindQuick();
  }

  function refresh() { if (byId('discover-panel') && !byId('discover-panel').hidden) render(); }

  loadPos();
  bindBubble();
  bindPanel();
  ensureData(function () { if (byId('discover-panel') && !byId('discover-panel').hidden) render(); });
  root.addEventListener('resize', place);
  place();
  if (hintSeen()) {
    var bubble = byId('discover-bubble');
    if (bubble) bubble.classList.remove('needs-hint');
  }

  root.SummitDiscover = {
    reload: function () { loadPos(); place(); },
    place: place,
    refresh: refresh,
    close: closePanel,
    openCategory: function () {
      focusStep = 'intent';
      openPanel();
    }
  };
})(window);
