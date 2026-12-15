// Partner chat. A conversation exists only after a request is accepted.
// With no account server this module leaves the "not connected" copy in place.
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SummitChat = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  var queueCache = {};
  var requestCache = { incoming: [], outgoing: [] };
  var threads = [];
  var activity = {};
  var active = null;
  var started = false;
  var historyLevel = '';
  var historyQuiet = false;
  var pollTimer = null;
  var primed = false;
  var threadState = {};
  var pushOffered = false;
  var avatarCache = {};
  var nameCache = {};
  var hooks = {
    onUnread: function () {},
    getPlanByName: function () { return null; },
    selectPartners: function () {},
    signIn: function () {},
    openRequest: function () {}
  };

  function account() { return root.SummitAccount || null; }
  function ready() {
    var api = account();
    return !!(api && api.configured() && api.user() && api.client());
  }
  function db() {
    var api = account();
    return api && api.client();
  }
  function uid() {
    var api = account();
    var person = api && api.user();
    return person ? person.id : '';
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

  function byId(id) { return document.getElementById(id); }

  function localStamp(iso) {
    var date = new Date(iso);
    if (isNaN(date.getTime())) return '';
    return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  function mintId() {
    if (root.crypto && root.crypto.randomUUID) return root.crypto.randomUUID();
    if (root.SummitLogLogic && root.SummitLogLogic.mintId) return root.SummitLogLogic.mintId();
    return '00000000-0000-4000-8000-' + Math.random().toString(16).slice(2, 14).padEnd(12, '0');
  }

  function outbox() {
    var store = root.SummitLogStorage;
    if (!store || !store.loadOutbox) return [];
    return store.loadOutbox();
  }

  function saveOutbox(items) {
    var store = root.SummitLogStorage;
    if (store && store.saveOutbox) store.saveOutbox(items);
  }

  function initials(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }

  function publicAvatarUrl(path) {
    if (!path) return '';
    if (/^(https?:|data:|blob:)/.test(path)) return path;
    var client = db();
    if (!client || !client.storage) return '';
    var got = client.storage.from('avatars').getPublicUrl(path);
    return (got && got.data && got.data.publicUrl) || '';
  }

  function profileName(row) {
    if (!row) return '';
    var first = String(row.first_name || '').trim();
    var last = String(row.last_name || '').trim();
    if (first && last) return (first + ' ' + last).slice(0, 80);
    return String(row.display_name || '').trim();
  }

  function loadProfileRows(ids, withRegion) {
    var rich = withRegion
      ? 'id, display_name, first_name, last_name, region_label, avatar_path'
      : 'id, display_name, first_name, last_name, avatar_path';
    var plain = withRegion ? 'id, display_name, region_label' : 'id, display_name';
    return db().from('profiles').select(rich).in('id', ids).then(function (result) {
      if (!result.error) return result;
      return db().from('profiles').select(plain).in('id', ids);
    });
  }

  function nameFor(userId) {
    if (userId && userId === uid()) {
      var me = account() && account().user && account().user();
      return (me && me.displayName) || nameCache[userId] || 'You';
    }
    return (userId && nameCache[userId]) || '';
  }

  function rememberProfiles(ids) {
    var list = [];
    (ids || []).forEach(function (id) {
      if (id && (nameCache[id] == null || avatarCache[id] == null) && list.indexOf(id) < 0) list.push(id);
    });
    if (!list.length || !ready()) return Promise.resolve();
    return Promise.all([
      loadProfileRows(list, false),
      db().from('profiles').select('id, avatar_path').in('id', list).then(function (result) {
        if (!result.error) return result;
        return db().from('profile_details').select('profile_id, avatar_path').in('profile_id', list).then(function (legacy) {
          return {
            data: (legacy.data || []).map(function (row) {
              return { id: row.profile_id, avatar_path: row.avatar_path };
            })
          };
        });
      })
    ]).then(function (parts) {
      var paths = {};
      ((parts[1] && parts[1].data) || []).forEach(function (row) {
        paths[row.id || row.profile_id] = row.avatar_path || '';
      });
      ((parts[0] && parts[0].data) || []).forEach(function (row) {
        nameCache[row.id] = profileName(row);
        if (row.avatar_path) paths[row.id] = row.avatar_path;
      });
      list.forEach(function (id) {
        if (nameCache[id] == null) nameCache[id] = '';
        avatarCache[id] = paths[id] ? publicAvatarUrl(paths[id]) : '';
      });
    }).catch(function () {
      list.forEach(function (id) {
        if (nameCache[id] == null) nameCache[id] = '';
        if (avatarCache[id] == null) avatarCache[id] = '';
      });
    });
  }

  function showInitials(slot, name) {
    slot.replaceChildren(document.createTextNode(initials(name || '?')));
  }

  function photoInto(slot, url, userId, name) {
    var img = document.createElement('img');
    img.alt = '';
    img.width = 32;
    img.height = 32;
    img.loading = 'lazy';
    img.addEventListener('error', function () {
      if (userId) avatarCache[userId] = '';
      if (userId && userId === uid()) localPhoto(slot, name);
      else showInitials(slot, name);
    });
    img.src = url;
    slot.replaceChildren(img);
  }

  function localPhoto(slot, name) {
    var photos = root.SummitPhotos;
    if (!photos || !photos.getAvatar) {
      showInitials(slot, name);
      return;
    }
    photos.getAvatar().then(function (row) {
      if (!slot.isConnected) return;
      if (!row || !row.blob) {
        showInitials(slot, name);
        return;
      }
      var img = document.createElement('img');
      img.alt = '';
      img.width = 32;
      img.height = 32;
      img.src = URL.createObjectURL(row.blob);
      slot.replaceChildren(img);
    }).catch(function () { showInitials(slot, name); });
  }

  function partnerAvatar(userId) {
    var api = root.SummitConnections;
    if (!api || !api.avatarFor || !userId) return '';
    return api.avatarFor(userId) || '';
  }

  function messageAvatar(userId, name) {
    var slot = el('span', { class: 'msg-avatar', 'aria-hidden': 'true' });
    var label = name || nameFor(userId);
    var url = userId ? (avatarCache[userId] || partnerAvatar(userId)) : '';
    if (url) photoInto(slot, url, userId, label);
    else if (userId && userId === uid()) localPhoto(slot, label);
    else showInitials(slot, label);
    return slot;
  }

  function paintLocalAvatar(node, label) {
    if (node.getAttribute('data-avatar-local') === '1') return;
    if (uid() === '') return;
    var photos = root.SummitPhotos;
    if (!photos || !photos.getAvatar) return;
    node.setAttribute('data-avatar-local', '1');
    photos.getAvatar().then(function (row) {
      if (!node.isConnected || !row || !row.blob) return;
      if (node.getAttribute('data-avatar') && node.getAttribute('data-avatar').indexOf('blob:') !== 0 && node.getAttribute('data-avatar') !== 'initials' && node.querySelector('img')) return;
      var localUrl = node.getAttribute('data-local-url');
      if (!localUrl) {
        localUrl = URL.createObjectURL(row.blob);
        node.setAttribute('data-local-url', localUrl);
      }
      if (node.getAttribute('data-avatar') === localUrl && node.querySelector('img')) return;
      node.setAttribute('data-avatar', localUrl);
      var localImg = document.createElement('img');
      localImg.className = 'avatar-photo';
      localImg.alt = '';
      localImg.addEventListener('error', function () {
        node.setAttribute('data-avatar', 'initials');
        node.replaceChildren(document.createTextNode(initials(label)));
      }, { once: true });
      localImg.src = localUrl;
      node.replaceChildren(localImg);
    }).catch(function () {});
  }

  function paintAvatar(node, userId, name) {
    if (!node) return;
    var label = name || nameFor(userId) || 'You';
    function letters() {
      if (node.querySelector('img')) return;
      if (node.getAttribute('data-avatar') === 'initials') return;
      node.setAttribute('data-avatar', 'initials');
      node.replaceChildren(document.createTextNode(initials(label)));
    }
    if (userId && avatarCache[userId] == null) {
      letters();
      if (userId === uid()) paintLocalAvatar(node, label);
      if (node.getAttribute('data-avatar-fetch') === userId) return;
      node.setAttribute('data-avatar-fetch', userId);
      rememberProfiles([userId]).then(function () {
        if (node.getAttribute('data-avatar-fetch') === userId) node.removeAttribute('data-avatar-fetch');
        // Not ready yet resolves without a cache entry. Painting again would loop.
        if (!node.isConnected || avatarCache[userId] == null) return;
        paintAvatar(node, userId, name);
      });
      return;
    }
    var url = userId ? (avatarCache[userId] || '') : '';
    if (!url) {
      if (userId === uid()) paintLocalAvatar(node, label);
      letters();
      return;
    }
    if (node.getAttribute('data-avatar') === url && node.querySelector('img')) return;
    node.setAttribute('data-avatar', url);
    var img = document.createElement('img');
    img.className = 'avatar-photo';
    img.alt = '';
    img.addEventListener('error', function () {
      if (userId) avatarCache[userId] = '';
      node.removeAttribute('data-avatar');
      letters();
      if (userId === uid()) paintLocalAvatar(node, label);
    }, { once: true });
    img.src = url;
    node.replaceChildren(img);
  }

  function setStatus(text) {
    var node = byId('messages-status');
    if (node) node.textContent = text || '';
  }

  function setBadge(count) {
    ['chat-unread', 'map-chat-unread'].forEach(function (id) {
      var badge = byId(id);
      if (!badge) return;
      if (!count) {
        badge.textContent = '';
        badge.classList.add('hidden');
      } else {
        badge.textContent = count > 9 ? '9+' : String(count);
        badge.classList.remove('hidden');
      }
    });
    ['nav-unread', 'dock-badge'].forEach(function (id) {
      var dot = byId(id);
      if (!dot) return;
      dot.textContent = '';
      dot.classList.toggle('hidden', !count);
    });
    try { hooks.onUnread(count); } catch (err) { /* badge is enough */ }
  }

  function peopleFor(objective) {
    if (!objective || !ready()) return [];
    var key = root.SummitPartners ? root.SummitPartners.fold(objective.name) : String(objective.name || '').toLowerCase();
    var hit = queueCache[key];
    return hit && hit.people ? hit.people.slice() : [];
  }

  function personById(id) {
    var found = null;
    Object.keys(queueCache).forEach(function (key) {
      (queueCache[key].people || []).forEach(function (person) {
        if (person.id === id) found = person;
      });
    });
    return found;
  }

  function prefetchQueue(objective, done) {
    if (!objective || !ready()) return;
    var key = root.SummitPartners.fold(objective.name);
    var cached = queueCache[key];
    if (cached && Date.now() - cached.at < 12000) return;
    queueCache[key] = { at: Date.now(), people: cached ? cached.people : [] };
    db().from('plan_shares').select('id, owner_id, name, route_name, route_grade, stage, timeframe, fixed_date, share_note, looking_for_partner, elevation')
      .eq('visibility', 'community')
      .eq('name_key', key)
      .then(function (result) {
        if (result.error) return;
        var ids = [];
        (result.data || []).forEach(function (row) {
          if (row.owner_id && row.owner_id !== uid() && ids.indexOf(row.owner_id) < 0) ids.push(row.owner_id);
        });
        var profiles = ids.length
          ? loadProfileRows(ids, true)
          : Promise.resolve({ data: [] });
        return profiles.then(function (people) {
          var names = {};
          (people.data || []).forEach(function (profile) { names[profile.id] = profile; });
          var list = [];
          (result.data || []).forEach(function (row) {
            if (!row.owner_id || row.owner_id === uid()) return;
            var profile = names[row.owner_id] || {};
            var when = row.fixed_date || row.timeframe || '';
            list.push({
              id: 'user:' + row.owner_id,
              userId: row.owner_id,
              account: true,
              demo: false,
              planId: row.id,
              name: profileName(profile) || 'Climber',
              initials: initials(profileName(profile) || 'Climber'),
              level: profile.region_label ? 'Near ' + profile.region_label : '',
              dates: when,
              note: row.share_note || '',
              logs: [],
              routeName: row.route_name || '',
              routeGrade: row.route_grade || '',
              stage: row.stage || '',
              objectiveName: row.name
            });
          });
          var previous = JSON.stringify(queueCache[key].people || []);
          queueCache[key] = { at: Date.now(), people: list };
          if (previous !== JSON.stringify(list) && typeof done === 'function') done();
        });
      }).catch(function () {});
  }

  function requestState(userId, objectiveName) {
    var name = root.SummitPartners ? root.SummitPartners.fold(objectiveName) : '';
    var hit = null;
    requestCache.outgoing.forEach(function (row) {
      if (row.to_user === userId && root.SummitPartners.fold(row.objective_name) === name) hit = row;
    });
    return hit;
  }

  function actionsForPerson(person) {
    if (!person || !person.account || !person.userId || !ready()) return null;
    var objective = root.activeObjective || null;
    var name = person.objectiveName || (objective && objective.name) || '';
    var existing = requestState(person.userId, name);
    if (existing && existing.status === 'accepted' && existing.conversation_id) {
      var open = el('button', { class: 'secondary', type: 'button', 'data-message': person.userId, text: 'Message' });
      open.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        openConversation(existing.conversation_id);
      });
      return el('div', { class: 'partner-actions' }, open);
    }
    if (existing && existing.status === 'pending') {
      return el('div', { class: 'partner-actions' }, el('p', { class: 'muted small', text: 'Request sent. A chat opens if they accept.' }));
    }
    var button = el('button', { class: 'secondary', type: 'button', 'data-ask': person.userId, text: 'Message' });
    button.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      sendRequest(person, name).then(function (result) {
        button.disabled = true;
        button.textContent = result && result.ok ? 'Request sent' : 'Could not send';
      });
    });
    return el('div', { class: 'partner-actions' }, button);
  }

  function sendRequest(person, objectiveName) {
    if (!ready()) return Promise.resolve({ ok: false });
    var row = {
      to_user: person.userId,
      plan_id: person.planId || null,
      objective_name: objectiveName || person.objectiveName || '',
      route_name: person.routeName || '',
      dates: person.dates || '',
      stage: person.stage || '',
      note: ''
    };
    var objectiveId = person.objectiveId || '';
    var peakId = person.peakId || '';
    function insert(withIds) {
      var payload = Object.assign({}, row);
      if (withIds && objectiveId) payload.objective_id = objectiveId;
      if (withIds && peakId) payload.peak_id = peakId;
      return db().from('partner_requests').insert(payload).select('id, status, to_user, objective_name');
    }
    return insert(true).then(function (result) {
      var missing = result.error && /objective_id|peak_id|schema cache|column/i.test(result.error.message || '');
      if (!missing) {
        if (result.error) return { ok: false };
        requestCache.outgoing.push(result.data[0]);
        return { ok: true };
      }
      return insert(false).then(function (again) {
        if (again.error) return { ok: false };
        requestCache.outgoing.push(again.data[0]);
        return { ok: true };
      }, function () { return { ok: false }; });
    }, function () { return { ok: false }; });
  }

  function loadRequests() {
    if (!ready()) return Promise.resolve();
    return Promise.all([
      db().from('partner_requests').select('id, from_user, to_user, plan_id, objective_name, route_name, dates, stage, note, status').eq('to_user', uid()).eq('status', 'pending'),
      db().from('partner_requests').select('id, from_user, to_user, plan_id, objective_name, route_name, dates, stage, status').eq('from_user', uid()).in('status', ['pending', 'accepted'])
    ]).then(function (parts) {
      requestCache.incoming = (parts[0].data || []);
      requestCache.outgoing = (parts[1].data || []);
      return attachConversations(requestCache.outgoing);
    });
  }

  function attachConversations(rows) {
    var accepted = rows.filter(function (row) { return row.status === 'accepted'; }).map(function (row) { return row.id; });
    if (!accepted.length) return;
    return db().from('conversations').select('id, request_id').in('request_id', accepted).then(function (result) {
      var byRequest = {};
      (result.data || []).forEach(function (row) { byRequest[row.request_id] = row.id; });
      rows.forEach(function (row) {
        if (byRequest[row.id]) row.conversation_id = byRequest[row.id];
      });
    });
  }

  function loadThreads() {
    if (!ready()) return Promise.resolve([]);
    return db().from('conversation_members').select('conversation_id, last_read_at, muted_until, conversations(id, type, plan_id, objective_name, route_name, dates, stage, updated_at)')
      .eq('user_id', uid())
      .is('left_at', null)
      .then(function (result) {
        if (result.error) return [];
        var members = result.data || [];
        var ids = members.map(function (row) { return row.conversation_id; });
        if (!ids.length) {
          threads = [];
          return threads;
        }
        return db().from('messages').select('id, conversation_id, sender_id, body, kind, payload, created_at')
          .in('conversation_id', ids)
          .order('created_at', { ascending: false })
          .limit(200)
          .then(function (messages) {
            threads = members.map(function (member) {
              var conversation = member.conversations || {};
              var related = (messages.data || []).filter(function (message) {
                return message.conversation_id === member.conversation_id;
              });
              var latest = related[0] || null;
              var unread = 0;
              var muted = member.muted_until && Date.parse(member.muted_until) > Date.now();
              if (!muted) {
                related.forEach(function (message) {
                  if (message.sender_id === uid()) return;
                  if (!member.last_read_at || Date.parse(message.created_at) > Date.parse(member.last_read_at)) unread += 1;
                });
              }
              return {
                id: member.conversation_id,
                type: conversation.type || 'direct',
                planId: conversation.plan_id || null,
                objective: conversation.objective_name || '',
                route: conversation.route_name || '',
                dates: conversation.dates || '',
                stage: conversation.stage || '',
                muted: !!muted,
                unread: unread,
                preview: latest ? previewLine(latest) : 'No messages yet',
                chip: latest && latest.kind === 'climb_request' && latest.payload ? (latest.payload.name || '') : '',
                senderId: latest ? latest.sender_id : '',
                updatedAt: latest ? latest.created_at : conversation.updated_at
              };
            });
            threads.sort(function (a, b) { return Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0); });
            return db().from('conversation_members').select('conversation_id, user_id').in('conversation_id', ids).then(function (people) {
              var other = {};
              (people.data || []).forEach(function (row) {
                if (row.user_id !== uid()) other[row.conversation_id] = row.user_id;
              });
              var idsToName = [];
              threads.forEach(function (thread) {
                thread.personId = other[thread.id] || thread.senderId || '';
                if (thread.personId) {
                  idsToName.push(thread.personId);
                  noteActivity(thread.personId, thread.updatedAt);
                }
                if (thread.senderId) idsToName.push(thread.senderId);
              });
              return rememberProfiles(idsToName).then(function () {
                noticeThreads(threads);
                return threads;
              });
            });
          });
      });
  }

  function renderInbox() {
    var direct = byId('messages-direct');
    var requests = byId('messages-requests');
    var teams = byId('messages-teams');
    if (!direct || !requests) return;
    var api = account();
    if (!api || !api.configured()) {
      setStatus('Messages are not connected yet. Plans and queues stay on this device. Partner chat will appear here once an account server is added.');
      setBadge(0);
      return;
    }
    if (!api.user()) {
      setStatus('Sign in to send partner requests and messages. A chat opens only after a request is accepted.');
      direct.replaceChildren(el('p', { class: 'muted', text: 'No conversations yet. Find a partner for your next objective.' }));
      requests.replaceChildren();
      setBadge(0);
      return;
    }
    setStatus('Direct messages with people who accepted a partner request. Nothing here is a ranking.');
    var pendingNodes = requestCache.incoming.map(function (row) {
      var accept = el('button', { class: 'primary', type: 'button', 'data-accept': row.id, text: 'Accept' });
      var decline = el('button', { class: 'secondary', type: 'button', 'data-decline': row.id, text: 'Decline' });
      accept.addEventListener('click', function () { acceptRequest(row.id); });
      decline.addEventListener('click', function () { declineRequest(row.id); });
      return el('div', { class: 'request-card' },
        el('p', { class: 'thread-title', text: row.objective_name || 'Partner request' }),
        el('p', { class: 'muted small', text: [row.route_name, row.dates, row.stage].filter(Boolean).join(' · ') || 'They asked to partner on this objective.' }),
        el('div', { class: 'partner-actions' }, accept, decline)
      );
    });
    requests.replaceChildren.apply(requests, pendingNodes);
    var directThreads = threads.filter(function (thread) { return thread.type !== 'team'; });
    var teamThreads = threads.filter(function (thread) { return thread.type === 'team'; });
    if (!directThreads.length) direct.replaceChildren(el('p', { class: 'muted', text: 'No conversations yet. Find a partner for your next objective.' }));
    else direct.replaceChildren.apply(direct, directThreads.map(threadButton));
    if (teams) {
      if (!teamThreads.length) {
        teams.replaceChildren(el('p', { class: 'muted', text: 'Team chats come next. A team will share one plan, with the same messages and safety tools as a direct chat.' }));
      } else {
        var nodes = teamThreads.map(threadButton);
        nodes.push(el('p', { class: 'muted small', text: 'More teams can share a plan later. This list is only teams you have already joined.' }));
        teams.replaceChildren.apply(teams, nodes);
      }
    }
    var unread = requestCache.incoming.length;
    threads.forEach(function (thread) { unread += thread.unread; });
    setBadge(unread);
  }

  function noteActivity(userId, iso) {
    var when = Date.parse(iso || '');
    if (!userId || !when) return;
    if (!activity[userId] || when > activity[userId]) activity[userId] = when;
  }

  function lastWith(userId) {
    return activity[userId] || 0;
  }

  function previewLine(message) {
    if (!message) return '';
    if (message.kind === 'climb_request') {
      var name = message.payload && message.payload.name;
      return name ? 'Climb request · ' + name : (message.body || 'Climb request');
    }
    if (message.kind === 'share') {
      var shared = message.payload && message.payload.name;
      return shared ? 'Shared · ' + shared : (message.body || 'Shared a peak');
    }
    return message.body || '';
  }

  function defaultChecklist() {
    return [
      { id: 'gear', text: 'Gear', done: false },
      { id: 'point', text: 'Meeting point', done: false },
      { id: 'time', text: 'Meeting time', done: false }
    ];
  }

  function shortTime(iso) {
    var date = new Date(iso || '');
    if (isNaN(date.getTime())) return '';
    var now = new Date();
    if (date.toDateString() === now.toDateString()) return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  function threadButton(thread) {
    var who = thread.name || nameFor(thread.personId || thread.senderId) || thread.objective || 'Conversation';
    var copy = el('span', { class: 'thread-copy' },
      el('span', { class: 'thread-top' },
        el('span', { class: 'thread-title', text: who }),
        el('span', { class: 'thread-time', text: shortTime(thread.updatedAt) })
      ),
      el('span', { class: 'thread-preview', text: thread.preview || '' }),
      thread.chip ? el('span', { class: 'badge thread-chip', text: thread.chip }) : null
    );
    var dot = thread.unread ? el('span', { class: 'ig-unread', 'aria-label': 'Unread' }) : null;
    var button = el('button', { class: 'thread', type: 'button', 'data-thread': thread.id },
      messageAvatar(thread.personId || thread.senderId, nameFor(thread.personId || thread.senderId)),
      copy,
      dot
    );
    button.addEventListener('click', function () { openConversation(thread.id); });
    return button;
  }

  function acceptRequest(id) {
    return db().rpc('accept_partner_request', { request_id: id }).then(function (result) {
      if (result.error) {
        setStatus('That request could not be accepted.');
        return;
      }
      return refresh().then(function () { openConversation(result.data); });
    });
  }

  function declineRequest(id) {
    return db().rpc('decline_partner_request', { request_id: id }).then(function () { return refresh(); });
  }

  function messagesState(level) {
    var prev = {};
    try { prev = history.state || {}; } catch (err) { prev = {}; }
    var next = {};
    Object.keys(prev).forEach(function (key) { next[key] = prev[key]; });
    next.summitlogMessages = level;
    return next;
  }

  function pushMessagesHistory(level) {
    if (historyLevel === level) return;
    try {
      history.pushState(messagesState(level), '');
      historyLevel = level;
    } catch (err) {
      historyLevel = level;
    }
  }

  function showMessagesScreen() {
    var screen = byId('messages-screen');
    if (screen) screen.classList.remove('hidden');
    var home = byId('messages-home');
    if (home) home.classList.remove('hidden');
    var chat = byId('chat-screen');
    if (chat) chat.classList.add('hidden');
    var shared = byId('shared-plan-view');
    if (shared) shared.classList.add('hidden');
    if (!historyLevel) pushMessagesHistory('inbox');
    if (root.SummitConnections) root.SummitConnections.refresh();
  }

  function hideMessagesScreen(fromPop) {
    var screen = byId('messages-screen');
    if (screen) screen.classList.add('hidden');
    active = null;
    var home = byId('messages-home');
    if (home) home.classList.remove('hidden');
    var chat = byId('chat-screen');
    if (chat) chat.classList.add('hidden');
    var shared = byId('shared-plan-view');
    if (shared) shared.classList.add('hidden');
    if (fromPop) {
      historyLevel = '';
      return;
    }
    if (!historyLevel) return;
    var steps = historyLevel === 'thread' ? 2 : 1;
    historyLevel = '';
    historyQuiet = true;
    try { history.go(-steps); } catch (err) { historyQuiet = false; }
  }

  function messagesOpen() {
    var screen = byId('messages-screen');
    return !!(screen && !screen.classList.contains('hidden'));
  }

  function showChatShell() {
    showMessagesScreen();
    var home = byId('messages-home');
    if (home) home.classList.add('hidden');
    var screen = byId('chat-screen');
    if (screen) screen.classList.remove('hidden');
  }

  function threadBackButton() {
    var back = el('button', { class: 'secondary messages-back', type: 'button', text: 'Back' });
    back.addEventListener('click', function () { closeChat(false); });
    return back;
  }

  function openConversation(id) {
    if (!id) return;
    active = { id: id, messages: [], blocked: false, muted: false };
    showChatShell();
    if (historyLevel !== 'thread') pushMessagesHistory('thread');
    var screen = byId('chat-screen');
    if (screen) {
      screen.replaceChildren(
        el('div', { class: 'chat-head' }, threadBackButton()),
        el('p', { class: 'muted', text: ready() ? 'Opening the conversation…' : 'Sign in to open this conversation.' })
      );
    }
    if (!ready()) return;
    Promise.all([
      db().from('conversations').select('id, type, plan_id, objective_name, route_name, dates, stage').eq('id', id).maybeSingle(),
      db().from('conversation_members').select('user_id, muted_until, left_at').eq('conversation_id', id),
      db().from('messages').select('id, sender_id, kind, body, payload, client_id, created_at').eq('conversation_id', id).order('created_at', { ascending: true }).limit(200),
      db().from('blocks').select('blocked_id').eq('blocker_id', uid())
    ]).then(function (parts) {
      var conversation = parts[0].data;
      if (!conversation || parts[0].error) {
        if (screen) screen.replaceChildren(el('div', { class: 'chat-head' }, threadBackButton()), el('p', { class: 'muted', text: 'This conversation is not available.' }));
        return;
      }
      var members = parts[1].data || [];
      var mine = null;
      var otherId = '';
      members.forEach(function (member) {
        if (member.user_id === uid()) mine = member;
        else otherId = member.user_id;
      });
      var blockedIds = (parts[3].data || []).map(function (row) { return row.blocked_id; });
      var ids = members.map(function (member) { return member.user_id; });
      return rememberProfiles(ids).then(function () {
        active = {
          id: id,
          conversation: conversation,
          otherId: otherId,
          messages: parts[2].data || [],
          blocked: blockedIds.indexOf(otherId) >= 0,
          muted: !!(mine && mine.muted_until && Date.parse(mine.muted_until) > Date.now())
        };
        paintChat();
        markRead();
      });
    }).catch(function () {
      if (screen) screen.replaceChildren(el('div', { class: 'chat-head' }, threadBackButton()), el('p', { class: 'muted', text: 'This conversation could not be opened. Your log is still on this device.' }));
    });
  }

  function headerLine(conversation) {
    return [conversation.route_name, conversation.dates, conversation.stage].filter(Boolean).join(' · ');
  }

  function paintChat() {
    var screen = byId('chat-screen');
    if (!screen || !active || !active.conversation) return;
    var conversation = active.conversation;
    var otherName = nameFor(active.otherId);
    var back = threadBackButton();
    var plan = el('button', { class: 'secondary', type: 'button', text: 'Shared plan' });
    plan.addEventListener('click', function () { openSharedPlan(conversation); });
    var log = el('div', { class: 'chat-log', id: 'chat-log' });
    var trip = null;
    (active.messages || []).forEach(function (message) {
      if (message.kind === 'climb_request' && message.payload && message.payload.status === 'accepted') trip = message;
      log.appendChild(messageNode(message));
    });
    if (trip && hooks.adoptTrip) hooks.adoptTrip(trip, otherName);
    var input = el('input', { type: 'text', id: 'chat-input', maxlength: '4000', placeholder: 'Message', 'aria-label': 'Message' });
    var send = el('button', { class: 'primary', type: 'button', id: 'chat-send', text: 'Send' });
    var propose = el('button', { class: 'secondary', type: 'button', text: 'Propose a date' });
    var gear = el('button', { class: 'secondary', type: 'button', text: 'Share gear checklist' });
    send.addEventListener('click', function () { submitText(input); });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        submitText(input);
      }
    });
    propose.addEventListener('click', function () {
      var existing = byId('date-proposal');
      if (existing) {
        existing.focus();
        return;
      }
      var field = el('input', {
        type: 'text',
        id: 'date-proposal',
        maxlength: '120',
        placeholder: 'Date or period',
        'aria-label': 'Date or period',
        value: conversation.dates || ''
      });
      var confirm = el('button', { class: 'primary', type: 'button', id: 'date-send', text: 'Send date' });
      confirm.addEventListener('click', function () {
        var label = field.value.trim().slice(0, 120);
        if (!label) return;
        sendMessage({
          kind: 'date_proposal',
          body: 'Date proposal: ' + label,
          payload: { label: label, status: 'pending' }
        });
      });
      composer.appendChild(field);
      composer.appendChild(confirm);
      field.focus();
    });
    gear.addEventListener('click', shareGear);
    var composer = el('div', { class: 'composer' }, input, send, propose, gear);
    if (active.blocked) {
      composer = el('p', { class: 'muted', text: 'You blocked this person. Unblock to send a message.' });
    }
    var safety = safetyRow();
    var previous = byId('chat-input');
    var draft = previous ? previous.value : '';
    var wasFocused = previous && document.activeElement === previous;
    var head = el('div', { class: 'chat-head' },
      back,
      el('div', { class: 'chat-head-row' },
        messageAvatar(active.otherId, otherName),
        el('div', { class: 'chat-head-copy' },
          el('h2', { text: otherName || conversation.objective_name || 'Conversation' }),
          el('p', { class: 'chat-objective', text: headerLine(conversation) || conversation.objective_name || '' })
        )
      ),
      plan
    );
    var pieces = [head, log, composer, safety];
    if (trip) pieces.splice(1, 0, tripPin(trip));
    screen.replaceChildren.apply(screen, pieces);
    var nextInput = byId('chat-input');
    if (nextInput && draft) nextInput.value = draft;
    if (wasFocused && nextInput) nextInput.focus();
    log.scrollTop = log.scrollHeight;
  }

  function messageNode(message) {
    var mine = message.sender_id === uid();
    var failed = message.failed ? el('span', { class: 'bubble-failed', text: 'Not sent yet. It will retry.' }) : null;
    var body;
    if (message.kind === 'climb_request') body = climbCard(message, mine);
    else if (message.kind === 'share') body = shareCard(message);
    else if (message.kind === 'date_proposal') body = dateCard(message, mine);
    else if (message.kind === 'gear_checklist') {
      var items = (message.payload && message.payload.items) || [];
      var list = el('ul', { class: 'gear-list' });
      if (!items.length) list.appendChild(el('li', { text: 'No preparation steps on this plan yet.' }));
      items.forEach(function (item) { list.appendChild(el('li', { text: item })); });
      body = el('article', { class: 'gear-card' },
        el('p', { class: 'field-label', text: 'Gear checklist' }),
        list,
        el('time', { text: localStamp(message.created_at) })
      );
    } else {
      body = el('article', { class: mine ? 'bubble mine' : 'bubble theirs' },
        el('p', { text: message.body || '' }),
        el('time', { text: localStamp(message.created_at) }),
        failed
      );
    }
    return el('div', { class: 'bubble-row ' + (mine ? 'mine' : 'theirs') },
      messageAvatar(message.sender_id, nameFor(message.sender_id)),
      body
    );
  }

  function climbCard(message, mine) {
    var payload = message.payload || {};
    var status = payload.status || 'pending';
    var lines = [payload.route || '', payload.elevation ? payload.elevation + ' m' : '', payload.dates || '', payload.note || ''].filter(Boolean).join(' · ');
    var actions = null;
    if (!mine && status === 'pending') {
      var accept = el('button', { class: 'primary', type: 'button', text: 'Accept' });
      var decline = el('button', { class: 'secondary', type: 'button', text: 'Decline' });
      var suggest = el('button', { class: 'secondary', type: 'button', text: 'Suggest another date' });
      accept.addEventListener('click', function () { respondClimb(message, 'accepted', ''); });
      decline.addEventListener('click', function () { respondClimb(message, 'declined', ''); });
      suggest.addEventListener('click', function () {
        var field = el('input', { type: 'text', maxlength: '120', placeholder: 'Another date', 'aria-label': 'Another date' });
        var send = el('button', { class: 'primary', type: 'button', text: 'Send date' });
        send.addEventListener('click', function () {
          var next = field.value.trim().slice(0, 120);
          if (!next) return;
          respondClimb(message, 'suggested', next);
        });
        suggest.replaceWith(el('div', { class: 'partner-actions' }, field, send));
      });
      actions = el('div', { class: 'partner-actions' }, accept, decline, suggest);
    } else if (mine && status === 'suggested') {
      var take = el('button', { class: 'primary', type: 'button', text: 'Accept this date' });
      var no = el('button', { class: 'secondary', type: 'button', text: 'Decline' });
      take.addEventListener('click', function () { respondClimb(message, 'accepted', payload.suggestion || ''); });
      no.addEventListener('click', function () { respondClimb(message, 'declined', ''); });
      actions = el('div', { class: 'partner-actions' }, take, no);
    }
    var state = status === 'pending' ? 'Waiting for an answer' : status === 'accepted' ? 'Accepted' : status === 'suggested' ? 'Suggested ' + (payload.suggestion || 'another date') : 'Declined';
    var photo = safePhoto(payload.photo);
    return el('article', { class: 'card climb-card' },
      photo ? el('img', { class: 'peak-photo', alt: '', src: photo }) : null,
      el('p', { class: 'field-label', text: 'Climb request' }),
      el('h3', { text: payload.name || message.body || 'Objective' }),
      lines ? el('p', { text: lines }) : null,
      el('p', { class: 'muted small', text: state }),
      actions
    );
  }

  function safePhoto(url) {
    return typeof url === 'string' && /^https:\/\/(thumb|upload)\.wikimedia\.org\//.test(url) ? url : '';
  }

  function shareCard(message) {
    var payload = message.payload || {};
    var kind = payload.share === 'log' ? 'From the logbook' : payload.share === 'route' ? 'Route' : 'Peak';
    var meta = [payload.elevation ? payload.elevation + ' m' : '', payload.route || '', payload.date || '', payload.grade || ''].filter(Boolean).join(' · ');
    var photo = safePhoto(payload.photo);
    return el('article', { class: 'card share-card' },
      photo ? el('img', { class: 'peak-photo', alt: '', src: photo }) : el('div', { class: 'peak-photo peak-photo-empty', role: 'img', 'aria-label': 'Illustrated placeholder' }),
      el('p', { class: 'field-label', text: kind }),
      el('h3', { text: payload.name || 'Objective' }),
      meta ? el('p', { class: 'entry-meta', text: meta }) : null,
      payload.note ? el('p', { text: payload.note }) : null
    );
  }

  function tripPin(message) {
    var payload = message.payload || {};
    var list = Array.isArray(payload.checklist) && payload.checklist.length ? payload.checklist : defaultChecklist();
    var rows = list.map(function (step, index) {
      var box = el('input', { type: 'checkbox', 'aria-label': 'Done: ' + (step.text || 'Step') });
      if (step.done) box.checked = true;
      var field = el('input', { type: 'text', maxlength: '80', value: step.text || '', 'aria-label': 'Checklist item' });
      function commit() {
        var next = list.map(function (item, itemIndex) {
          return {
            id: item.id || ('step-' + (itemIndex + 1)),
            text: itemIndex === index ? field.value.trim().slice(0, 80) : item.text,
            done: itemIndex === index ? box.checked : item.done === true
          };
        }).filter(function (item) { return item.text; });
        if (!next.length) next = defaultChecklist();
        saveTrip(message, { checklist: next });
      }
      box.addEventListener('change', commit);
      field.addEventListener('change', commit);
      return el('label', { class: 'trip-check' }, box, field);
    });
    return el('article', { class: 'card trip-pin' },
      el('p', { class: 'field-label', text: 'Shared trip' }),
      el('h3', { text: payload.name || 'Objective' }),
      el('p', { text: [payload.route, payload.dates].filter(Boolean).join(' · ') || 'Date not set' }),
      el('div', {}, rows)
    );
  }

  function saveTrip(message, patch) {
    if (!message) return;
    message.payload = Object.assign({}, message.payload || {}, patch || {});
    if (!message.id || String(message.id).indexOf('preview') === 0) {
      if (hooks.adoptTrip) hooks.adoptTrip(message, nameFor(active && active.otherId));
      paintChat();
      return;
    }
    db().from('messages').update({ payload: message.payload }).eq('id', message.id).then(function (result) {
      if (result.error) {
        setStatus(result.error.message || 'The shared trip could not be saved. Apply the shared trip update, then try again.');
        return;
      }
      if (hooks.adoptTrip) hooks.adoptTrip(message, nameFor(active && active.otherId));
      paintChat();
    });
  }

  function respondClimb(message, status, suggestion) {
    var payload = Object.assign({}, message && message.payload || {}, { status: status });
    if (suggestion) payload.suggestion = suggestion;
    if (status === 'accepted' && (!payload.checklist || !payload.checklist.length)) payload.checklist = defaultChecklist();
    if (!message || !message.id || String(message.id).indexOf('preview') === 0) {
      if (message) {
        message.payload = payload;
        if (status === 'accepted' && hooks.adoptTrip) hooks.adoptTrip(message, nameFor(active && active.otherId));
        paintChat();
      }
      return;
    }
    db().from('messages').update({ payload: payload }).eq('id', message.id).then(function (result) {
      if (result.error) {
        setStatus(result.error.message || 'The climb request could not be updated. Apply the climb request update, then try again.');
        return;
      }
      message.payload = payload;
      if (status === 'accepted' && hooks.adoptTrip) hooks.adoptTrip(message, nameFor(active && active.otherId));
      paintChat();
    });
  }

  function dateCard(message, mine) {
    var payload = message.payload || {};
    var status = payload.status || 'pending';
    var actions = null;
    if (!mine && status === 'pending') {
      var accept = el('button', { class: 'primary', type: 'button', text: 'Accept' });
      var decline = el('button', { class: 'secondary', type: 'button', text: 'Decline' });
      accept.addEventListener('click', function () { respondDate(message, 'accepted'); });
      decline.addEventListener('click', function () { respondDate(message, 'declined'); });
      actions = el('div', { class: 'partner-actions' }, accept, decline);
    }
    return el('article', { class: 'date-card' },
      el('p', { class: 'field-label', text: 'Date proposal' }),
      el('p', { text: payload.label || message.body || '' }),
      el('p', { class: 'muted small', text: status === 'pending' ? 'Waiting for an answer' : (status === 'accepted' ? 'Accepted' : 'Declined') }),
      actions,
      el('time', { text: localStamp(message.created_at) })
    );
  }

  function submitText(input) {
    var text = input.value.trim();
    if (!text || !active) return;
    input.value = '';
    sendMessage({ kind: 'text', body: text, payload: {} });
  }

  function shareGear() {
    var plan = hooks.getPlanByName(active && active.conversation && active.conversation.objective_name);
    var items = [];
    if (plan && Array.isArray(plan.checklist)) {
      plan.checklist.forEach(function (step) {
        if (step && step.text) items.push(String(step.text).slice(0, 200));
      });
    }
    items = items.slice(0, 30);
    var body = items.length ? 'Gear checklist: ' + items.join(', ') : 'No preparation steps on this plan yet.';
    sendMessage({ kind: 'gear_checklist', body: body.slice(0, 4000), payload: { items: items } });
  }

  function sendMessage(draft) {
    if (!active || active.blocked) return;
    var message = {
      id: mintId(),
      conversation_id: active.id,
      sender_id: uid(),
      kind: draft.kind,
      body: draft.body,
      payload: draft.payload || {},
      client_id: mintId(),
      created_at: new Date().toISOString()
    };
    active.messages.push(message);
    paintChat();
    var online = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (!online) {
      message.failed = true;
      queueOut(message);
      paintChat();
      return;
    }
    db().from('messages').insert({
      conversation_id: message.conversation_id,
      sender_id: message.sender_id,
      kind: message.kind,
      body: message.body,
      payload: message.payload,
      client_id: message.client_id
    }).select('id, created_at').then(function (result) {
      if (result.error) {
        message.failed = true;
        queueOut(message);
        paintChat();
        return;
      }
      if (result.data && result.data[0]) {
        message.id = result.data[0].id;
        message.created_at = result.data[0].created_at;
        message.failed = false;
        paintChat();
        offerPush();
      }
    }, function () {
      message.failed = true;
      queueOut(message);
      paintChat();
    });
  }

  function queueOut(message) {
    var items = outbox().filter(function (row) { return row.client_id !== message.client_id; });
    items.push({
      conversation_id: message.conversation_id,
      sender_id: message.sender_id,
      kind: message.kind,
      body: message.body,
      payload: message.payload,
      client_id: message.client_id
    });
    saveOutbox(items);
  }

  function flushOutbox() {
    if (!ready() || (typeof navigator !== 'undefined' && navigator.onLine === false)) return Promise.resolve();
    var items = outbox();
    if (!items.length) return Promise.resolve();
    return items.reduce(function (chain, message) {
      return chain.then(function () {
        return db().from('messages').upsert({
          conversation_id: message.conversation_id,
          sender_id: uid(),
          kind: message.kind,
          body: message.body,
          payload: message.payload || {},
          client_id: message.client_id
        }, { onConflict: 'conversation_id,client_id' }).then(function (result) {
          if (!result.error) {
            saveOutbox(outbox().filter(function (row) { return row.client_id !== message.client_id; }));
          }
        });
      });
    }, Promise.resolve());
  }

  function respondDate(message, status) {
    var payload = Object.assign({}, message.payload || {}, { status: status });
    db().from('messages').update({ payload: payload }).eq('id', message.id).then(function (result) {
      if (!result.error) {
        message.payload = payload;
        paintChat();
      }
    });
  }

  function markRead() {
    if (!active) return;
    db().from('conversation_members').update({ last_read_at: new Date().toISOString() })
      .eq('conversation_id', active.id)
      .eq('user_id', uid())
      .then(function () { refresh(); });
  }

  function safetyRow() {
    var block = el('button', { class: 'secondary', type: 'button', text: active.blocked ? 'Unblock' : 'Block' });
    var report = el('button', { class: 'secondary', type: 'button', text: 'Report' });
    var mute = el('button', { class: 'secondary', type: 'button', text: active.muted ? 'Unmute' : 'Mute' });
    var leave = el('button', { class: 'secondary', type: 'button', text: 'Leave' });
    block.addEventListener('click', toggleBlock);
    report.addEventListener('click', reportPerson);
    mute.addEventListener('click', toggleMute);
    leave.addEventListener('click', leaveChat);
    return el('div', { class: 'safety-row' }, block, report, mute, leave);
  }

  function toggleBlock() {
    if (!active || !active.otherId) return;
    if (active.blocked) {
      db().from('blocks').delete().eq('blocker_id', uid()).eq('blocked_id', active.otherId).then(function () {
        active.blocked = false;
        paintChat();
      });
      return;
    }
    if (!window.confirm('Block this person? They will not be able to message you.')) return;
    db().from('blocks').insert({ blocker_id: uid(), blocked_id: active.otherId }).then(function (result) {
      if (!result.error) {
        active.blocked = true;
        paintChat();
      }
    });
  }

  function reportPerson() {
    if (!active || !active.otherId) return;
    var screen = byId('chat-screen');
    if (!screen || byId('report-reason')) return;
    var field = el('textarea', { id: 'report-reason', rows: '2', maxlength: '1000', placeholder: 'What happened?', 'aria-label': 'Report' });
    var send = el('button', { class: 'primary', type: 'button', text: 'Send report' });
    send.addEventListener('click', function () {
      var reason = field.value.trim().slice(0, 1000);
      if (!reason) return;
      db().from('reports').insert({
        reporter_id: uid(),
        reported_id: active.otherId,
        conversation_id: active.id,
        reason: reason
      }).then(function (result) {
        var note = el('p', {
          class: 'migration-note',
          role: 'status',
          text: result.error ? 'The report could not be sent.' : 'Report sent. It stays with the account server.'
        });
        if (screen) screen.appendChild(note);
      });
    });
    screen.appendChild(el('div', { class: 'composer' }, field, send));
  }

  function toggleMute() {
    if (!active) return;
    var until = active.muted ? null : '9999-12-31T00:00:00.000Z';
    db().from('conversation_members').update({ muted_until: until })
      .eq('conversation_id', active.id)
      .eq('user_id', uid())
      .then(function (result) {
        if (!result.error) {
          active.muted = !active.muted;
          paintChat();
          refresh();
        }
      });
  }

  function leaveChat() {
    if (!active) return;
    if (!window.confirm('Leave this conversation? You will stop seeing new messages.')) return;
    db().from('conversation_members').update({ left_at: new Date().toISOString() })
      .eq('conversation_id', active.id)
      .eq('user_id', uid())
      .then(function () {
        active = null;
        closeChat();
        refresh();
      });
  }

  function openSharedPlan(conversation) {
    var view = byId('shared-plan-view');
    var screen = byId('chat-screen');
    if (!view) return;
    if (screen) screen.classList.add('hidden');
    view.classList.remove('hidden');
    view.replaceChildren(el('p', { class: 'muted', text: 'Opening the shared plan…' }));
    var finish = function (node) {
      var back = el('button', { class: 'secondary', type: 'button', text: 'Back to chat' });
      back.addEventListener('click', function () {
        view.classList.add('hidden');
        if (screen) screen.classList.remove('hidden');
      });
      view.replaceChildren(el('div', { class: 'detail-copy' }, back, node));
    };
    if (!conversation.plan_id) {
      finish(snapshotNode(conversation, 'This plan is not shared. You can see the objective from the request, not the private notes.'));
      return;
    }
    db().from('plan_shares').select('name, kind, route_name, route_grade, stage, timeframe, fixed_date, season, share_note, visibility, looking_for_partner, elevation')
      .eq('id', conversation.plan_id)
      .maybeSingle()
      .then(function (result) {
        if (result.error || !result.data) {
          finish(snapshotNode(conversation, 'This plan is not shared. You can see the objective from the request, not the private notes.'));
          return;
        }
        var row = result.data;
        finish(el('div', null,
          el('h2', { class: 'summit-name', text: row.name || conversation.objective_name }),
          el('p', { text: [row.elevation ? row.elevation + ' m' : '', row.route_name, row.route_grade, row.stage].filter(Boolean).join(' · ') }),
          el('p', { text: row.fixed_date || row.timeframe || conversation.dates || 'Date not set' }),
          row.share_note ? el('p', { text: row.share_note }) : null,
          el('p', { class: 'muted', text: 'Private preparation notes are not part of this view.' })
        ));
      });
  }

  function snapshotNode(conversation, notice) {
    return el('div', null,
      el('h2', { class: 'summit-name', text: conversation.objective_name || 'Objective' }),
      el('p', { text: headerLine(conversation) }),
      el('p', { class: 'muted', text: notice })
    );
  }

  function closeChat(fromPop) {
    active = null;
    var screen = byId('chat-screen');
    var shared = byId('shared-plan-view');
    var home = byId('messages-home');
    if (screen) screen.classList.add('hidden');
    if (shared) shared.classList.add('hidden');
    if (home) home.classList.remove('hidden');
    refresh();
    if (fromPop) return;
    if (historyLevel === 'thread') {
      historyLevel = 'inbox';
      historyQuiet = true;
      try { history.back(); } catch (err) { historyQuiet = false; }
    }
  }

  function refresh() {
    if (!ready()) {
      renderInbox();
      return Promise.resolve();
    }
    return loadRequests().then(loadThreads).then(function () {
      renderInbox();
      if (active && active.id) {
        return db().from('messages').select('id, sender_id, kind, body, payload, client_id, created_at')
          .eq('conversation_id', active.id)
          .order('created_at', { ascending: true })
          .limit(200)
          .then(function (result) {
            if (result.data && active) {
              var pending = active.messages.filter(function (message) { return message.failed; });
              active.messages = result.data.concat(pending.filter(function (message) {
                return !result.data.some(function (row) { return row.client_id === message.client_id; });
              }));
              var screen = byId('chat-screen');
              if (screen && !screen.classList.contains('hidden')) paintChat();
            }
          });
      }
    }).catch(function () {});
  }

  function noticeThreads(next) {
    if (!primed) {
      primed = true;
      next.forEach(function (thread) {
        threadState[thread.id] = { unread: thread.unread, preview: thread.preview };
      });
      return;
    }
    next.forEach(function (thread) {
      var prev = threadState[thread.id];
      if (prev && thread.unread > prev.unread && thread.senderId && thread.senderId !== uid()) {
        if (!(active && active.id === thread.id)) {
          showToast({
            conversationId: thread.id,
            preview: thread.preview,
            senderId: thread.senderId,
            title: thread.objective || 'New message'
          });
        }
      }
      threadState[thread.id] = { unread: thread.unread, preview: thread.preview };
    });
  }

  function showToast(message) {
    var host = byId('chat-toasts');
    if (!host || !message || !message.conversationId) return;
    var existing = host.querySelector('[data-toast="' + message.conversationId + '"]');
    var title = message.title || 'New message';
    var preview = String(message.preview || '').slice(0, 140);
    if (existing) {
      var line = existing.querySelector('p');
      if (line) line.textContent = title + ': ' + preview;
      restartToast(existing);
      return;
    }
    while (host.children.length >= 3) host.removeChild(host.firstChild);
    var toast = el('button', { type: 'button', class: 'chat-toast', 'data-toast': message.conversationId },
      messageAvatar(message.senderId, title),
      el('p', { text: title + ': ' + preview })
    );
    var startY = 0;
    toast.addEventListener('click', function () {
      toast.remove();
      openConversation(message.conversationId);
    });
    toast.addEventListener('touchstart', function (event) {
      startY = event.changedTouches && event.changedTouches[0] ? event.changedTouches[0].clientY : 0;
    }, { passive: true });
    toast.addEventListener('touchend', function (event) {
      var y = event.changedTouches && event.changedTouches[0] ? event.changedTouches[0].clientY : startY;
      if (startY - y > 24) toast.remove();
    });
    host.appendChild(toast);
    restartToast(toast);
    if (message.senderId && ready()) {
      rememberProfiles([message.senderId]).then(function () {
        if (!toast.isConnected) return;
        var name = nameFor(message.senderId) || title;
        var line = toast.querySelector('p');
        if (line) line.textContent = name + ': ' + preview;
        var slot = toast.querySelector('.msg-avatar');
        if (slot && avatarCache[message.senderId]) slot.replaceWith(messageAvatar(message.senderId, name));
      }).catch(function () {});
    }
  }

  function restartToast(toast) {
    if (toast._timer) window.clearTimeout(toast._timer);
    toast._timer = window.setTimeout(function () { if (toast.isConnected) toast.remove(); }, 4000);
  }

  function offerPush() {
    if (pushOffered || !ready()) return;
    var api = account();
    if (!api.pushEnabled || !api.pushEnabled()) return;
    if (typeof Notification === 'undefined' || Notification.permission !== 'default') return;
    pushOffered = true;
    var host = byId('chat-toasts');
    if (!host) return;
    var card = el('div', { class: 'chat-toast push-offer' },
      el('p', { text: 'Get a notification when someone replies.' }),
      el('p', { class: 'muted small', text: 'On iPhone, this works after you add SummitLog to the Home Screen (iOS 16.4 or newer).' })
    );
    var enable = el('button', { class: 'primary', type: 'button', text: 'Turn on' });
    var later = el('button', { class: 'secondary', type: 'button', text: 'Not now' });
    enable.addEventListener('click', function () { enablePush(); card.remove(); });
    later.addEventListener('click', function () { card.remove(); });
    card.appendChild(el('div', { class: 'partner-actions' }, enable, later));
    host.appendChild(card);
  }

  function enablePush() {
    var api = account();
    if (!api || !api.pushEnabled || !api.pushEnabled() || !ready()) return Promise.resolve({ ok: false });
    if (!root.Notification || !navigator.serviceWorker) return Promise.resolve({ ok: false, reason: 'unsupported' });
    var cfg = root.SUMMIT_CONFIG || {};
    return Notification.requestPermission().then(function (permission) {
      if (permission !== 'granted') return { ok: false };
      return navigator.serviceWorker.ready.then(function (reg) {
        return reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(cfg.vapidPublicKey || '')
        });
      }).then(function (sub) {
        var json = sub.toJSON();
        return db().from('push_subscriptions').upsert({
          user_id: uid(),
          endpoint: sub.endpoint,
          p256dh: json.keys.p256dh,
          auth_secret: json.keys.auth
        }, { onConflict: 'user_id,endpoint' }).then(function (result) {
          return { ok: !result.error };
        });
      });
    }).catch(function () { return { ok: false }; });
  }

  function urlBase64ToUint8Array(value) {
    var padding = '='.repeat((4 - value.length % 4) % 4);
    var base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
    var raw = window.atob(base64);
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function openInbox() {
    if (historyLevel === 'thread') closeChat(false);
    active = null;
    showMessagesScreen();
    if (root.SummitConnections && root.SummitConnections.mockMode && root.SummitConnections.mockMode() && root.SummitConnections.previewInbox) {
      var sample = root.SummitConnections.previewInbox() || [];
      paintPreview(sample);
      setBadge(sample.filter(function (thread) { return thread.unread; }).length);
      setStatus('');
      if (root.SummitConnections && root.SummitConnections.refresh) root.SummitConnections.refresh();
      return;
    }
    if (!ready()) {
      setStatus('Sign in to message your partners.');
      var direct = byId('messages-direct');
      if (direct && !(root.SummitConnections && root.SummitConnections.mockMode && root.SummitConnections.mockMode())) {
        direct.replaceChildren(el('p', { class: 'muted', text: 'No conversations yet. Find a partner for your next objective.' }));
      }
      return;
    }
    refresh();
  }

  var climbPerson = null;

  function openClimbSheet(person) {
    climbPerson = person || null;
    var sheet = byId('climb-sheet');
    var status = byId('climb-status');
    if (status) status.textContent = '';
    if (sheet) sheet.classList.remove('hidden');
    var input = byId('climb-query');
    if (input) input.focus();
  }

  function closeClimbSheet() {
    var sheet = byId('climb-sheet');
    if (sheet) sheet.classList.add('hidden');
  }

  function sendClimb(person, fields) {
    var target = person || climbPerson;
    if (!target || !fields || !fields.name) return Promise.resolve(false);
    closeClimbSheet();
    if (!ready()) {
      showClimbPreview(target, fields);
      return Promise.resolve(true);
    }
    var userId = target.id || target.userId;
    return openOrCreateWith(userId).then(function (opened) {
      if (!opened || !active) {
        setStatus('Open a chat with this partner before sending a climb request.');
        return false;
      }
      return sendMessage({
        kind: 'climb_request',
        body: 'Climb request: ' + fields.name + (fields.dates ? ' · ' + fields.dates : ''),
        payload: climbPayload(fields)
      }).then(function () { return true; }, function (err) {
        setStatus((err && err.message) || 'The climb request could not be sent. Apply the climb request update, then try again.');
        return false;
      });
    });
  }

  function climbPayload(fields) {
    return {
      name: fields.name,
      kind: fields.kind || 'peak',
      route: fields.route || '',
      objectiveId: fields.objectiveId || '',
      peakId: fields.peakId || '',
      elevation: fields.elevation == null ? null : fields.elevation,
      photo: fields.photo || '',
      dates: fields.dates || '',
      note: fields.note || '',
      status: 'pending',
      suggestion: '',
      checklist: []
    };
  }

  function showClimbPreview(person, fields) {
    var otherId = (person && (person.id || person.userId)) || '';
    var message = {
      id: 'preview-climb',
      sender_id: otherId || 'partner',
      created_at: new Date().toISOString(),
      kind: 'climb_request',
      body: 'Climb request: ' + fields.name,
      payload: climbPayload(fields)
    };
    active = {
      id: 'preview',
      otherId: otherId,
      conversation: { objective_name: fields.name, route_name: fields.route || '', dates: fields.dates || '' },
      messages: [message],
      blocked: false
    };
    if (otherId && person && person.name) nameCache[otherId] = person.name;
    showChatShell();
    paintChat();
  }

  var shareDraft = null;

  function openShare(card) {
    shareDraft = card || null;
    var sheet = byId('share-sheet');
    var summary = byId('share-summary');
    var people = byId('share-people');
    if (summary) summary.textContent = card && card.name ? card.name : '';
    if (people) {
      var list = root.SummitConnections && root.SummitConnections.accepted ? root.SummitConnections.accepted() : [];
      if (!list.length) people.replaceChildren(el('p', { class: 'muted', text: 'Add someone to your rope team before sharing.' }));
      else people.replaceChildren.apply(people, list.map(function (person) {
        var button = el('button', { class: 'thread', type: 'button' },
          messageAvatar(person.id, person.name),
          el('span', { class: 'thread-title', text: person.name })
        );
        button.addEventListener('click', function () { sendShare(person); });
        return button;
      }));
    }
    if (sheet) sheet.classList.remove('hidden');
  }

  function closeShare() {
    var sheet = byId('share-sheet');
    if (sheet) sheet.classList.add('hidden');
  }

  function sendShare(person) {
    var card = shareDraft;
    closeShare();
    if (!card || !person) return;
    var payload = {
      share: card.share || 'peak',
      name: card.name || '',
      route: card.route || '',
      elevation: card.elevation == null ? null : card.elevation,
      date: card.date || '',
      grade: card.grade || '',
      note: card.note || '',
      photo: card.photo || ''
    };
    var label = payload.share === 'log' ? 'From the logbook: ' : payload.share === 'route' ? 'Route: ' : 'Peak: ';
    var body = label + payload.name;
    if (!ready()) {
      active = {
        id: 'preview',
        otherId: person.id,
        conversation: { objective_name: payload.name || '' },
        messages: [{
          id: 'preview-share',
          sender_id: 'you',
          created_at: new Date().toISOString(),
          kind: 'share',
          body: body,
          payload: payload
        }],
        blocked: false
      };
      nameCache.you = 'You';
      if (person.name) nameCache[person.id] = person.name;
      showChatShell();
      paintChat();
      return;
    }
    openOrCreateWith(person.id).then(function (opened) {
      if (!opened || !active) {
        setStatus('Open a chat with this partner before sharing.');
        return;
      }
      sendMessage({ kind: 'share', body: body, payload: payload });
    });
  }

  function messageAbout(name) {
    if (!ready()) {
      if (hooks.signIn) hooks.signIn();
      return;
    }
    var key = root.SummitPartners ? root.SummitPartners.fold(name) : String(name || '').toLowerCase();
    var found = null;
    threads.forEach(function (thread) {
      if (root.SummitPartners.fold(thread.objective) === key) found = thread;
    });
    if (found) {
      openConversation(found.id);
      return;
    }
    if (hooks.openRequest) hooks.openRequest(name);
  }

  function openOrCreateWith(userId) {
    if (!ready() || !userId) {
      if (hooks.signIn) hooks.signIn();
      return Promise.resolve(false);
    }
    return openWithUser(userId).then(function (opened) {
      if (opened) return true;
      return db().rpc('open_partner_chat', { other_id: userId }).then(function (result) {
        if (result.error || !result.data) return false;
        openConversation(result.data);
        return true;
      }).catch(function () { return false; });
    });
  }

  function paintPreview(sample) {
    (sample || []).forEach(function (thread) {
      if (thread.personId && thread.name) nameCache[thread.personId] = thread.name;
      noteActivity(thread.personId, thread.updatedAt);
    });
    var direct = byId('messages-direct');
    if (!direct) return;
    direct.replaceChildren.apply(direct, (sample || []).map(threadButton));
  }

  function openWithUser(userId) {
    if (!ready()) {
      if (hooks.signIn) hooks.signIn();
      return Promise.resolve(false);
    }
    return db().from('conversation_members').select('conversation_id, user_id').in('user_id', [uid(), userId]).then(function (result) {
      var mine = {};
      var theirs = {};
      (result.data || []).forEach(function (row) {
        if (row.user_id === uid()) mine[row.conversation_id] = true;
        if (row.user_id === userId) theirs[row.conversation_id] = true;
      });
      var found = null;
      Object.keys(mine).forEach(function (id) { if (theirs[id]) found = id; });
      if (!found) return false;
      openConversation(found);
      return true;
    }).catch(function () { return false; });
  }

  function subscribe() {
    var api = db();
    if (!api || !api.channel || api._summitChannel) return;
    try {
      api._summitChannel = api.channel('summit-inbox')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, function () { refresh(); })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'partner_requests' }, function () { refresh(); })
        .subscribe();
    } catch (err) {
      // Realtime can be absent on a local API. Polling still updates the inbox.
    }
  }

  function start() {
    renderInbox();
    if (!ready()) return;
    if (!started) {
      started = true;
      window.addEventListener('online', function () { flushOutbox().then(refresh); });
      pollTimer = window.setInterval(function () {
        if (ready()) refresh();
      }, 8000);
    }
    subscribe();
    rememberProfiles([uid()]);
    flushOutbox().then(refresh);
  }

  function bind(next) {
    hooks = Object.assign(hooks, next || {});
  }

  function onMessagesPop(event) {
    if (historyQuiet) {
      historyQuiet = false;
      return;
    }
    var level = event.state && event.state.summitlogMessages;
    if (historyLevel === 'thread') {
      closeChat(true);
      historyLevel = level === 'inbox' ? 'inbox' : '';
      if (!historyLevel) hideMessagesScreen(true);
      return;
    }
    if (historyLevel === 'inbox' && level !== 'inbox') {
      historyLevel = '';
      hideMessagesScreen(true);
    }
  }

  function bindChrome() {
    var back = byId('messages-back');
    if (back) back.addEventListener('click', function () { hideMessagesScreen(false); });
    window.addEventListener('popstate', onMessagesPop);
    function closeSheet() {
      var sheet = byId('climb-sheet');
      if (sheet) sheet.classList.add('hidden');
    }
    var close = byId('climb-close');
    var cancel = byId('climb-cancel');
    if (close) close.addEventListener('click', closeSheet);
    if (cancel) cancel.addEventListener('click', closeSheet);
    var shareClose = byId('share-close');
    if (shareClose) shareClose.addEventListener('click', closeShare);
  }

  bindChrome();

  return {
    bind: bind,
    start: start,
    refresh: refresh,
    renderInbox: renderInbox,
    peopleFor: peopleFor,
    personById: personById,
    prefetchQueue: prefetchQueue,
    actionsForPerson: actionsForPerson,
    openConversation: openConversation,
    openInbox: openInbox,
    hideMessages: hideMessagesScreen,
    isOpen: messagesOpen,
    lastWith: lastWith,
    openShare: openShare,
    openClimbSheet: openClimbSheet,
    sendClimb: sendClimb,
    showClimbPreview: showClimbPreview,
    messageAbout: messageAbout,
    openWithUser: openWithUser,
    openOrCreateWith: openOrCreateWith,
    paintPreview: paintPreview,
    enablePush: enablePush,
    paintAvatar: paintAvatar,
    cachedAvatar: function (userId) { return (userId && avatarCache[userId]) || ''; },
    clearAvatarCache: function () { avatarCache = {}; },
    rememberAvatar: function (userId, path) {
      if (!userId) return;
      avatarCache[userId] = path ? publicAvatarUrl(path) : '';
    },
    forgetAvatar: function (userId) {
      if (!userId) return;
      delete nameCache[userId];
      delete avatarCache[userId];
    },
    localStamp: localStamp
  };
});
