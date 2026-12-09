/*
  ig.js: draws window.FEED (see feed.js) as a profile page and runs the post viewer.
  No dependencies and no network calls. Works from file:// and from any static host.

  Map of this file
    1. Setup and helpers   el(), icon(), picture(), rich(), fmtDate()
    2. Profile             fillProfile(), buildHighlights(), buildGrid()
    3. Post                buildPost(post, mode): one <article>, shared by both viewer layouts
    4. Carousel            carousel(): slide index, counter, dots, arrows
    5. Captions            fit(): two line clamp with "more" (phone feed only)
    6. Viewer              route() reads #/p/<id>. Phone: feed of all posts. Wide: modal.
    7. Preview pill        reviewer notes on or off, remembered in localStorage
    8. Start
*/
(function () {
  'use strict';

  /* ---------- 1. Setup and helpers ---------- */

  var FEED = window.FEED || null;
  var doc = document;
  var root = doc.documentElement;
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];
  var WIDE = window.matchMedia('(min-width: 736px)');            // same breakpoint as ig.css
  var CALM = window.matchMedia('(prefers-reduced-motion: reduce)');
  var NOTES_KEY = 'ig-preview-notes';
  var PRESENT = !!(FEED && FEED.mode === 'present');   // the client's page: no reviewer notes, no pill

  var profile = (FEED && FEED.profile) || {};
  var posts = (FEED && Array.isArray(FEED.posts) ? FEED.posts : []).filter(function (p) {
    return p && p.id != null;
  });
  var highlights = (FEED && Array.isArray(FEED.highlights) ? FEED.highlights : []).filter(Boolean);
  var handle = String(profile.handle || '');

  function el(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function wrap(tag, cls, child) {
    var n = el(tag, cls);
    n.appendChild(child);
    return n;
  }

  function button(cls, label, child) {
    var b = wrap('button', cls, child);
    b.type = 'button';
    b.setAttribute('aria-label', label);
    return b;
  }

  function setShown(node, on) {
    if (!node) return;
    if (on) node.removeAttribute('hidden'); else node.setAttribute('hidden', '');
  }

  /* Icons live in the sprite at the top of index.html: <symbol id="i-NAME">. */
  function sprite(cls, name) {
    var s = doc.createElementNS(SVG_NS, 'svg');
    var u = doc.createElementNS(SVG_NS, 'use');
    s.setAttribute('class', cls);
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('focusable', 'false');
    u.setAttribute('href', '#i-' + name);
    s.appendChild(u);
    return s;
  }

  function icon(name) {
    var s = sprite('ic', name);
    s.setAttribute('aria-hidden', 'true');
    return s;
  }

  function tick() {
    var s = sprite('verified', 'verified');
    s.setAttribute('role', 'img');
    s.setAttribute('aria-label', 'Verified');
    return s;
  }

  function picture(src, alt, eager) {
    var i = doc.createElement('img');
    i.alt = alt || '';
    i.loading = eager ? 'eager' : 'lazy';   // must be set before src
    i.draggable = false;
    if (src) i.src = src;
    return i;
  }

  function avatar(cls) {
    return wrap('span', 'avatar' + (cls ? ' ' + cls : ''), picture(profile.avatar, '', true));
  }

  /* Text with #hashtags and @mentions tinted. Built from text nodes, never from HTML. */
  var TOKEN;
  try {
    TOKEN = new RegExp('(^|[^\\p{L}\\p{N}_/&])(#[\\p{L}\\p{M}\\p{N}_]+|@[A-Za-z0-9_](?:[A-Za-z0-9_.]*[A-Za-z0-9_])?)', 'gu');
  } catch (e) {
    TOKEN = /(^|[^A-Za-z0-9_\/&])(#[A-Za-z0-9_À-￿]+|@[A-Za-z0-9_](?:[A-Za-z0-9_.]*[A-Za-z0-9_])?)/g;
  }

  function rich(text) {
    var frag = doc.createDocumentFragment();
    var last = 0;
    var m;
    TOKEN.lastIndex = 0;
    while ((m = TOKEN.exec(text))) {
      var start = m.index + m[1].length;
      if (start > last) frag.appendChild(doc.createTextNode(text.slice(last, start)));
      frag.appendChild(el('span', 'tag', m[2]));
      last = start + m[2].length;
    }
    if (last < text.length) frag.appendChild(doc.createTextNode(text.slice(last)));
    return frag;
  }

  /* "2026-12-02" becomes "December 2", with the year added when it is not the current one. */
  function fmtDate(iso) {
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(iso || ''));
    if (!m || !MONTHS[m[2] - 1]) return String(iso || '');
    var out = MONTHS[m[2] - 1] + ' ' + Number(m[3]);
    return Number(m[1]) === new Date().getFullYear() ? out : out + ', ' + m[1];
  }

  function kindOf(post) {
    var slides = Array.isArray(post.slides) ? post.slides : [];
    if (post.kind) return post.kind;
    if (slides.length > 1) return 'carousel';
    return slides[0] && slides[0].kind === 'video' ? 'video' : 'image';
  }

  function debounce(fn, ms) {
    var t;
    return function () { clearTimeout(t); t = setTimeout(fn, ms); };
  }

  /* ---------- 2. Profile ---------- */

  function fill(name, value) {
    var nodes = doc.querySelectorAll('[data-f="' + name + '"]');
    for (var i = 0; i < nodes.length; i++) nodes[i].textContent = value == null ? '' : String(value);
    return nodes;
  }

  function fillProfile() {
    var name = String(profile.name || '');
    var stats = profile.stats || {};
    var i;

    doc.title = (name ? name + ' (@' + handle + ')' : '@' + handle) + (PRESENT ? '' : ' · Preview');

    fill('handle', handle);
    var ticks = doc.querySelectorAll('[data-f="verified"]');
    for (i = 0; i < ticks.length; i++) setShown(ticks[i], !!profile.verified);

    var pic = doc.getElementById('avatar');
    if (profile.avatar) {
      pic.alt = (name || handle) + ' profile picture';
      pic.src = profile.avatar;
      setShown(pic, true);
    }

    fill('posts', stats.posts != null ? stats.posts : posts.length);
    fill('followers', stats.followers);
    fill('following', stats.following);

    setShown(fill('name', name)[0], !!name);
    setShown(fill('category', profile.category)[0], !!profile.category);

    var bio = doc.querySelector('[data-f="bio"]');
    var lines = Array.isArray(profile.bio) ? profile.bio : String(profile.bio || '').split('\n');
    lines.forEach(function (line) {
      if (line != null) bio.appendChild(wrap('div', '', rich(String(line))));
    });

    fill('link', profile.link);
    setShown(doc.querySelector('[data-f="linkrow"]'), !!profile.link);
  }

  function buildHighlights() {
    if (!highlights.length) return;
    var track = doc.getElementById('hlTrack');
    highlights.forEach(function (hl, i) {
      var item = el('div', 'hl-item');
      item.appendChild(wrap('div', 'hl-ring', picture(hl.cover, '', i < 8)));
      item.appendChild(el('div', 'hl-title', hl.title || ''));
      track.appendChild(item);
    });
    setShown(doc.getElementById('highlights'), true);
  }

  function buildGrid() {
    var grid = doc.getElementById('grid');
    var frag = doc.createDocumentFragment();
    posts.forEach(function (post, i) {
      var first = (Array.isArray(post.slides) && post.slides[0]) || {};
      var kind = kindOf(post);
      var tile = el('a', 'tile');
      tile.href = postUrl(post.id);
      tile.setAttribute('data-id', post.id);
      tile.setAttribute('aria-label', [
        post.pinned ? 'Pinned' : '',
        kind === 'carousel' ? 'Carousel' : kind === 'video' ? 'Video' : 'Photo',
        fmtDate(post.date),
        first.alt || ''
      ].filter(Boolean).join(', '));
      tile.appendChild(picture(post.thumb || first.src || first.poster, '', i < 9));

      var badges = el('span', 'tile-badges');
      if (post.pinned) badges.appendChild(icon('pin'));
      if (kind === 'carousel') badges.appendChild(icon('stack'));
      else if (kind === 'video') badges.appendChild(icon('reel'));
      if (badges.firstChild) tile.appendChild(badges);

      frag.appendChild(tile);
    });
    grid.appendChild(frag);
    if (!posts.length) {                                 // an account before its first post
      var empty = el('div', 'empty');
      empty.innerHTML = '<span class="empty-ring"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h1.7l1.3-2h7l1.3 2h1.7A2.5 2.5 0 0 1 21 8.5v9A2.5 2.5 0 0 1 18.500 20h-13A2.5 2.5 0 0 1 3 17.5z"/><circle cx="12" cy="13" r="3.6"/></svg></span><h2>No Posts Yet</h2>';
      grid.appendChild(empty);
    }

    grid.addEventListener('click', function (e) {
      var tile = e.target.closest ? e.target.closest('.tile') : null;
      if (!tile || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      V.opener = tile;
      go(tile.getAttribute('data-id'), true);
    });
  }

  /* ---------- 3. Post ---------- */

  function buildSlide(slide, post, eager) {
    var cell = el('div', 'slide');
    var kind = slide.kind || (post.kind === 'video' ? 'video' : 'image');
    if (kind !== 'video') {
      cell.appendChild(picture(slide.src, slide.alt, eager));
      return cell;
    }
    var poster = slide.poster || slide.src || '';
    if (slide.video) {
      var v = doc.createElement('video');
      v.controls = true;
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.preload = 'none';                 // no autoplay, nothing fetched until play
      if (poster) v.poster = poster;
      if (slide.alt) v.setAttribute('aria-label', slide.alt);
      v.src = slide.video;
      cell.appendChild(v);
    } else {
      cell.appendChild(picture(poster, slide.alt, eager));
      cell.appendChild(wrap('span', 'slide-play', icon('play')));
    }
    return cell;
  }

  /* mode is "phone" (one item of the feed) or "wide" (the modal). */
  function buildPost(post, mode, eager) {
    var slides = (Array.isArray(post.slides) ? post.slides : []).filter(Boolean);
    var art = el('article', 'post' + (mode === 'wide' ? ' post--modal' : ''));
    art.setAttribute('data-id', post.id);

    /* header */
    var head = el('header', 'post-head');
    var who = el('div', 'post-who');
    var name = wrap('div', 'post-handle', el('span', '', handle));
    if (profile.verified) name.appendChild(tick());
    who.appendChild(name);
    if (post.location) who.appendChild(el('div', 'post-loc', post.location));
    head.appendChild(avatar());
    head.appendChild(who);
    if (!PRESENT) {                                        // internal page: a button that copies "post-id#slide" to paste into a message
      var ref = el('button', 'ref-btn', 'Copy ref');
      ref.type = 'button';
      ref.title = post.id;
      ref.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        var c = art.querySelector('.counter');
        var n = c && c.textContent ? parseInt(c.textContent, 10) : 0;
        var text = post.id + (slides.length > 1 && n ? '#' + n : '');
        var done = function () { ref.textContent = 'Copied ' + text; ref.classList.add('is-done'); setTimeout(function () { ref.textContent = 'Copy ref'; ref.classList.remove('is-done'); }, 1800); };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done, function () { window.prompt('Copy this reference', text); });
        } else { window.prompt('Copy this reference', text); }
      });
      head.appendChild(ref);
    }
    head.appendChild(wrap('span', 'post-more', icon('dots')));
    art.appendChild(head);

    /* reviewer notes */
    var notes = (Array.isArray(post.notes) ? post.notes : []).filter(Boolean);
    if (notes.length) {
      var box = el('div', 'post-notes');
      notes.forEach(function (n) { box.appendChild(el('div', 'note', 'Note: ' + n)); });
      art.appendChild(box);
    }

    /* media */
    var media = el('div', 'post-media');
    var strip = el('div', 'slides');
    slides.forEach(function (s, i) { strip.appendChild(buildSlide(s, post, eager && i === 0)); });
    media.appendChild(strip);
    art.appendChild(media);

    /* action row: only the heart does anything */
    var actions = el('div', 'post-actions');
    var like = button('act act--like', 'Like', icon('heart'));
    like.setAttribute('data-id', post.id);
    paintLike(like, !!liked[post.id]);
    actions.appendChild(like);
    actions.appendChild(wrap('span', 'act', icon('comment')));
    actions.appendChild(wrap('span', 'act', icon('send')));
    actions.appendChild(wrap('span', 'act act--save', icon('bookmark')));
    art.appendChild(actions);

    /* carousel: counter chip, arrows, dots */
    if (slides.length > 1) {
      var ui = {
        counter: el('div', 'counter'),
        prev: button('slide-nav slide-nav--prev', 'Previous slide', wrap('span', '', icon('chev-left'))),
        next: button('slide-nav slide-nav--next', 'Next slide', wrap('span', '', icon('chev-right'))),
        dots: el('div', 'dots')
      };
      for (var d = 0; d < slides.length; d++) ui.dots.appendChild(el('span', 'dot'));
      ui.dots.setAttribute('aria-hidden', 'true');
      media.appendChild(ui.counter);
      media.appendChild(ui.prev);
      media.appendChild(ui.next);
      (mode === 'wide' ? media : actions).appendChild(ui.dots);   // phone: under the media. wide: on its lower edge.
      art.carousel = carousel(strip, slides.length, ui);
    }

    /* caption */
    var caption = String(post.caption == null ? '' : post.caption).replace(/\r\n?/g, '\n').trim();
    if (caption || mode === 'wide') {
      var cap = el('div', 'post-caption');
      if (caption) {
        var text = el('div', 'cap-text');
        text.appendChild(el('span', 'cap-handle', handle));
        if (profile.verified) text.appendChild(tick());
        text.appendChild(doc.createTextNode(' '));
        text.appendChild(wrap('span', 'cap-body', rich(caption)));
        if (mode === 'wide') cap.appendChild(avatar('cap-avatar'));
        cap.appendChild(text);
        if (mode === 'phone') cap.fullText = caption;             // fit() clamps it once it is in the page
      }
      art.appendChild(cap);
    }

    /* date */
    var date = fmtDate(post.date);
    if (date) {
      var time = el('time', 'post-date', date);
      time.setAttribute('datetime', String(post.date));
      art.appendChild(time);
    }

    return art;
  }

  var liked = Object.create(null);   // post id: true, for this page load only

  function paintLike(btn, on) {
    btn.classList.toggle('is-liked', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-label', on ? 'Unlike' : 'Like');
  }

  function toggleLike(btn) {
    var id = btn.getAttribute('data-id');
    liked[id] = !liked[id];
    paintLike(btn, liked[id]);
    btn.classList.remove('is-popping');
    if (liked[id] && !CALM.matches) {
      void btn.offsetWidth;               // restart the animation
      btn.classList.add('is-popping');
    }
  }

  /* ---------- 4. Carousel ---------- */

  /* The strip is a native scroll snap row, so touch swipe needs no code.
     This keeps the counter, dots and arrows in step and drives it from buttons and keys. */
  function carousel(strip, count, ui) {
    var cur = 0;
    var first = 0;        // first dot of the five dot window, used when there are more than five slides
    var busyUntil = 0;    // while a button or key scroll is animating, ignore scroll positions
    var timer = 0;

    function warm(i) {    // start loading the neighbours so a swipe never shows a blank slide
      [i - 1, i + 1].forEach(function (k) {
        var im = strip.children[k] && strip.children[k].querySelector('img');
        if (im && im.loading === 'lazy') im.loading = 'eager';
      });
    }

    function paint() {
      ui.counter.textContent = (cur + 1) + '/' + count;
      setShown(ui.prev, cur > 0);
      setShown(ui.next, cur < count - 1);
      if (cur < first) first = cur;
      else if (cur > first + 4) first = cur - 4;
      for (var i = 0; i < count; i++) {
        var away = i < first ? first - i : i > first + 4 ? i - first - 4 : 0;
        ui.dots.children[i].className = 'dot' + (i === cur ? ' is-on' : '') +
          (count <= 5 || !away ? '' : away === 1 ? ' is-s' : away === 2 ? ' is-xs' : ' is-off');
      }
      var vids = strip.querySelectorAll('video');
      for (var v = 0; v < vids.length; v++) {
        if (vids[v].parentNode !== strip.children[cur] && !vids[v].paused) vids[v].pause();
      }
    }

    function sync() {
      var w = strip.clientWidth;
      if (!w) return;
      var i = Math.max(0, Math.min(count - 1, Math.round(strip.scrollLeft / w)));
      if (i !== cur) { cur = i; paint(); warm(cur); }
    }

    function goTo(i) {
      if (i < 0 || i > count - 1) return false;
      cur = i;
      busyUntil = Date.now() + 900;
      paint();
      warm(cur);
      var left = i * strip.clientWidth;
      if (strip.scrollTo) strip.scrollTo({ left: left, behavior: CALM.matches ? 'auto' : 'smooth' });
      else strip.scrollLeft = left;
      return true;
    }

    strip.addEventListener('scroll', function () {
      clearTimeout(timer);
      timer = setTimeout(function () { busyUntil = 0; sync(); }, 140);
      if (Date.now() >= busyUntil) sync();
    }, { passive: true });
    strip.addEventListener('pointerdown', function () { warm(cur); }, { passive: true });
    strip.addEventListener('touchstart', function () { warm(cur); }, { passive: true });
    ui.prev.addEventListener('click', function () { goTo(cur - 1); });
    ui.next.addEventListener('click', function () { goTo(cur + 1); });
    window.addEventListener('resize', function () {     // the strip changed width: put the current slide back in place
      var left = cur * strip.clientWidth;
      if (Math.abs(strip.scrollLeft - left) > 1) { busyUntil = Date.now() + 250; strip.scrollLeft = left; }
    });
    paint();

    return {
      step: function (dir) { return goTo(cur + dir); },   // false at either end
      warm: function () { warm(cur); }
    };
  }

  /* ---------- 5. Captions ---------- */

  /* Phone feed: show the first paragraph only, cut to two lines, then an ellipsis and "more".
     Measured in place because the cut depends on the real line breaks. */
  function fit(cap) {
    var full = cap.fullText;
    var text = cap.querySelector('.cap-text');
    var body = cap.querySelector('.cap-body');
    var more = cap.querySelector('.cap-more');
    if (!more) {
      more = el('span', 'cap-more', '… ');
      var b = el('button', '', 'more');
      b.type = 'button';
      more.appendChild(b);
      text.appendChild(more);
    }

    var br = full.indexOf('\n');
    var first = br < 0 ? full : full.slice(0, br).replace(/\s+$/, '');
    var limit = Math.round((parseFloat(getComputedStyle(text).lineHeight) || 18) * 2) + 1;

    function tryText(t, withMore) {
      body.textContent = '';
      body.appendChild(rich(t));
      more.hidden = !withMore;
      return text.offsetHeight <= limit;
    }

    cap.classList.add('is-clamped');
    if (tryText(first, br >= 0)) {
      if (br < 0) cap.classList.remove('is-clamped');   // short caption, nothing to expand
      return;
    }

    var chars = Array.from(first);
    var lo = 0;
    var hi = Math.min(chars.length - 1, 600);
    var best = 0;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (tryText(chars.slice(0, mid).join(''), true)) { best = mid; lo = mid + 1; } else hi = mid - 1;
    }
    var cut = chars.slice(0, best).join('');
    if (/\S/.test(chars[best] || '') && /\S$/.test(cut)) {   // cut landed inside a word
      var sp = cut.lastIndexOf(' ');
      if (sp > 0 && sp > cut.length - 20) cut = cut.slice(0, sp);
    }
    tryText(cut.replace(/[\s.,;:!?]+$/, ''), true);
  }

  function fitAll(scope) {
    var caps = scope.querySelectorAll('.post-caption');
    for (var i = 0; i < caps.length; i++) {
      if (caps[i].fullText && !caps[i].expanded) fit(caps[i]);
    }
  }

  function expand(cap) {
    var body = cap.querySelector('.cap-body');
    var more = cap.querySelector('.cap-more');
    cap.expanded = true;
    cap.classList.remove('is-clamped');
    body.textContent = '';
    body.appendChild(rich(cap.fullText));
    if (more) more.parentNode.removeChild(more);
  }

  /* ---------- 6. Viewer ---------- */

  var viewer = doc.getElementById('viewer');
  var app = doc.getElementById('app');
  var V = {
    mode: null,        // null (closed), "phone" or "wide"
    index: -1,         // index in posts of the post being shown
    scroller: null,    // phone: the feed scroll box
    modal: null,       // wide: the box holding the article and the outside arrows
    quietUntil: 0,     // phone: ignore feed scroll right after a programmatic jump
    width: 0,
    opener: null,      // tile to give focus back to
    downOnOverlay: false
  };

  function postUrl(id) { return '#/p/' + encodeURIComponent(id); }

  function hashId() {
    var m = /^#\/p\/([^/?#]+)/.exec(location.hash);
    if (!m) return null;
    try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; }
  }

  function indexOfId(id) {
    for (var i = 0; i < posts.length; i++) if (String(posts[i].id) === String(id)) return i;
    return -1;
  }

  /* Change the address. id null means the profile. push adds a history entry (tile click),
     otherwise the current entry is replaced, so Back always returns to the profile. */
  function go(id, push, silent) {
    var url = id == null ? location.href.replace(/#.*$/, '') : postUrl(id);
    try {
      if (push) history.pushState({ igPreview: 1 }, '', url);
      else history.replaceState(id == null ? null : history.state, '', url);
    } catch (e) {
      if (!silent) location.hash = id == null ? '' : postUrl(id).slice(1);   // fires hashchange
      return;
    }
    if (!silent) route();
  }

  function route() {
    var id = hashId();
    var index = id == null ? -1 : indexOfId(id);
    if (index < 0) { teardown(); return; }
    var mode = WIDE.matches ? 'wide' : 'phone';
    if (V.mode !== mode) { build(mode, index); return; }
    if (index === V.index) return;
    V.index = index;
    if (mode === 'wide') showInModal(index); else jumpTo(index);
  }

  function closeViewer() {
    if (history.state && history.state.igPreview) history.back();   // we came from the grid
    else go(null, false);                                           // opened by direct link
  }

  function stepPost(dir) {
    var i = V.index + dir;
    if (i >= 0 && i < posts.length) go(posts[i].id, false);
  }

  function lock(on) {
    if (on) root.style.setProperty('--sbw', Math.max(0, window.innerWidth - root.clientWidth) + 'px');
    root.classList.toggle('is-viewing', on);
    if ('inert' in app) app.inert = on;
  }

  function build(mode, index) {
    var wasOpen = !!V.mode;
    viewer.textContent = '';
    viewer.className = 'viewer viewer--' + mode;
    viewer.setAttribute('aria-label', mode === 'wide' ? 'Post' : 'Posts');
    if (mode === 'wide') viewer.setAttribute('aria-modal', 'true'); else viewer.removeAttribute('aria-modal');
    setShown(viewer, true);
    if (!wasOpen) lock(true);
    V.mode = mode;
    V.index = index;
    V.scroller = V.modal = null;
    if (mode === 'wide') buildModal(index); else buildFeed(index);
    try { viewer.focus({ preventScroll: true }); } catch (e) { viewer.focus(); }
  }

  function teardown() {
    if (!V.mode) return;
    V.mode = null;
    V.index = -1;
    V.scroller = V.modal = null;
    setShown(viewer, false);
    viewer.textContent = '';
    lock(false);
    var opener = V.opener;
    V.opener = null;
    if (opener && doc.contains(opener)) {
      try { opener.focus({ preventScroll: true }); } catch (e) { /* older browsers */ }
    }
  }

  /* Phone: top bar plus a feed of every post, scrolled to the one that was tapped. */
  function buildFeed(index) {
    var bar = el('div', 'viewer-bar');
    var title = el('div', 'viewer-title');
    title.appendChild(el('small', '', handle));
    title.appendChild(el('strong', '', 'Posts'));
    bar.appendChild(button('viewer-back', 'Back', icon('chev-left')));
    bar.appendChild(title);

    var feed = el('div', 'viewer-scroll');
    posts.forEach(function (post, i) { feed.appendChild(buildPost(post, 'phone', i === index)); });

    viewer.appendChild(bar);
    viewer.appendChild(feed);
    V.scroller = feed;
    V.width = feed.clientWidth;
    fitAll(feed);
    jumpTo(index);
    feed.addEventListener('scroll', onFeedScroll, { passive: true });
  }

  function jumpTo(index) {
    var target = V.scroller && V.scroller.children[index];
    if (!target) return;
    V.quietUntil = Date.now() + 400;
    V.scroller.scrollTop = target.offsetTop;
  }

  /* Keep the address on the post in view, so the link in the address bar is always shareable. */
  var onFeedScroll = debounce(function () {
    var feed = V.scroller;
    if (V.mode !== 'phone' || !feed || Date.now() < V.quietUntil) return;
    var line = feed.scrollTop + feed.clientHeight * 0.4;
    var best = 0;
    for (var i = 0; i < feed.children.length; i++) {
      if (feed.children[i].offsetTop <= line) best = i; else break;
    }
    if (best !== V.index) {
      V.index = best;
      go(posts[best].id, false, true);
    }
  }, 160);

  /* Wide: one post in a modal, arrows outside it for the newer and older post. */
  function buildModal(index) {
    var modal = el('div', 'modal');
    modal.appendChild(button('viewer-nav viewer-nav--prev', 'Newer post', wrap('span', '', icon('chev-left'))));
    modal.appendChild(button('viewer-nav viewer-nav--next', 'Older post', wrap('span', '', icon('chev-right'))));
    viewer.appendChild(button('viewer-close', 'Close', icon('close')));
    viewer.appendChild(modal);
    V.modal = modal;
    showInModal(index);
  }

  function showInModal(index) {
    var modal = V.modal;
    var old = modal.querySelector('.post');
    var art = buildPost(posts[index], 'wide', true);
    if (old) modal.replaceChild(art, old); else modal.insertBefore(art, modal.firstChild);
    setShown(modal.querySelector('.viewer-nav--prev'), index > 0);
    setShown(modal.querySelector('.viewer-nav--next'), index < posts.length - 1);
    if (art.carousel) art.carousel.warm();
    [index - 1, index + 1].forEach(function (i) {         // preload the neighbours' first image
      var s = posts[i] && Array.isArray(posts[i].slides) && posts[i].slides[0];
      var src = s && (s.kind === 'video' ? s.poster || s.src : s.src);
      if (src) new Image().src = src;
    });
  }

  viewer.setAttribute('role', 'dialog');
  viewer.tabIndex = -1;

  viewer.addEventListener('pointerdown', function (e) { V.downOnOverlay = e.target === viewer; });

  viewer.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var hit;
    if ((hit = t.closest('.act--like'))) { toggleLike(hit); return; }
    if ((hit = t.closest('.is-clamped'))) { if (t.closest('.cap-text')) expand(hit); return; }
    if (t.closest('.viewer-back, .viewer-close')) { closeViewer(); return; }
    if ((hit = t.closest('.viewer-nav'))) { stepPost(hit.classList.contains('viewer-nav--next') ? 1 : -1); return; }
    if (t === viewer && V.mode === 'wide' && V.downOnOverlay) closeViewer();   // click on the dark overlay
  });

  doc.addEventListener('keydown', function (e) {
    if (!V.mode || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape' || e.key === 'Esc') { e.preventDefault(); closeViewer(); return; }
    if (V.mode !== 'wide' || (e.target && e.target.tagName === 'VIDEO')) return;
    var dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    var art = V.modal && V.modal.querySelector('.post');
    if (!(art && art.carousel && art.carousel.step(dir))) stepPost(dir);   // slides first, then posts
  });

  function onModeChange() {
    if (V.mode) build(WIDE.matches ? 'wide' : 'phone', V.index);
  }

  /* ---------- 7. Preview pill ---------- */

  var notesToggle = doc.getElementById('notesToggle');

  function setNotes(on, save) {
    root.classList.toggle('notes-off', !on);
    notesToggle.setAttribute('aria-pressed', String(on));
    notesToggle.textContent = on ? 'Notes on' : 'Notes off';
    if (save) {
      try { localStorage.setItem(NOTES_KEY, on ? 'on' : 'off'); } catch (e) { /* storage blocked */ }
    }
  }

  function initNotes() {
    var on = true;
    try { on = localStorage.getItem(NOTES_KEY) !== 'off'; } catch (e) { /* storage blocked */ }
    setNotes(on, false);
    setShown(notesToggle, posts.some(function (p) { return Array.isArray(p.notes) && p.notes.length; }));
    notesToggle.addEventListener('click', function () {
      setNotes(root.classList.contains('notes-off'), true);
    });
  }

  /* ---------- 8. Start ---------- */

  if (!FEED) {
    var main = doc.getElementById('profile');
    main.textContent = '';
    main.appendChild(el('p', 'notice', 'No feed data found. Check that feed.js sets window.FEED.'));
    return;
  }

  fillProfile();
  buildHighlights();
  buildGrid();
  if (PRESENT) {
    root.classList.add('notes-off');
    var pillEl = doc.getElementById('pill');
    if (pillEl) pillEl.hidden = true;
    var barEl = doc.getElementById('statusBar');
    if (barEl) barEl.hidden = true;
  } else {
    initNotes();
  }

  window.addEventListener('popstate', route);
  window.addEventListener('hashchange', route);
  if (WIDE.addEventListener) WIDE.addEventListener('change', onModeChange);
  else if (WIDE.addListener) WIDE.addListener(onModeChange);
  window.addEventListener('resize', debounce(function () {
    if (V.mode !== 'phone' || !V.scroller || V.scroller.clientWidth === V.width) return;
    V.width = V.scroller.clientWidth;
    fitAll(V.scroller);                   // line breaks moved, so cut the captions again
  }, 150));

  route();
})();
