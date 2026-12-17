(() => {
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const key = (params.get("b") || "workshop").replace(/[^a-z0-9-]/gi, "");
  let cfg, step = 0;
  const answers = {};

  fetch(`config/business-${key}.json`)
    .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
    .then((c) => { cfg = c; init(); })
    .catch(() => { $("biz-name").textContent = "Quote page unavailable"; $("card").hidden = true; });

  function init() {
    document.title = `Request a quote – ${cfg.businessName}`;
    if (cfg.accent) document.documentElement.style.setProperty("--accent", cfg.accent);
    $("biz-name").textContent = cfg.businessName;
    $("biz-tagline").textContent = cfg.tagline || "";
    $("trust").innerHTML = (cfg.trust || []).map((t) => `<li>${esc(t)}</li>`).join("");
    $("foot").textContent = cfg.footer || "";
    $("steps").innerHTML = cfg.steps.map(renderStep).join("");
    $("progress").innerHTML = cfg.steps.map(() => "<i></i>").join("");
    $("progress").setAttribute("aria-valuemax", cfg.steps.length);
    $("back").onclick = () => show(step - 1);
    $("quote-form").onsubmit = onSubmit;
    show(0);
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function renderStep(s, i) {
    return `<fieldset data-step="${i}" hidden><legend>${esc(s.title)}</legend>${s.fields.map(renderField).join("")}</fieldset>`;
  }

  function renderField(f) {
    const opt = f.required ? "" : ' <span class="opt">(optional)</span>';
    let input = "";
    if (f.type === "chips") {
      input = `<div class="chips" role="radiogroup" aria-label="${esc(f.label)}">${f.options.map((o, n) =>
        `<label class="chip"><input type="radio" name="${f.id}" value="${esc(o)}"><span>${esc(o)}</span></label>`).join("")}</div>`;
      return `<div class="field" data-id="${f.id}"><span class="lbl">${esc(f.label)}${opt}</span>${input}</div>`;
    }
    if (f.type === "select") {
      input = `<select id="${f.id}" name="${f.id}"><option value="">Choose…</option>${f.options.map((o) => `<option>${esc(o)}</option>`).join("")}</select>`;
    } else if (f.type === "textarea") {
      input = `<textarea id="${f.id}" name="${f.id}" placeholder="${esc(f.placeholder || "")}"></textarea>`;
    } else {
      input = `<input type="text" id="${f.id}" name="${f.id}" placeholder="${esc(f.placeholder || "")}" inputmode="${f.inputmode || "text"}" autocomplete="${f.autocomplete || "off"}">`;
    }
    return `<div class="field" data-id="${f.id}"><label for="${f.id}">${esc(f.label)}${opt}</label>${input}</div>`;
  }

  function show(n) {
    step = n;
    const last = n === cfg.steps.length - 1;
    document.querySelectorAll("fieldset").forEach((fs) => (fs.hidden = +fs.dataset.step !== n));
    document.querySelectorAll("#progress i").forEach((b, i) => b.classList.toggle("on", i <= n));
    $("progress").setAttribute("aria-valuenow", n + 1);
    $("step-count").textContent = `Step ${n + 1} of ${cfg.steps.length}`;
    $("back").hidden = n === 0;
    const next = $("next");
    next.textContent = last ? "Send on WhatsApp" : "Next";
    next.classList.toggle("send", last);
    $("error").hidden = true;
    const first = document.querySelector(`fieldset[data-step="${n}"] input:not([type=radio]),fieldset[data-step="${n}"] select`);
    if (n > 0 && first) first.focus({ preventScroll: true });
  }

  function value(f) {
    if (f.type === "chips") {
      const c = document.querySelector(`input[name="${f.id}"]:checked`);
      return c ? c.value : "";
    }
    return document.getElementById(f.id).value.trim();
  }

  function validate() {
    let ok = true;
    cfg.steps[step].fields.forEach((f) => {
      const v = value(f);
      const bad = (f.required && !v) || (v && f.pattern && !new RegExp(f.pattern).test(v));
      document.querySelector(`.field[data-id="${f.id}"]`).classList.toggle("bad", bad);
      if (bad) ok = false;
      answers[f.id] = v;
    });
    const err = $("error");
    err.hidden = ok;
    if (!ok) err.textContent = "Please fill in the highlighted fields.";
    return ok;
  }

  function buildMessage() {
    const lines = [`Hi ${cfg.businessName}, I'd like a quote please.`, ""];
    cfg.steps.forEach((s) => s.fields.forEach((f) => {
      if (answers[f.id]) lines.push(`${f.summaryLabel || f.label}: ${answers[f.id]}`);
    }));
    lines.push("", "Sent from your quote page");
    return lines.join("\n");
  }

  function onSubmit(e) {
    e.preventDefault();
    if (!validate()) return;
    if (step < cfg.steps.length - 1) return show(step + 1);
    const number = String(cfg.whatsappNumber).replace(/\D/g, "");
    const url = `https://wa.me/${number}?text=${encodeURIComponent(buildMessage())}`;
    $("card").innerHTML = `<div class="done"><h2>Almost done</h2><p>WhatsApp should open with your request ready to send. Tap Send there to reach ${esc(cfg.businessName)}.</p><a class="btn primary send" style="display:flex;align-items:center;justify-content:center;text-decoration:none" href="${url}">Open WhatsApp</a></div>`;
    window.location.href = url;
  }
})();
