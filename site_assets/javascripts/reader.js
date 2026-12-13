(() => {
  function read(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  }

  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Private browsing */ }
  }

  function settings(article, toolbar) {
    const key = "dbp:reader";
    const defaults = { size: 17, leading: 1.85, width: 800, font: "黑体", paper: "跟随主题", focus: "标准" };
    const choices = {
      size: [16, 17, 18, 20], leading: [1.6, 1.85, 2.1], width: [720, 800, 880],
      font: ["黑体", "宋体"], paper: ["跟随主题", "暖色", "深色"], focus: ["标准", "隐藏左栏"],
    };
    const prefs = { ...defaults };
    const stored = read(key);
    for (const [name, values] of Object.entries(choices)) {
      if (values.includes(stored?.[name])) prefs[name] = stored[name];
    }

    function stepper(name, label) {
      const letter = name === "size" ? "<span>A</span>" : "";
      return `
        <div class="reader-row reader-${name}">
          ${label}
          <div class="reader-options" data-stepper="${name}">
            <button aria-label="减小${label}">${letter}−</button>
            <output aria-label="${label}"></output>
            <button aria-label="增大${label}">${letter}+</button>
          </div>
        </div>`;
    }

    const panel = document.createElement("div");
    panel.id = "reader-settings";
    panel.popover = "auto";
    panel.setAttribute("role", "group");
    panel.setAttribute("aria-label", "阅读设置");
    panel.innerHTML = `
      <div class="reader-row reader-heading">
        <strong>阅读设置</strong>
        <button class="reset">
          <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none"
               stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">
            <path d="M2 2v4h4M2 6a6 6 0 1 1 .5 5"/>
          </svg>恢复默认
        </button>
      </div>
      ${stepper("size", "字号")}
      <div class="reader-row">字体
        <div class="reader-options">
          ${choices.font.map(font => `<button name="font" value="${font}">${font}</button>`).join("")}
        </div>
      </div>
      <div class="reader-row reader-paper">底色
        <div class="reader-options">
          ${choices.paper.map(paper => `<button name="paper" value="${paper}" aria-label="${paper}" title="${paper}"></button>`).join("")}
        </div>
      </div>
      <button class="reader-row reader-focus" role="switch" title="隐藏左侧导航">
        专注阅读<span aria-hidden="true"></span>
      </button>
      <details>
        <summary class="reader-row">
          <span class="reader-width">行距与栏宽</span><span class="reader-narrow">排版</span>
          <span class="reader-summary">
            <span class="reader-narrow">行距 </span><span data-leading></span><span class="reader-width" data-width></span>
          </span>
        </summary>
        ${stepper("leading", "行距")}
        ${stepper("width", "栏宽")}
      </details>`;
    toolbar.insertAdjacentHTML("beforeend",
      '<button aria-label="阅读设置" title="阅读设置" popovertarget="reader-settings">Aa</button>');
    toolbar.append(panel);

    const focus = panel.querySelector('[role="switch"]');
    const steppers = panel.querySelectorAll("[data-stepper]");
    const buttons = panel.querySelectorAll("button[name]");

    function apply() {
      article.style.fontSize = prefs.size + "px";
      article.style.lineHeight = prefs.leading;
      article.style.setProperty("--dbp-reader-width", prefs.width + "px");
      article.style.fontFamily = prefs.font === "宋体" ? '"Songti SC", SimSun, serif' : "";
      document.body.dataset.paper = prefs.paper;
      document.body.classList.toggle("reader-focus", prefs.focus === "隐藏左栏");
      focus.setAttribute("aria-checked", prefs.focus === "隐藏左栏");
      for (const row of steppers) {
        const name = row.dataset.stepper;
        const value = prefs[name];
        row.querySelector("output").textContent = value + (name === "width" ? " px" : "");
        row.firstElementChild.disabled = value === choices[name][0];
        row.lastElementChild.disabled = value === choices[name].at(-1);
      }
      for (const button of buttons) {
        button.setAttribute("aria-pressed", prefs[button.name] === button.value);
      }
      panel.querySelector("[data-leading]").textContent = prefs.leading;
      panel.querySelector("[data-width]").textContent = " · " + prefs.width + " px";
    }

    function change(updates) {
      // Keep the same paragraph in view when the lines above it reflow.
      const top = document.querySelector(".md-header").getBoundingClientRect().bottom;
      const anchor = scrollY > 0
        ? Array.from(article.children).find(el => el.getBoundingClientRect().bottom > top)
        : null;
      const before = anchor?.getBoundingClientRect();
      Object.assign(prefs, updates);
      apply();
      if (before?.height) {
        const after = anchor.getBoundingClientRect();
        const fraction = Math.max(0, (top - before.top) / before.height);
        const delta = after.top - before.top + fraction * (after.height - before.height);
        if (delta) window.scrollBy({ top: delta, behavior: "instant" });
      }
      save(key, prefs);
    }
    for (const row of steppers) {
      const name = row.dataset.stepper;
      const values = choices[name];
      row.firstElementChild.onclick = () => change({ [name]: values[values.indexOf(prefs[name]) - 1] });
      row.lastElementChild.onclick = () => change({ [name]: values[values.indexOf(prefs[name]) + 1] });
    }
    for (const button of buttons) {
      button.onclick = () => change({ [button.name]: button.value });
    }
    focus.onclick = () => change({ focus: prefs.focus === "标准" ? "隐藏左栏" : "标准" });
    panel.querySelector(".reset").onclick = () => change(defaults);
    apply();
  }

  function progress(article, signal) {
    const key = "dbp:position:" + location.pathname;
    const blocks = [...article.children];
    const previous = read(key);
    const meter = document.createElement("div");
    meter.className = "reader-meter";
    document.querySelector(".md-header").append(meter);
    signal.addEventListener("abort", () => meter.remove());

    if (previous && !location.hash && !location.search) {
      const section = document.getElementById(previous.id);
      if (section && article.contains(section)) {
        const target = blocks[blocks.indexOf(section) + previous.offset] || section;
        const resume = document.createElement("button");
        resume.className = "reader-resume";
        resume.textContent = "继续阅读　" + section.textContent.replace(/¶$/, "") + " · " + previous.percent + "% →";
        resume.onclick = () => {
          resume.remove();
          target.scrollIntoView({ block: "start" });
        };
        article.querySelector(".paper-meta").after(resume);
      }
    }

    let timer;
    let engaged = !location.hash && !location.search;
    for (const type of ["wheel", "touchmove", "keydown", "pointerdown"]) {
      window.addEventListener(type, () => { engaged = true; }, { once: true, passive: true, signal });
    }
    function update() {
      const distance = article.getBoundingClientRect().bottom + scrollY - innerHeight;
      const percent = Math.min(100, Math.round(100 * scrollY / Math.max(distance, 1)));
      meter.style.width = percent + "%";
      clearTimeout(timer);
      if (scrollY < 120 || !article.isConnected) return;
      // Opening a shared section should not overwrite a previous reading position.
      if (!engaged) return;
      timer = setTimeout(() => {
        const index = blocks.findIndex(el => el.getBoundingClientRect().bottom > 80);
        for (let i = index; i >= 0; i--) {
          if (blocks[i].matches("h2[id],h3[id],h4[id],h5[id],h6[id]")) {
            save(key, { id: blocks[i].id, offset: index - i, percent });
            break;
          }
        }
      }, 220);
    }
    window.addEventListener("scroll", update, { passive: true, signal });
    signal.addEventListener("abort", () => clearTimeout(timer));
    update();
  }

  function figures(article, signal) {
    const viewer = document.createElement("dialog");
    viewer.className = "reader-viewer";
    viewer.setAttribute("aria-label", "查看大图");
    viewer.innerHTML = `
      <div class="reader-stage"><img draggable="false" alt=""></div>
      <div class="reader-caption"></div>
      <div class="reader-tools">
        <button aria-label="缩小">−</button><button title="适合窗口">100%</button>
        <button aria-label="放大">＋</button><button>原始尺寸</button>
        <button aria-label="关闭大图">×</button>
      </div>`;
    document.body.append(viewer);
    signal.addEventListener("abort", () => viewer.remove());
    const stage = viewer.firstElementChild;
    const image = stage.firstElementChild;
    const [minus, fit, plus, actual, close] = viewer.querySelectorAll("button");
    const points = new Map();
    let scale, x, y, moved;

    function draw() {
      const limit = (v, d) => {
        const max = Math.max(0, d);
        return Math.min(max, Math.max(-max, v));
      };
      x = limit(x, (image.width * scale - stage.clientWidth) / 2);
      y = limit(y, (image.height * scale - stage.clientHeight) / 2);
      image.style.transform = `translate(${x}px,${y}px) scale(${scale})`;
      fit.textContent = Math.round(100 * scale) + "%";
    }

    function zoom(next, cx = 0, cy = 0) {
      next = Math.min(Math.max(8, image.naturalWidth / image.width), Math.max(1, next));
      x = cx + (x - cx) * next / scale;
      y = cy + (y - cy) * next / scale;
      scale = next;
      draw();
    }
    minus.onclick = () => zoom(scale / 1.4);
    plus.onclick = () => zoom(scale * 1.4);
    actual.onclick = () => zoom(image.naturalWidth / image.width);
    fit.onclick = () => zoom(1);
    close.onclick = () => viewer.close();
    viewer.onclose = () => points.clear();
    stage.onwheel = e => {
      e.preventDefault();
      zoom(scale * Math.exp(-e.deltaY * 0.002), e.clientX - innerWidth / 2,
        e.clientY - stage.getBoundingClientRect().top - stage.clientHeight / 2);
    };
    stage.onpointerdown = e => {
      if (!points.size) moved = false;
      points.set(e.pointerId, e);
      stage.setPointerCapture(e.pointerId);
    };
    stage.onpointermove = e => {
      const last = points.get(e.pointerId);
      if (!last) return;
      moved = true;
      points.set(e.pointerId, e);
      const other = [...points.values()].find(p => p !== e);
      if (other) {
        const distance = p => Math.hypot(other.clientX - p.clientX, other.clientY - p.clientY);
        zoom(scale * distance(e) / Math.max(1, distance(last)));
      } else {
        x += e.clientX - last.clientX;
        y += e.clientY - last.clientY;
        draw();
      }
    };
    stage.onpointercancel = e => points.delete(e.pointerId);
    stage.onpointerup = e => {
      points.delete(e.pointerId);
      if (!moved && document.elementFromPoint(e.clientX, e.clientY) === stage) viewer.close();
    };
    for (const source of article.querySelectorAll("img:not(a img)")) {
      source.tabIndex = 0;
      source.setAttribute("role", "button");
      source.setAttribute("aria-label", "放大图片 " + source.alt);
      source.onclick = () => {
        image.src = source.currentSrc || source.src;
        image.alt = source.alt;
        const caption = source.closest("figure")?.querySelector("figcaption")
          || source.closest("p")?.nextElementSibling;
        viewer.querySelector(".reader-caption").textContent =
          /^图\s*\d/.test(caption?.textContent) ? caption.textContent : source.alt;
        scale = 1;
        x = y = 0;
        viewer.showModal();
        draw();
      };
      source.onkeydown = e => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          source.click();
        }
      };
    }
  }

  let controller;
  function mount() {
    controller?.abort();
    document.querySelector(".reader-bar")?.remove();
    document.body.classList.remove("reader-focus");
    delete document.body.dataset.paper;
    const article = document.querySelector("article:has(> .paper-meta)");
    if (!article) return;
    controller = new AbortController();
    const toolbar = document.createElement("div");
    toolbar.className = "reader-bar";
    const header = document.querySelector(".md-header__inner");
    header.insertBefore(toolbar, header.querySelector('label[for="__search"]'));
    settings(article, toolbar);
    if (document.querySelector('.md-sidebar-button[for="__toc"]')) {
      const toc = document.createElement("button");
      toc.textContent = "目录";
      toc.onclick = event => {
        event.stopPropagation();
        const toggle = document.querySelector("#__toc");
        toggle.checked = !toggle.checked;
      };
      toolbar.append(toc);
    }
    const note = article.querySelector("h2");
    if (note?.textContent.trim().replace(/¶$/, "") === "译者说明" && note.nextElementSibling?.matches("p")) {
      const details = document.createElement("details");
      details.className = "reader-note";
      details.innerHTML = "<summary>译者说明</summary>";
      note.before(details);
      details.append(note.nextElementSibling);
      details.id = note.id;
      note.remove();
      const reveal = () => {
        if (location.hash === "#" + details.id) details.open = true;
      };
      window.addEventListener("hashchange", reveal, { signal: controller.signal });
      reveal();
    }
    const more = article.querySelector(".paper-more");
    document.addEventListener("click", e => {
      if (!more.contains(e.target)) more.open = false;
    }, { signal: controller.signal });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape") more.open = false;
    }, { signal: controller.signal });
    progress(article, controller.signal);
    figures(article, controller.signal);
  }
  if (typeof document$ !== "undefined") document$.subscribe(mount);
  else mount();
})();
